import { NextRequest, NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { CashError, cashOverview, createHandover, createTeamBoxes, ensureCashBox, setCashAlertDays } from '@/lib/cash-boxes';
import { CASH_MODULES, cashSettingsSchema, handoverInputSchema } from '@/lib/cash-shared';
import { publishToTenant } from '@/lib/realtime';

export const dynamic = 'force-dynamic';

function errorResponse(error: unknown, fallback: string) {
  const accessError = accessErrorResponse(error);
  if (accessError) return accessError;
  if (error instanceof CashError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error(fallback, error);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

/** Pantalla de Efectivo: mi caja, las del equipo (si administra Bancos) y las entregas. */
export async function GET() {
  try {
    const access = await requireAccess(CASH_MODULES);
    return NextResponse.json(await cashOverview(access));
  } catch (error) {
    return errorResponse(error, 'No se pudo cargar el efectivo');
  }
}

/**
 * multipart/form-data → nueva entrega de efectivo (fromAccountId, toAccountId, amount, note, receipt?)
 * JSON { action: 'myBox' } → crea mi caja
 * JSON { action: 'teamBoxes', userIds? } → crea las cajas que falten (bancos:create)
 * JSON { action: 'settings', alertDays } → dias para avisar (bancos:edit)
 */
export async function POST(request: NextRequest) {
  try {
    const access = await requireAccess(CASH_MODULES);
    const type = request.headers.get('content-type') || '';

    if (type.includes('multipart/form-data')) {
      const form = await request.formData();
      const parsed = handoverInputSchema.safeParse({
        fromAccountId: form.get('fromAccountId'),
        toAccountId: form.get('toAccountId'),
        amount: form.get('amount'),
        note: form.get('note') ?? undefined,
      });
      if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
      const file = form.get('receipt');
      const bytes = file instanceof File && file.size > 0 ? new Uint8Array(await file.arrayBuffer()) : null;
      return NextResponse.json(await createHandover(access, parsed.data, bytes), { status: 201 });
    }

    const body = (await request.json().catch(() => ({}))) as { action?: string; userIds?: unknown; alertDays?: unknown };
    if (body.action === 'myBox') {
      const box = await ensureCashBox(access.tenantId, access.userId);
      publishToTenant(access.tenantId, 'data-changed', { entity: 'cash' });
      return NextResponse.json(box, { status: box.created ? 201 : 200 });
    }
    if (body.action === 'teamBoxes') {
      const userIds = Array.isArray(body.userIds) ? body.userIds.filter((x): x is string => typeof x === 'string').slice(0, 500) : undefined;
      return NextResponse.json(await createTeamBoxes(access, userIds));
    }
    if (body.action === 'settings') {
      const parsed = cashSettingsSchema.safeParse({ alertDays: body.alertDays });
      if (!parsed.success) return NextResponse.json({ error: 'Elige entre 1 y 60 días' }, { status: 400 });
      await setCashAlertDays(access, parsed.data.alertDays);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: 'Acción inválida' }, { status: 400 });
  } catch (error) {
    return errorResponse(error, 'No se pudo guardar');
  }
}
