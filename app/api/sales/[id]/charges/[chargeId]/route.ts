import { NextRequest, NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { getSessionUser } from '@/lib/get-tenant';
import { publishToTenant } from '@/lib/realtime';
import { SaleChargeError, waiveCharge } from '@/lib/sale-charges';

export const dynamic = 'force-dynamic';

/** Quitar un cargo extra: ya no se le cobra al cliente (solo si no tiene cobros). */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string; chargeId: string }> }) {
  try {
    const access = await requireAccess('ventas', 'edit');
    const { id, chargeId } = await params;
    const user = await getSessionUser();
    await waiveCharge({ access, bookingId: id, chargeId, user: user ? { id: user.id, name: user.name } : null });
    publishToTenant(access.tenantId, 'data-changed', { entity: 'sales', id });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof SaleChargeError) return NextResponse.json({ error: error.message }, { status: error.status });
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error waiving charge:', error);
    return NextResponse.json({ error: 'No se pudo quitar el cargo' }, { status: 500 });
  }
}
