import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { getSessionUser } from '@/lib/get-tenant';
import { publishToTenant } from '@/lib/realtime';
import { SaleChargeError, collectCharge } from '@/lib/sale-charges';

export const dynamic = 'force-dynamic';

const schema = z.object({
  amount: z.number().positive('Escribe cuánto te pagó').max(100_000_000),
  bankAccountId: z.string().min(1, 'Elige a qué cuenta entra el pago').max(60),
  paymentMethod: z.string().max(30).optional(),
  note: z.string().max(200).optional(),
});

/** Cobrar un cargo extra: entra a la cuenta elegida como ingreso de la venta. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; chargeId: string }> }) {
  try {
    const access = await requireAccess('ventas', 'payments');
    const { id, chargeId } = await params;
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
    const user = await getSessionUser();
    await collectCharge({ access, bookingId: id, chargeId, ...parsed.data, user: user ? { id: user.id, name: user.name } : null });
    publishToTenant(access.tenantId, 'data-changed', { entity: 'sales', id });
    publishToTenant(access.tenantId, 'data-changed', { entity: 'bank-accounts' });
    publishToTenant(access.tenantId, 'data-changed', { entity: 'cash' });
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    if (error instanceof SaleChargeError) return NextResponse.json({ error: error.message }, { status: error.status });
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error collecting charge:', error);
    return NextResponse.json({ error: 'No se pudo registrar el cobro' }, { status: 500 });
  }
}
