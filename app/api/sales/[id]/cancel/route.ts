import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { getSessionUser } from '@/lib/get-tenant';
import { logAudit } from '@/lib/audit';
import { salePaid, cancellationError, cancellationSummary } from '@/lib/sale-money';
import { debitAccount, insufficientFundsResponse, spendError } from '@/lib/bank-balance';
import { daysUntil, normalizePolicy, policyLines, suggestCancellation } from '@/lib/sale-changes';
import { publishToTenant } from '@/lib/realtime';

export const dynamic = 'force-dynamic';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Lo que hay en juego al cancelar: lo cobrado, lo pagado a cada proveedor y comisiones ya pagadas. */
async function loadContext(id: string, scope: object) {
  const booking = await prisma.booking.findFirst({
    where: { id, ...scope, type: 'SALE' },
    select: {
      id: true,
      status: true,
      notes: true,
      paymentType: true,
      totalPrice: true,
      downPayment: true,
      departureDate: true,
      tenant: { select: { cancellationPolicy: true } },
      client: { select: { fullName: true } },
      payments: { select: { paidAmount: true } },
    },
  });
  if (!booking) return null;
  const supplierPayments = await prisma.supplierPayment.findMany({
    where: { bookingId: id, status: 'ACTIVE' },
    select: { supplierId: true, amount: true, supplier: { select: { name: true } } },
  });
  const bySupplier = new Map<string, { supplierId: string; name: string; paid: number }>();
  for (const p of supplierPayments) {
    const row = bySupplier.get(p.supplierId) ?? { supplierId: p.supplierId, name: p.supplier?.name || 'Proveedor', paid: 0 };
    row.paid = round2(row.paid + p.amount);
    bySupplier.set(p.supplierId, row);
  }
  const commissionPaid = await prisma.commissionPayoutItem
    .count({ where: { bookingId: id, payout: { status: { not: 'CANCELLED' } } } })
    .catch(() => 0);
  return {
    booking,
    paid: salePaid(booking, booking.payments),
    suppliers: [...bySupplier.values()],
    commissionPaid: commissionPaid > 0,
  };
}

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await requireAccess('ventas', 'edit');
    const ctx = await loadContext(params.id, access.bookingScope);
    if (!ctx) return NextResponse.json({ error: 'Venta no encontrada' }, { status: 404 });
    // Politica de la agencia: solo SUGIERE cuanto retener; quien cancela decide
    const raw = ctx.booking.tenant?.cancellationPolicy;
    const tiers = Array.isArray(raw) ? normalizePolicy(raw) : null;
    const daysLeft = ctx.booking.departureDate ? daysUntil(ctx.booking.departureDate) : null;
    return NextResponse.json({
      status: ctx.booking.status,
      paid: ctx.paid,
      total: ctx.booking.totalPrice,
      departureDate: ctx.booking.departureDate,
      daysLeft,
      policy: tiers ? policyLines(tiers) : null,
      suggestion: tiers ? suggestCancellation({ tiers, daysLeft, total: ctx.booking.totalPrice, paid: ctx.paid }) : null,
      suppliers: ctx.suppliers,
      commissionPaid: ctx.commissionPaid,
    });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error loading cancellation:', error);
    return NextResponse.json({ error: 'No se pudo cargar la venta' }, { status: 500 });
  }
}

const schema = z.object({
  reason: z.string().trim().min(3, 'Escribe el motivo de la cancelación').max(500),
  refund: z.number().min(0).max(100_000_000),
  refundAccountId: z.string().max(60).nullable().optional(),
  recoveries: z
    .array(z.object({ supplierId: z.string().max(60), amount: z.number().min(0).max(100_000_000) }))
    .max(50)
    .default([]),
  recoveryAccountId: z.string().max(60).nullable().optional(),
  // Penalizacion que el cliente queda debiendo (paso de lo que pago): se registra como cargo pendiente
  chargeOwed: z.number().min(0).max(100_000_000).optional(),
});

