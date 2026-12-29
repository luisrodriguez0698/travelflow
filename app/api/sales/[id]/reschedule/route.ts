import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { getSessionUser } from '@/lib/get-tenant';
import { logAudit } from '@/lib/audit';
import { publishToTenant } from '@/lib/realtime';
import { rescheduleError, shiftDate, shiftDays } from '@/lib/sale-changes';
import { SaleChargeError, collectCharge, createCharge, validSupplier } from '@/lib/sale-charges';
import { withIdempotency } from '@/lib/idempotency';

export const dynamic = 'force-dynamic';

const isoDate = z.string().max(40).refine((v) => !Number.isNaN(Date.parse(v)), 'Fecha no válida');

const schema = z.object({
  departureDate: isoDate,
  returnDate: isoDate.nullable().optional(),
  reason: z.string().trim().min(3, 'Escribe el motivo del cambio').max(300),
  /** Recorre las fechas de los servicios (vuelos, tours) los mismos dias */
  shiftItems: z.boolean().default(true),
  charge: z
    .object({
      amount: z.number().min(0).max(100_000_000),
      supplierCost: z.number().min(0).max(100_000_000).default(0),
      supplierId: z.string().max(60).nullable().optional(),
    })
    .optional(),
  /** Cobrar el cargo en este momento (opcional) */
  collect: z
    .object({
      amount: z.number().positive().max(100_000_000),
      bankAccountId: z.string().min(1).max(60),
      paymentMethod: z.string().max(30).optional(),
    })
    .optional(),
});

const ITEM_DATE_FIELDS = [
  'departureTime',
  'arrivalTime',
  'tourDate',
  'returnDepartureTime',
  'returnArrivalTime',
  'supplierDeadline',
  // Entrada / salida del hotel y fechas de vuelo / transporte
  'checkIn',
  'checkOut',
  'serviceDate',
  'returnServiceDate',
] as const;
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

type Ctx = { params: Promise<{ id: string }> };

function errorResponse(error: unknown) {
  if (error instanceof SaleChargeError) return NextResponse.json({ error: error.message }, { status: error.status });
  const accessError = accessErrorResponse(error);
  if (accessError) return accessError;
  console.error('Error rescheduling sale:', error);
  return NextResponse.json({ error: 'No se pudo reprogramar la venta' }, { status: 500 });
}

/** Cambio de fecha. Con llave de idempotencia: un reintento no recorre las fechas ni crea el cargo dos veces. */
export async function POST(request: NextRequest, ctx: Ctx) {
  try {
    return await withIdempotency(request, 'reschedule', async () => (await requireAccess('ventas', 'edit')).tenantId, () => reschedule(request, ctx));
  } catch (error) {
    return errorResponse(error);
  }
}

