import { itineraryForDb } from '@/lib/itinerary-db';
import { NextRequest, NextResponse } from 'next/server';
import { linkBookingToLead } from '@/lib/leads';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { withIdempotency } from '@/lib/idempotency';
import { saleTotalFromItems, salePriceToStore } from '@/lib/booking-pricing';
import { parsePaymentAmounts, planUpdateError, resolvePlanDates } from '@/lib/payment-plan';
import { resolveAgent } from '@/lib/booking-agent';
import { getSessionUser } from '@/lib/get-tenant';
import { prisma } from '@/lib/prisma';
import { firstItemDateProblem, hotelNights, itemDbDates } from '@/lib/item-dates';
import { normalizePriceDisplay } from '@/lib/price-breakdown';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const access = await requireAccess('cotizaciones');
    const tenantId = access.tenantId;
    const { searchParams } = new URL(request.url);

    const dateFrom = searchParams.get('dateFrom');
    const dateTo = searchParams.get('dateTo');
    const clientId = searchParams.get('clientId');
    const destinationId = searchParams.get('destinationId');
    const supplierId = searchParams.get('supplierId');
    const folio = searchParams.get('folio');

    const where: any = { ...access.bookingScope, type: 'QUOTATION' };

    if (dateFrom || dateTo) {
      where.createdAt = {};
      if (dateFrom) where.createdAt.gte = new Date(dateFrom);
      if (dateTo) {
        const to = new Date(dateTo);
        to.setHours(23, 59, 59, 999);
        where.createdAt.lte = to;
      }
    }

    if (clientId) where.clientId = clientId;
    if (destinationId) where.destinationId = destinationId;
    if (supplierId) where.supplierId = supplierId;

    const bookings = await prisma.booking.findMany({
      where,
      include: {
        client: true,
        destination: {
          include: { season: true },
        },
        payments: true,
        supplier: true,
        hotel: { include: { destination: true } },
        passengers: true,
        items: {
          include: { hotel: true, destination: true, supplier: true },
          orderBy: { sortOrder: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const filteredBookings = folio
      ? bookings.filter((b) => b.id.slice(-8).toUpperCase().includes(folio.toUpperCase()))
      : bookings;

    // Fetch creator names
    const creatorIds = [...new Set(filteredBookings.map((b) => b.createdBy).filter(Boolean))] as string[];
    const creators = creatorIds.length > 0
      ? await prisma.user.findMany({
          where: { id: { in: creatorIds } },
          select: { id: true, name: true, email: true },
        })
      : [];
    const creatorMap = Object.fromEntries(creators.map((u) => [u.id, u.name || u.email || 'Usuario']));

    const bookingsWithCreator = filteredBookings.map((b) => ({
      ...b,
      creatorName: b.createdBy ? creatorMap[b.createdBy] || null : null,
    }));

    return NextResponse.json(bookingsWithCreator);
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error fetching quotations:', error);
    return NextResponse.json({ error: 'Error fetching quotations' }, { status: 500 });
  }
}

// Crear con llave de idempotencia: un reintento (sin conexion, doble clic) no duplica
export async function POST(request: NextRequest) {
  try {
    return await withIdempotency(request, 'quotation', async () => (await requireAccess('cotizaciones', 'create')).tenantId, () => createQuotation(request));
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error creating quotation:', error);
    return NextResponse.json({ error: 'Error creating quotation' }, { status: 500 });
  }
}

async function createQuotation(request: NextRequest) {
  try {
    const access = await requireAccess('cotizaciones', 'create');
    const tenantId = access.tenantId;
    const body = await request.json();

    const items: any[] = body.items || [];
    // Cada servicio debe caer dentro de las fechas del viaje (habitaciones: entrada y salida obligatorias)
    const dateProblem = firstItemDateProblem(items, { start: body.departureDate || null, end: body.returnDate || null });
    if (dateProblem) return NextResponse.json({ error: dateProblem }, { status: 400 });
    // Precio de venta = suma de los servicios (si tienen precio de venta por servicio)
    const servicesTotal = saleTotalFromItems(items);
    if (servicesTotal !== null) body.totalPrice = servicesTotal;
    let netCost: number;

    const numAdults = body.numAdults || 1;
    const numChildren = body.numChildren || 0;
    const priceAdult = body.priceAdult || 0;
    const priceChild = body.priceChild || 0;
    const pricePerNight = body.pricePerNight || 0;
    const numNights = body.numNights || 0;
    const freeChildren = body.freeChildren || 0;
    const paidChildren = Math.max(0, numChildren - freeChildren);

    if (items.length > 0) {
      netCost = items.reduce((sum: number, item: any) => sum + (item.cost || 0), 0);
    } else {
      netCost = (priceAdult * numAdults) + (priceChild * paidChildren) + (pricePerNight * numNights);
    }

    const sessionUser = await getSessionUser();
    const agent = await resolveAgent(access, 'cotizaciones', body.sellerId, sessionUser?.id ?? access.userId);
    if ('error' in agent) return NextResponse.json({ error: agent.error }, { status: agent.status });

    // Plan de pagos: montos personalizados del formulario (o reparto automatico)
    const plan = body.paymentType === 'CREDIT' && body.numberOfPayments > 0
      ? parsePaymentAmounts(body.paymentAmounts, body.numberOfPayments, body.totalPrice - (body.downPayment || 0))
      : { amounts: [] as number[] };
    if ('error' in plan) return NextResponse.json({ error: plan.error }, { status: 400 });

    // Fechas de los pagos: personalizadas (si vienen) o por frecuencia
    const planDates = body.paymentType === 'CREDIT' && body.numberOfPayments > 0
      ? resolvePlanDates({
          frequency: body.paymentFrequency || 'QUINCENAL',
          start: body.paymentStartDate ? new Date(body.paymentStartDate) : new Date(),
          count: body.numberOfPayments,
          customDates: body.paymentDates,
        })
      : { dates: [] as Date[] };
    if ('error' in planDates) return NextResponse.json({ error: planDates.error }, { status: 400 });

    const booking = await prisma.booking.create({
      data: {
        tenantId,
        type: 'QUOTATION',
        clientId: body.clientId,
        destinationId: body.destinationId || null,
        departureDate: body.departureDate ? new Date(body.departureDate) : null,
        returnDate: body.returnDate ? new Date(body.returnDate) : null,
        priceAdult,
        priceChild,
        numAdults,
        numChildren,
        pricePerNight,
        numNights,
        freeChildren,
        totalPrice: body.totalPrice,
        netCost,
        paymentType: body.paymentType,
        downPayment: body.downPayment || 0,
        numberOfPayments: body.paymentType === 'CASH' ? 0 : (body.numberOfPayments || 1),
        notes: body.notes || null,
        saleDate: new Date(),
        status: 'ACTIVE',
        supplierId: body.supplierId || null,
        supplierDeadline: body.supplierDeadline ? new Date(body.supplierDeadline) : null,
        expirationDate: body.expirationDate ? new Date(body.expirationDate) : null,
        priceDisplay: normalizePriceDisplay(body.priceDisplay),
        hotelId: body.hotelId || null,
        ...(body.itinerary !== undefined && { itinerary: itineraryForDb(body.itinerary) }),

        createdBy: agent.agentId,
        paymentFrequency: body.paymentFrequency || 'QUINCENAL',
      },
    });

    // Create booking items (with nested passengers per room)
    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx];
      const itemPassengers: any[] = item.type === 'HOTEL' && Array.isArray(item.passengers) ? item.passengers : [];

      const createdItem = await prisma.bookingItem.create({
        data: {
          bookingId: booking.id,
          type: item.type || 'OTHER',
          description: item.description || null,
          cost: item.cost || 0,
          salePrice: salePriceToStore(item),
          sortOrder: item.sortOrder ?? idx,
          hotelId: item.hotelId || null,
          serviceId: item.serviceId || null,
          roomType: item.roomType || null,
          numAdults: item.numAdults ?? null,
          numChildren: item.numChildren ?? null,
          freeChildren: item.freeChildren ?? null,
          pricePerNight: item.pricePerNight ?? null,
          numNights: hotelNights(item) ?? item.numNights ?? null,
          priceAdult: item.priceAdult ?? null,
          priceChild: item.priceChild ?? null,
          pricePackage: item.pricePackage ?? null,
          reservationNumber: item.type === 'HOTEL' ? (item.reservationNumber || null) : null,
          plan: item.plan || null,
          airline: item.airline || null,
          flightNumber: item.flightNumber || null,
          origin: item.origin || null,
          flightDestination: item.flightDestination || null,
          departureTime: item.departureTime ? new Date(item.departureTime) : null,
          arrivalTime: item.arrivalTime ? new Date(item.arrivalTime) : null,
          flightClass: item.flightClass || null,
          direction: item.direction || null,
          tourName: item.tourName || null,
          tourDate: item.tourDate ? new Date(item.tourDate) : null,
          ...itemDbDates(item),
          numPeople: item.numPeople ?? null,
          pricePerPerson: item.pricePerPerson ?? null,
          destinationId: item.destinationId || null,
          supplierId: item.supplierId || null,
          supplierDeadline: item.supplierDeadline ? new Date(item.supplierDeadline) : null,
          transportType: item.transportType || null,
          isInternational: item.isInternational ?? false,
          returnDepartureTime: item.returnDepartureTime ? new Date(item.returnDepartureTime) : null,
          returnArrivalTime: item.returnArrivalTime ? new Date(item.returnArrivalTime) : null,
          returnFlightNumber: item.returnFlightNumber || null,
        },
      });

      if (itemPassengers.length > 0) {
        await prisma.bookingItemPassenger.createMany({
          data: itemPassengers.map((p: any) => ({
            bookingItemId: createdItem.id,
            name: p.name,
            type: p.type || 'ADULT',
            age: p.age || null,
            isHolder: p.isHolder || false,
          })),
        });
      }
    }

    // Create preview payment plan for credit quotations
    if (body.paymentType === 'CREDIT' && body.numberOfPayments > 0) {
      const remaining = body.totalPrice - (body.downPayment || 0);
      const payments = [];


      for (let i = 0; i < body.numberOfPayments; i++) {
        const dueDate = planDates.dates[i];
        payments.push({
          bookingId: booking.id,
          paymentNumber: i + 1,
          dueDate,
          amount: plan.amounts[i],
          status: 'PENDING',
        });
      }

      await prisma.paymentPlan.createMany({ data: payments });
    }

    const result = await prisma.booking.findUnique({
      where: { id: booking.id },
      include: {
        client: true,
        destination: { include: { season: true } },
        payments: true,
        supplier: true,
        hotel: true,
        passengers: true,
        items: {
          include: { hotel: true, destination: true, supplier: true },
          orderBy: { sortOrder: 'asc' },
        },
      },
    });

    // Cotizacion hecha desde un prospecto: lo liga y lo pasa a "Cotizado"
    await linkBookingToLead(access, body.leadId, { id: booking.id, type: 'QUOTATION', totalPrice: booking.totalPrice, clientId: booking.clientId });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error creating quotation:', error);
    return NextResponse.json({ error: 'Error creating quotation' }, { status: 500 });
  }
}