/** Cancela la venta: devuelve al cliente, registra lo que regresan los proveedores y deja la venta como cancelada. */
export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await requireAccess('ventas', 'edit');
    const tenantId = access.tenantId;
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
    const body = parsed.data;

    const ctx = await loadContext(params.id, access.bookingScope);
    if (!ctx) return NextResponse.json({ error: 'Venta no encontrada' }, { status: 404 });
    if (ctx.booking.status === 'CANCELLED') return NextResponse.json({ error: 'Esta venta ya está cancelada' }, { status: 400 });

    const refund = round2(body.refund);
    const recoveries = body.recoveries.map((r) => ({ ...r, amount: round2(r.amount) })).filter((r) => r.amount > 0);
    for (const r of recoveries) {
      const row = ctx.suppliers.find((s) => s.supplierId === r.supplierId);
      if (!row) return NextResponse.json({ error: 'Ese proveedor no tiene pagos en esta venta' }, { status: 400 });
      if (r.amount > row.paid + 0.01) {
        return NextResponse.json({ error: `${row.name} no puede regresar más de lo que le pagaste ($${row.paid.toLocaleString('es-MX')})` }, { status: 400 });
      }
    }
    const supplierPaid = round2(ctx.suppliers.reduce((s, r) => s + r.paid, 0));
    const supplierRecovered = round2(recoveries.reduce((s, r) => s + r.amount, 0));
    const input = { paid: ctx.paid, refund, supplierPaid, supplierRecovered };
    const err = cancellationError(input);
    if (err) return NextResponse.json({ error: err }, { status: 400 });

    // Las cuentas tienen que ser de las que esta persona puede usar
    const refundAccount =
      refund > 0
        ? await prisma.bankAccount.findFirst({ where: { id: body.refundAccountId || '', ...access.bankScope, isActive: true, deletedAt: null } })
        : null;
    if (refund > 0 && !refundAccount) return NextResponse.json({ error: 'Elige de qué cuenta sale la devolución' }, { status: 400 });
    const noFunds = refundAccount ? await spendError(refundAccount, refund) : null;
    if (noFunds) return NextResponse.json({ error: noFunds }, { status: 400 });
    const recoveryAccount =
      supplierRecovered > 0
        ? await prisma.bankAccount.findFirst({ where: { id: body.recoveryAccountId || '', ...access.bankScope, isActive: true, deletedAt: null } })
        : null;
    if (supplierRecovered > 0 && !recoveryAccount) return NextResponse.json({ error: 'Elige a qué cuenta entra lo que regresan los proveedores' }, { status: 400 });

    const chargeOwed = round2(body.chargeOwed ?? 0);
    if (chargeOwed > round2(ctx.booking.totalPrice) + 0.01) {
      return NextResponse.json({ error: 'La penalización pendiente no puede ser mayor que el total de la venta' }, { status: 400 });
    }
    if (chargeOwed > 0 && refund > 0) {
      return NextResponse.json({ error: 'Si le devuelves dinero no puede quedar debiendo penalización' }, { status: 400 });
    }

    const user = await getSessionUser();
    const summary = cancellationSummary(input);
    const clientName = ctx.booking.client?.fullName || 'cliente';
    const stamp = new Date().toLocaleDateString('es-MX', { timeZone: 'America/Mexico_City' });
    const note = `Cancelada el ${stamp}: ${body.reason}`;

    await prisma.$transaction(async (tx) => {
      // Solo cancela si sigue activa (evita doble cancelacion con dos clics)
      const updated = await tx.booking.updateMany({
        where: { id: ctx.booking.id, tenantId, status: { not: 'CANCELLED' } },
        data: { status: 'CANCELLED', notes: ctx.booking.notes ? `${ctx.booking.notes}\n\n${note}` : note, updatedBy: user?.id ?? null },
      });
      if (updated.count === 0) throw new Error('ALREADY_CANCELLED');

      if (refundAccount && refund > 0) {
        await tx.bankTransaction.create({
          data: {
            tenantId,
            bankAccountId: refundAccount.id,
            type: 'EXPENSE',
            category: 'NO_GASTO',
            amount: refund,
            description: `Devolución por cancelación: ${clientName}`,
            reference: body.reason.slice(0, 190),
            bookingId: ctx.booking.id,
            createdBy: user?.id ?? null,
          },
        });
        await debitAccount(tx, refundAccount.id, refund, refundAccount.referenceName);
      }

      if (recoveryAccount) {
        for (const r of recoveries) {
          const name = ctx.suppliers.find((s) => s.supplierId === r.supplierId)?.name || 'Proveedor';
          await tx.bankTransaction.create({
            data: {
              tenantId,
              bankAccountId: recoveryAccount.id,
              type: 'INCOME',
              amount: r.amount,
              description: `Reembolso de proveedor por cancelación: ${name}`,
              reference: clientName.slice(0, 190),
              bookingId: ctx.booking.id,
              createdBy: user?.id ?? null,
            },
          });
        }
        await tx.bankAccount.update({ where: { id: recoveryAccount.id }, data: { currentBalance: { increment: supplierRecovered } } });
      }

      if (chargeOwed > 0) {
        await tx.saleCharge.create({
          data: {
            tenantId,
            bookingId: ctx.booking.id,
            kind: 'CANCELLATION_FEE',
            description: `Penalización por cancelación: ${body.reason}`.slice(0, 300),
            amount: chargeOwed,
            createdBy: user?.id ?? null,
          },
        });
      }
    });

    if (user) {
      await logAudit({
        tenantId,
        userId: user.id,
        userName: user.name,
        action: 'UPDATE',
        entity: 'bookings',
        entityId: ctx.booking.id,
        changes: { status: 'CANCELLED', reason: body.reason, refund, supplierRecovered, chargeOwed, ...summary },
      });
    }

    publishToTenant(tenantId, 'data-changed', { entity: 'bank-accounts' });
    return NextResponse.json({ ok: true, chargeOwed, ...summary });
  } catch (error) {
    if (error instanceof Error && error.message === 'ALREADY_CANCELLED') {
      return NextResponse.json({ error: 'Esta venta ya está cancelada' }, { status: 400 });
    }
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    const fundsError = insufficientFundsResponse(error);
    if (fundsError) return fundsError;
    console.error('Error cancelling sale:', error);
    return NextResponse.json({ error: 'No se pudo cancelar la venta' }, { status: 500 });
  }
}
