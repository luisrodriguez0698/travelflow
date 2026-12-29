import { NextRequest, NextResponse } from 'next/server';
import { linkBookingToLead } from '@/lib/leads';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { withIdempotency } from '@/lib/idempotency';
import { saleTotalFromItems, salePriceToStore } from '@/lib/booking-pricing';
import { parsePaymentAmounts, planUpdateError, resolvePlanDates } from '@/lib/payment-plan';
import { getSessionUser } from '@/lib/get-tenant';
import { itineraryForDb } from '@/lib/itinerary-db';
import { notifyActivity, formatMoney } from '@/lib/activity';
import { checkGoalReached } from '@/lib/goals';
import { addAutoTicketsForSale } from '@/lib/raffles';
import { resolveAgent } from '@/lib/booking-agent';
import { allocationPermissionError, debtsFromFormItems, paySuppliersFromIncome, validateAllocations, type Allocation, type SupplierDebt } from '@/lib/supplier-allocation';
import { initialPaymentAmount, registerInitialPayment, validateInitialPaymentAccount } from '@/lib/initial-payment';
import { prisma } from '@/lib/prisma';
import { firstItemDateProblem, hotelNights, itemDbDates } from '@/lib/item-dates';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const access = await requireAccess('ventas');
    const tenantId = access.tenantId;
    const { searchParams } = new URL(request.url);

    const dateFrom = searchParams.get('dateFrom');
    const dateTo = searchParams.get('dateTo');
    const clientId = searchParams.get('clientId');
    const destinationId = searchParams.get('destinationId');
    const supplierId = searchParams.get('supplierId');
    const folio = searchParams.get('folio');

    const where: any = { ...access.bookingScope, type: 'SALE' };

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
        hotel: true,
        passengers: true,
        items: {
          include: { hotel: true, destination: { include: { season: true } }, supplier: true },
          orderBy: { sortOrder: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Buscar por folio (ultimos 8 del id) o por numero de reservacion (de la venta o de sus servicios)
    const term = folio?.trim().toUpperCase() ?? '';
    const filteredBookings = term
      ? bookings.filter(
          (b) =>
            b.id.slice(-8).toUpperCase().includes(term) ||
            (b.reservationNumber ?? '').toUpperCase().includes(term) ||
            b.items.some((i) => (i.reservationNumber ?? '').toUpperCase().includes(term))
        )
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
    console.error('Error fetching sales:', error);
    return NextResponse.json({ error: 'Error fetching sales' }, { status: 500 });
  }
}

// Crear con llave de idempotencia: un reintento (sin conexion, doble clic) no duplica
export async function POST(request: NextRequest) {
  try {
    return await withIdempotency(request, 'sale', async () => (await requireAccess('ventas', 'create')).tenantId, () => createSale(request));
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error creating sale:', error);
    return NextResponse.json({ error: 'No se pudo crear la venta. Antes de capturarla otra vez, revisa en Ventas que no se haya guardado.' }, { status: 500 });
  }
}

/** La venta quedo guardada pero algo despues fallo: que le decimos a quien la capturo. */
const SAVED_WITH_ISSUE = {
  detalle: 'La venta se guardó, pero faltó parte del detalle (servicios, pasajeros o plan de pagos). Revísala y complétala con «Editar». No la captures de nuevo.',
  anticipo: 'La venta se guardó, pero el anticipo no entró a la cuenta. Regístralo desde la venta con «Registrar anticipo». No la captures de nuevo.',
  proveedores: 'La venta y el anticipo se guardaron, pero no se registró el pago a proveedores. Regístralo desde la venta. No la captures de nuevo.',
  avisos: null,
} as const;