/** Cambio de fecha de la venta: nuevas fechas, servicios recorridos y (si aplica) un cargo por el cambio. */
async function reschedule(request: NextRequest, { params }: Ctx) {
  try {
    const access = await requireAccess('ventas', 'edit');
    const { id } = await params;
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
    const body = parsed.data;

    const booking = await prisma.booking.findFirst({
      where: { id, ...access.bookingScope, type: 'SALE' },
      select: { id: true, status: true, departureDate: true, returnDate: true },
    });
    if (!booking) return NextResponse.json({ error: 'Venta no encontrada' }, { status: 404 });
    if (booking.status === 'CANCELLED') return NextResponse.json({ error: 'La venta está cancelada: no se puede reprogramar' }, { status: 400 });

    const departure = new Date(body.departureDate);
    const returnDate = body.returnDate ? new Date(body.returnDate) : null;
    const chargeAmount = body.charge?.amount ?? 0;
    const supplierCost = body.charge?.supplierCost ?? 0;
    const err = rescheduleError({ departure, returnDate, charge: chargeAmount, supplierCost });
    if (err) return NextResponse.json({ error: err }, { status: 400 });
    if (body.collect && chargeAmount <= 0) return NextResponse.json({ error: 'No hay cargo que cobrar' }, { status: 400 });
    if (body.collect && body.collect.amount > chargeAmount + 0.005) return NextResponse.json({ error: 'No puedes cobrar más que el cargo' }, { status: 400 });
    if (body.collect && !access.can('ventas', 'payments')) return NextResponse.json({ error: 'No tienes permiso para registrar cobros' }, { status: 403 });
    // Proveedor valido antes de mover nada
    await validSupplier(access.tenantId, body.charge?.supplierId);

    const delta = shiftDays(booking.departureDate, departure);
    // Sin fecha de regreso nueva: se recorre la anterior lo mismo que la salida
    const newReturn = body.returnDate !== undefined ? returnDate : shiftDate(booking.returnDate, delta);
    const user = await getSessionUser();
    const actor = user ? { id: user.id, name: user.name } : null;

    let shifted = 0;
    await prisma.$transaction(async (tx) => {
      await tx.booking.update({
        where: { id: booking.id },
        data: { departureDate: departure, returnDate: newReturn, updatedBy: user?.id ?? null },
      });
      if (body.shiftItems && delta !== 0) {
        const items = await tx.bookingItem.findMany({
          where: { bookingId: booking.id },
          select: {
            id: true,
            departureTime: true,
            arrivalTime: true,
            tourDate: true,
            returnDepartureTime: true,
            returnArrivalTime: true,
            supplierDeadline: true,
            checkIn: true,
            checkOut: true,
            serviceDate: true,
            returnServiceDate: true,
          },
        });
        for (const it of items) {
          const data: Partial<Record<(typeof ITEM_DATE_FIELDS)[number], Date | null>> = {};
          for (const f of ITEM_DATE_FIELDS) if (it[f]) data[f] = shiftDate(it[f], delta);
          if (Object.keys(data).length) {
            await tx.bookingItem.update({ where: { id: it.id }, data });
            shifted++;
          }
        }
      }
    });

    const details = { from: { departure: day(booking.departureDate), return: day(booking.returnDate) }, to: { departure: day(departure), return: day(newReturn) }, delta };
    let chargeId: string | null = null;
    let collectError: string | null = null;
    if (chargeAmount > 0) {
      const charge = await createCharge({
        access,
        bookingId: booking.id,
        kind: 'DATE_CHANGE',
        description: `Cambio de fecha: ${body.reason}`,
        amount: chargeAmount,
        supplierCost,
        supplierId: body.charge?.supplierId,
        details,
        user: actor,
      });
      chargeId = charge.id;
      if (body.collect) {
        // Si el cobro falla, el cambio y el cargo ya quedaron: se cobra despues desde "Cargos extra"
        try {
          await collectCharge({ access, bookingId: booking.id, chargeId: charge.id, ...body.collect, user: actor });
        } catch (e) {
          collectError = e instanceof SaleChargeError ? e.message : 'No se pudo registrar el cobro';
        }
      }
    }

    if (actor) {
      await logAudit({
        tenantId: access.tenantId,
        userId: actor.id,
        userName: actor.name,
        action: 'UPDATE',
        entity: 'sales',
        entityId: booking.id,
        changes: { _context: `Reprogramada: ${details.from.departure ?? 'sin fecha'} → ${details.to.departure}. ${body.reason}`, ...details, shiftedItems: shifted },
      });
    }

    publishToTenant(access.tenantId, 'data-changed', { entity: 'sales', id: booking.id });
    if (body.collect && !collectError) {
      publishToTenant(access.tenantId, 'data-changed', { entity: 'bank-accounts' });
      publishToTenant(access.tenantId, 'data-changed', { entity: 'cash' });
    }
    return NextResponse.json({ ok: true, id: booking.id, delta, shiftedItems: shifted, chargeId, collectError });
  } catch (error) {
    return errorResponse(error);
  }
}
