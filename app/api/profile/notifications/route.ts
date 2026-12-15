import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/get-tenant';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { tenantHasPlanItem } from '@/lib/tenant-plan';
import { INBOX_PLAN_ITEM } from '@/lib/plans';
import { notifyPrefsSchema, readNotifyPrefs } from '@/lib/notify-prefs';
import { forgetNotifyPrefs } from '@/lib/push';

export const dynamic = 'force-dynamic';

/** Que avisos le llegan a este usuario en su celular/PC (cada quien decide los suyos). */
export async function GET() {
  const me = await getSessionUser();
  if (!me) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const [user, hasInbox] = await Promise.all([
    prisma.user.findUnique({ where: { id: me.id }, select: { notifyPrefs: true } }),
    tenantHasPlanItem(me.tenantId, INBOX_PLAN_ITEM),
  ]);
  return NextResponse.json({ prefs: readNotifyPrefs(user?.notifyPrefs), hasInbox });
}

export async function PUT(request: NextRequest) {
  const me = await getSessionUser();
  if (!me) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!rateLimit(`notify-prefs:${me.id}`, 60, 60_000).allowed) {
    return NextResponse.json({ error: 'Demasiados cambios seguidos. Espera un momento.' }, { status: 429 });
  }
  const parsed = notifyPrefsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Preferencias no válidas' }, { status: 400 });
  await prisma.user.update({ where: { id: me.id }, data: { notifyPrefs: parsed.data } });
  forgetNotifyPrefs(me.id);
  return NextResponse.json({ prefs: parsed.data });
}