async function createSale(request: NextRequest) {
  try {
    const access = await requireAccess('ventas', 'create');
    const tenantId = access.tenantId;
    const body = await request.json();

    // Calculate net cost - from items if provided, otherwise from legacy fields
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

    // Get current user for createdBy
    const sessionUser = await getSessionUser();
    // Agente de la venta: quien la crea, salvo que tenga permiso de asignar a otro
    const agent = await resolveAgent(access, 'ventas', body.sellerId, sessionUser?.id ?? access.userId);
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

    // El anticipo (o el pago de contado) entra a una cuenta bancaria: es obligatoria
    const initialAmount = initialPaymentAmount({ paymentType: body.paymentType, totalPrice: body.totalPrice, downPayment: body.downPayment || 0 });
    let initialAccount: string | null = null;
    if (initialAmount > 0) {
      const check = await validateInitialPaymentAccount(access, body.bankAccountId);
      if ('error' in check) return NextResponse.json({ error: check.error }, { status: check.status });
      initialAccount = check.bankAccountId;
    }

    // Parte del anticipo / pago de contado que se paga en ese momento a proveedores
    let supplierDebts: SupplierDebt[] = [];
    let allocations: Allocation[] = [];
    if (initialAccount && Array.isArray(body.supplierAllocations) && body.supplierAllocations.length) {
      supplierDebts = await debtsFromFormItems(items, tenantId);
      const alloc = validateAllocations(body.supplierAllocations, supplierDebts, initialAmount);
      if ('error' in alloc) return NextResponse.json({ error: alloc.error }, { status: 400 });
      const permError = allocationPermissionError(access, alloc.allocations);
      if (permError) return NextResponse.json({ error: permError }, { status: 403 });
      allocations = alloc.allocations;
    }

    const booking = await prisma.booking.create({
      data: {
        tenantId,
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
        ...(body.itinerary !== undefined && { itinerary: itineraryForDb(body.itinerary) }),
        saleDate: body.saleDate ? new Date(body.saleDate) : new Date(),
        status: body.paymentType === 'CASH' ? 'COMPLETED' : 'ACTIVE',
        supplierId: body.supplierId || null,
        supplierDeadline: body.supplierDeadline ? new Date(body.supplierDeadline) : null,
        hotelId: body.hotelId || null,
        createdBy: agent.agentId,
        type: 'SALE',
        reservationNumber: body.reservationNumber || null,
        paymentFrequency: body.paymentFrequency || 'QUINCENAL',
      },
    });

    // Desde aqui la venta YA existe. Si algo posterior falla NO se responde
    // "no se guardo": la persona la capturaria otra vez y quedaria duplicada
    // (con el dinero dos veces). Se responde la venta con un aviso de que completar.
    let step: 'detalle' | 'anticipo' | 'proveedores' | 'avisos' = 'detalle';
    try {
    // Create passengers if provided
    if (body.passengers && Array.isArray(body.passengers) && body.passengers.length > 0) {
      await prisma.bookingPassenger.createMany({
        data: body.passengers.map((p: any) => ({
          bookingId: booking.id,
          name: p.name,
          type: p.type || 'ADULT',
          age: p.age || null,
          isHolder: p.isHolder || false,
        })),
      });
    }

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

    // Create payment plan for credit sales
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

    if (initialAccount) {
      step = 'anticipo';
      const client = await prisma.client.findUnique({ where: { id: booking.clientId }, select: { fullName: true } });
      const income = await registerInitialPayment({ tenantId, booking, bankAccountId: initialAccount, clientName: client?.fullName || 'Cliente', note: body.initialPaymentNote, createdBy: access.userId, paymentMethod: body.initialPaymentMethod });
      step = 'proveedores';
      await paySuppliersFromIncome({
        sourceTransactionId: income?.id,
        access,
        bookingId: booking.id,
        bankAccountId: initialAccount,
        allocations,
        debts: supplierDebts,
        source: booking.paymentType === 'CASH' ? 'pago de contado' : 'anticipo',
        user: sessionUser ? { id: sessionUser.id, name: sessionUser.name } : null,
      });
    }

    step = 'avisos';
    const result = await prisma.booking.findUnique({
      where: { id: booking.id },
      include: {
        client: true,
        destination: {
          include: { season: true },
        },
        payments: true,
        supplier: true,
        hotel: true,
        passengers: true,
        items: {
          include: { hotel: true, destination: { include: { season: true } }, supplier: true, passengers: true },
          orderBy: { sortOrder: 'asc' },
        },
      },
    });


    if (sessionUser) {
      await notifyActivity({
        tenantId,
        actor: { id: sessionUser.id, name: sessionUser.name },
        type: 'SALE_CREATED',
        title: 'Nueva venta',
        body: `${sessionUser.name} registró una venta a ${result?.client?.fullName || 'un cliente'} por ${formatMoney(booking.totalPrice)}`,
        url: `/sales/${booking.id}`,
      });
      // ¿Con esta venta llego a su meta del mes? -> confeti
      if (agent.agentId) await checkGoalReached({ tenantId, sellerId: agent.agentId, saleDate: booking.saleDate, saleAmount: booking.totalPrice });
    }
    // Venta hecha desde un prospecto: lo liga y lo pasa a "Vendido"
    await linkBookingToLead(access, body.leadId, { id: booking.id, type: 'SALE', totalPrice: booking.totalPrice, clientId: booking.clientId });
    // Rifas con boletos automaticos por venta (opcional por rifa)
    await addAutoTicketsForSale({
      tenantId,
      bookingId: booking.id,
      clientId: booking.clientId,
      sellerId: agent.agentId,
      totalPrice: booking.totalPrice,
    });

    return NextResponse.json(result, { status: 201 });
    } catch (error) {
      console.error(`Sale ${booking.id} was saved but failed at step "${step}":`, error);
      return NextResponse.json({ id: booking.id, warning: SAVED_WITH_ISSUE[step] }, { status: 201 });
    }
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error creating sale:', error);
    return NextResponse.json({ error: 'No se pudo crear la venta. Antes de capturarla otra vez, revisa en Ventas que no se haya guardado.' }, { status: 500 });
  }
}
