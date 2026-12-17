import { NextRequest, NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { CashError, cancelHandover, decideHandover } from '@/lib/cash-boxes';
import { CASH_MODULES } from '@/lib/cash-shared';

export const dynamic = 'force-dynamic';

/** { action: 'confirm' | 'reject' | 'cancel', note? } */
export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await requireAccess(CASH_MODULES);
    const body = (await request.json().catch(() => ({}))) as { action?: string; note?: unknown };
    const note = typeof body.note === 'string' ? body.note : null;
    if (body.action === 'confirm' || body.action === 'reject') {
      return NextResponse.json(await decideHandover(access, params.id, body.action, note));
    }
    if (body.action === 'cancel') return NextResponse.json(await cancelHandover(access, params.id));
    return NextResponse.json({ error: 'Acción inválida' }, { status: 400 });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    if (error instanceof CashError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Cash handover decision failed', error);
    return NextResponse.json({ error: 'No se pudo actualizar la entrega' }, { status: 500 });
  }
}
