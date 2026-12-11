import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { getSessionUser } from '@/lib/get-tenant';
import { logAudit } from '@/lib/audit';
import { endCobrowse } from '@/lib/cobrowse';

export const dynamic = 'force-dynamic';

const HOURS = [24, 72, 168] as const;

/** Si soporte de NIIX puede ver la cuenta (solo lectura) y hasta cuando. */
export async function GET() {
  try {
    const access = await requireAccess('configuracion');
    const [tenant, visits] = await Promise.all([
      prisma.tenant.findUnique({ where: { id: access.tenantId }, select: { supportAccessUntil: true } }),
      prisma.auditLog.findMany({
        where: { tenantId: access.tenantId, action: 'VIEW', entity: 'support_access' },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: { userName: true, createdAt: true },
      }),
    ]);
    const until = tenant?.supportAccessUntil && tenant.supportAccessUntil > new Date() ? tenant.supportAccessUntil : null;
    return NextResponse.json({ until, visits });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error loading support access:', error);
    return NextResponse.json({ error: 'No se pudo cargar' }, { status: 500 });
  }
}

/** Da permiso por 24 h, 3 dias o 7 dias. */
export async function PUT(request: NextRequest) {
  try {
    const access = await requireAccess('configuracion', 'edit');
    const body = await request.json().catch(() => null);
    const hours = Number(body?.hours);
    if (!HOURS.includes(hours as (typeof HOURS)[number])) return NextResponse.json({ error: 'Elige por cuánto tiempo' }, { status: 400 });
    const until = new Date(Date.now() + hours * 60 * 60 * 1000);
    await prisma.tenant.update({ where: { id: access.tenantId }, data: { supportAccessUntil: until } });
    const user = await getSessionUser();
    if (user) {
      await logAudit({
        tenantId: access.tenantId,
        userId: user.id,
        userName: user.name,
        action: 'UPDATE',
        entity: 'support_access',
        entityId: access.tenantId,
        changes: { permitido: `Soporte de NIIX puede ver la cuenta (solo lectura) hasta ${until.toISOString()}` },
      });
    }
    return NextResponse.json({ until });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error granting support access:', error);
    return NextResponse.json({ error: 'No se pudo guardar' }, { status: 500 });
  }
}

/** Quita el permiso de inmediato (si soporte esta dentro, sale en su siguiente clic). */
export async function DELETE() {
  try {
    const access = await requireAccess('configuracion', 'edit');
    await prisma.tenant.update({ where: { id: access.tenantId }, data: { supportAccessUntil: null } });
    endCobrowse(access.tenantId);
    const user = await getSessionUser();
    if (user) {
      await logAudit({
        tenantId: access.tenantId,
        userId: user.id,
        userName: user.name,
        action: 'UPDATE',
        entity: 'support_access',
        entityId: access.tenantId,
        changes: { permitido: 'Quitó el permiso de soporte' },
      });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error revoking support access:', error);
    return NextResponse.json({ error: 'No se pudo guardar' }, { status: 500 });
  }
}
