import { NextRequest, NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { saleTotalFromItems, salePriceToStore } from '@/lib/booking-pricing';
import { parsePaymentAmounts, planChangeError, planStartFromFirstDue, reapplyPaid, resolvePlanDates } from '@/lib/payment-plan';
import { resolveAgent } from '@/lib/booking-agent';
import { findInitialPayment, initialPaymentAmount, INITIAL_PAYMENT_REFS } from '@/lib/initial-payment';
import { prisma } from '@/lib/prisma';
import { firstItemDateProblem, hotelNights, itemDbDates } from '@/lib/item-dates';
import { getSessionUser } from '@/lib/get-tenant';
import { itineraryForDb } from '@/lib/itinerary-db';
import { publishToTenant } from '@/lib/realtime';
import { SaleRemovalError, deleteSaleWithMoney } from '@/lib/sale-removal';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const access = await requireAccess('ventas');
    const tenantId = access.tenantId;
    const { id } = await params;
    
    const booking = await prisma.booking.findFirst({
      where: { id, ...access.bookingScope, type: 'SALE' },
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
          include: { hotel: true, passengers: true },
          orderBy: { sortOrder: 'asc' },
        },
      },
    });

    if (!booking) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    return NextResponse.json(booking);
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error fetching sale:', error);
    return NextResponse.json({ error: 'Error fetching sale' }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const access = await requireAccess('ventas', 'edit');
    const tenantId = access.tenantId;
    const { id } = await params;
    const body = await request.json();

    // Verify ownership
    const existing = await prisma.booking.findFirst({
      where: { id, ...access.bookingScope, type: 'SALE' },
    });

    if (!existing) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const agent = await resolveAgent(access, 'ventas', body.sellerId, existing.createdBy);
    if ('error' in agent) return NextResponse.json({ error: agent.error }, { status: agent.status });

    // Si el anticipo ya entro a un banco, no se puede cambiar su monto aqui (descuadraria la cuenta)
    const registered = await findInitialPayment(id);
    if (registered) {
      const newInitial = initialPaymentAmount({ paymentType: body.paymentType, totalPrice: saleTotalFromItems(body.items) ?? body.totalPrice, downPayment: body.downPayment || 0 });
      if (Math.abs(newInitial - registered.amount) > 0.01) {
        const what = existing.paymentType === 'CASH' ? 'pago de contado' : 'anticipo';
        return NextResponse.json(
          {
            error: `El ${what} ya está registrado en ${registered.bankAccount.referenceName} por $${registered.amount.toLocaleString('es-MX')}. Para cambiarlo, primero cancela ese movimiento en Bancos.`,
          },
          { status: 400 }
        );
      }
    }

    // Calculate net cost - from items if provided, otherwise from legacy fields
    const items: any[] = body.items || [];
    // Cada servicio debe caer dentro de las fechas del viaje (habitaciones: entrada y salida obligatorias)
    const dateProblem = Array.isArray(body.items) ? firstItemDateProblem(items, { start: body.departureDate || existing.departureDate, end: body.returnDate || existing.returnDate }) : null;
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

    // Plan de pagos: montos personalizados del formulario (o reparto automatico)
    const plan = body.paymentType === 'CREDIT' && body.numberOfPayments > 0
      ? parsePaymentAmounts(body.paymentAmounts, body.numberOfPayments, body.totalPrice - (body.downPayment || 0))
      : { amounts: [] as number[] };
    if ('error' in plan) return NextResponse.json({ error: plan.error }, { status: 400 });

    // Plan actual (con lo ya abonado): se respeta al editar
    const oldPlans = await prisma.paymentPlan.findMany({ where: { bookingId: id }, orderBy: { paymentNumber: 'asc' } });
    const paidSum = Math.round(oldPlans.reduce((s, p) => s + (p.paidAmount || 0), 0) * 100) / 100;

    // Fechas de los pagos: personalizadas (si vienen) o por frecuencia. Sin fecha de
    // inicio, se conserva el calendario actual (no se recorre a hoy).
    const frequency0 = body.paymentFrequency || existing.paymentFrequency || 'QUINCENAL';
    const planDates = body.paymentType === 'CREDIT' && body.numberOfPayments > 0
      ? resolvePlanDates({
          frequency: frequency0,
          start: body.paymentStartDate
            ? new Date(body.paymentStartDate)
            : oldPlans.length
              ? planStartFromFirstDue(oldPlans[0].dueDate, frequency0)
              : new Date(),
          count: body.numberOfPayments,
          customDates: body.paymentDates,
        })
      : { dates: [] as Date[] };
    if ('error' in planDates) return NextResponse.json({ error: planDates.error }, { status: 400 });
    // Personalizado con fechas: tambien se guardan sobre el plan existente
    const customDatesSent = frequency0 === 'PERSONALIZADO' && Array.isArray(body.paymentDates);

    // Montos editados sin regenerar el plan: validar contra lo ya abonado antes de guardar
    const keepsPlan =
      existing.paymentType === body.paymentType &&
      existing.numberOfPayments === body.numberOfPayments &&
      existing.downPayment === body.downPayment &&
      existing.totalPrice === body.totalPrice;
    const savedPlans = keepsPlan && (body.paymentAmounts != null || customDatesSent) && plan.amounts.length
      ? oldPlans
      : [];
    if (savedPlans.length && savedPlans.length !== plan.amounts.length) {
      return NextResponse.json({ error: 'El plan de pagos cambió; recarga la página' }, { status: 400 });
    }

    // Fechas reales de los abonos: dicen cuando quedo pagada cada cuota al reacomodar
    const abonos = paidSum > 0
      ? await prisma.bankTransaction.findMany({
          where: {
            bookingId: id,
            type: 'INCOME',
            status: 'ACTIVE',
            OR: [{ reference: null }, { reference: { notIn: Object.values(INITIAL_PAYMENT_REFS) } }],
          },
          select: { date: true, amount: true },
          orderBy: { date: 'asc' },
        })
      : [];
    const lastPaidDate = oldPlans.reduce<Date | null>(
      (d, p) => (p.paidDate && (!d || p.paidDate > d) ? p.paidDate : d),
      null
    );

    // Plan nuevo: cambio de tipo, numero de pagos, anticipo o total (o venta a credito sin plan)
    const newCredit = body.paymentType === 'CREDIT' && body.numberOfPayments > 0;
    const regenerate = !keepsPlan || (newCredit && oldPlans.length === 0);
    if (regenerate) {
      // Lo ya abonado tiene que caber en el plan nuevo
      const changeError = planChangeError({
        paid: paidSum,
        paymentType: body.paymentType,
        financed: body.totalPrice - (body.downPayment || 0),
      });
      if (changeError) return NextResponse.json({ error: changeError }, { status: 400 });

      const applied = newCredit ? reapplyPaid(plan.amounts, paidSum, abonos, lastPaidDate ?? new Date()) : [];
      const rows = applied.map((a, i) => ({
        bookingId: id,
        paymentNumber: i + 1,
        dueDate: planDates.dates[i],
        amount: plan.amounts[i],
        paidAmount: a.paidAmount,
        status: a.status,
        paidDate: a.paidDate,
      }));
      // Liquidada si todo quedo pagado; si estaba liquidada y ahora debe, vuelve a activa
      const allPaid = rows.length > 0 && rows.every((r) => r.status === 'PAID');
      const nextStatus =
        existing.status === 'CANCELLED' || !newCredit ? existing.status
          : allPaid ? 'COMPLETED'
          : existing.status === 'COMPLETED' ? 'ACTIVE'
          : existing.status;

      // Todo o nada: si entro un abono mientras tanto, no se toca nada
      try {
        await prisma.$transaction(async (tx) => {
          const current = await tx.paymentPlan.findMany({ where: { bookingId: id }, select: { paidAmount: true } });
          const paidNow = current.reduce((s, p) => s + (p.paidAmount || 0), 0);
          if (Math.abs(paidNow - paidSum) > 0.01) throw new Error('PLAN_CHANGED');
          await tx.paymentPlan.deleteMany({ where: { bookingId: id } });
          if (rows.length) await tx.paymentPlan.createMany({ data: rows });
          await tx.booking.update({
            where: { id },
            data: {
              totalPrice: body.totalPrice,
              paymentType: body.paymentType,
              downPayment: body.downPayment || 0,
              numberOfPayments: body.numberOfPayments || 1,
              paymentFrequency: body.paymentFrequency || existing.paymentFrequency,
              status: nextStatus,
            },
          });
        });
      } catch (e) {
        if (e instanceof Error && e.message === 'PLAN_CHANGED') {
          return NextResponse.json(
            { error: 'Se registró un abono mientras editabas. Recarga la página y vuelve a guardar.' },
            { status: 409 }
          );
        }
        throw e;
      }
      // El estado lo decide el plan, no el formulario
      body.status = nextStatus;
    }

    const booking = await prisma.booking.update({
      where: { id },
      data: {
        createdBy: agent.agentId,
        clientId: body.clientId,
        destinationId: body.destinationId,
        departureDate: body.departureDate ? new Date(body.departureDate) : existing.departureDate,
        returnDate: body.returnDate ? new Date(body.returnDate) : existing.returnDate,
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
        numberOfPayments: body.numberOfPayments || 1,
        notes: body.notes || null,
        // Sin itinerario en el cuerpo (clientes viejos) se conserva el que habia
        ...(body.itinerary !== undefined && { itinerary: itineraryForDb(body.itinerary) }),
        saleDate: body.saleDate ? new Date(body.saleDate) : existing.saleDate,
        status: body.status || existing.status,
        supplierId: body.supplierId || null,
        supplierDeadline: body.supplierDeadline ? new Date(body.supplierDeadline) : null,
        hotelId: body.hotelId !== undefined ? (body.hotelId || null) : existing.hotelId,
        reservationNumber: body.reservationNumber !== undefined ? (body.reservationNumber || null) : existing.reservationNumber,
        paymentFrequency: body.paymentFrequency || existing.paymentFrequency,
      },
    });

    // Update passengers if provided
    if (body.passengers !== undefined) {
      await prisma.bookingPassenger.deleteMany({ where: { bookingId: id } });
      if (Array.isArray(body.passengers) && body.passengers.length > 0) {
        await prisma.bookingPassenger.createMany({
          data: body.passengers.map((p: any) => ({
            bookingId: id,
            name: p.name,
            type: p.type || 'ADULT',
            age: p.age || null,
            isHolder: p.isHolder || false,
          })),
        });
      }
    }

    // Update booking items if provided
    if (body.items !== undefined) {
      await prisma.bookingItem.deleteMany({ where: { bookingId: id } });
      if (Array.isArray(body.items) && body.items.length > 0) {
        for (let idx = 0; idx < body.items.length; idx++) {
          const item = body.items[idx];
          const itemPassengers: any[] = item.type === 'HOTEL' && Array.isArray(item.passengers) ? item.passengers : [];
          const createdItem = await prisma.bookingItem.create({
            data: {
              bookingId: id,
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
      }
    }

    // Personalizado: las fechas pactadas se guardan sobre el plan existente
    if (savedPlans.length && customDatesSent) {
      await prisma.$transaction(
        savedPlans
          .map((p, i) => ({ p, dueDate: planDates.dates[i] }))
          .filter(({ p, dueDate }) => dueDate && p.dueDate.getTime() !== dueDate.getTime())
          .map(({ p, dueDate }) => prisma.paymentPlan.update({ where: { id: p.id }, data: { dueDate } }))
      );
    }

    // Montos personalizados sobre el plan existente: se conservan las fechas y lo
    // abonado se reacomoda en orden (sin huecos: nunca una cuota pendiente antes de
    // una abonada, y bajar una cuota ya pagada pasa el sobrante a la siguiente)
    if (savedPlans.length && body.paymentAmounts != null) {
      const applied = reapplyPaid(plan.amounts, paidSum, abonos, lastPaidDate ?? new Date());
      const updates = savedPlans
        .map((p, i) => ({ p, amount: plan.amounts[i], a: applied[i] }))
        .filter(({ p, amount, a }) =>
          Math.abs(p.amount - amount) > 0.001 ||
          Math.abs((p.paidAmount || 0) - a.paidAmount) > 0.001 ||
          p.status !== a.status
        )
        .map(({ p, amount, a }) =>
          prisma.paymentPlan.update({
            where: { id: p.id },
            data: {
              amount,
              paidAmount: a.paidAmount,
              status: a.status,
              // Si ya estaba pagada, conserva su fecha real
              paidDate: a.status === 'PAID' ? (p.status === 'PAID' && p.paidDate ? p.paidDate : a.paidDate) : null,
            },
          })
        );
      if (updates.length) await prisma.$transaction(updates);
    }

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
          include: { hotel: true, passengers: true },
          orderBy: { sortOrder: 'asc' },
        },
      },
    });


    return NextResponse.json(result);
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error updating sale:', error);
    return NextResponse.json({ error: 'Error updating sale' }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const access = await requireAccess('ventas', 'edit');
    const tenantId = access.tenantId;
    const { id } = await params;
    const body = await request.json();

    const booking = await prisma.booking.findFirst({
      where: { id, ...access.bookingScope, type: 'SALE' },
    });

    if (!booking) {
      return NextResponse.json({ error: 'Venta no encontrada' }, { status: 404 });
    }

    const updateData: any = {};
    if (body.supplierDeadline !== undefined) {
      updateData.supplierDeadline = body.supplierDeadline ? new Date(body.supplierDeadline) : null;
    }
    if (body.supplierId !== undefined) {
      updateData.supplierId = body.supplierId || null;
    }
    if (body.notes !== undefined) {
      updateData.notes = body.notes || null;
    }
    // Itinerario editado desde el detalle de la venta (pestaña Itinerario)
    if (body.itinerary !== undefined) {
      updateData.itinerary = itineraryForDb(body.itinerary);
    }

    const updated = await prisma.booking.update({
      where: { id },
      data: updateData,
    });

    return NextResponse.json(updated);
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error updating booking:', error);
    return NextResponse.json({ error: 'Error al actualizar la venta' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const access = await requireAccess('ventas', 'delete');
    const { id } = await params;
    // ?confirmMoney=1: quien elimina vio el resumen del dinero que se anula
    const confirmMoney = request.nextUrl.searchParams.get('confirmMoney') === '1';
    const user = await getSessionUser();
    const result = await deleteSaleWithMoney({ access, bookingId: id, confirmMoney, user: user ? { id: user.id, name: user.name } : null });
    // Saldos de cuentas y cajas cambiaron: los tableros abiertos se actualizan solos
    if (result.reversed > 0) {
      publishToTenant(access.tenantId, 'data-changed', { entity: 'bank-accounts' });
      publishToTenant(access.tenantId, 'data-changed', { entity: 'cash' });
    }
    return NextResponse.json({ success: true, reversed: result.reversed });
  } catch (error) {
    if (error instanceof SaleRemovalError) return NextResponse.json({ error: error.message }, { status: error.status });
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error deleting sale:', error);
    return NextResponse.json({ error: 'No se pudo eliminar la venta' }, { status: 500 });
  }
}
