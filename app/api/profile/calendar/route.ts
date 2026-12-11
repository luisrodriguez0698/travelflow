import { NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { prisma } from '@/lib/prisma';
import { getSessionUser } from '@/lib/get-tenant';
import { appBaseUrl } from '@/lib/emails/billing-email';

export const dynamic = 'force-dynamic';

const feedUrl = (token: string) => `${appBaseUrl()}/api/ical/${token}.ics`;

/** Link del calendario personal (null si no lo ha activado). */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const u = await prisma.user.findUnique({ where: { id: user.id }, select: { calendarToken: true } });
  return NextResponse.json({ url: u?.calendarToken ? feedUrl(u.calendarToken) : null });
}

/** Crea (o cambia) el link; el anterior deja de funcionar. */
export async function POST() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const token = randomBytes(32).toString('base64url');
  await prisma.user.update({ where: { id: user.id }, data: { calendarToken: token } });
  return NextResponse.json({ url: feedUrl(token) });
}

/** Desactiva el link. */
export async function DELETE() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  await prisma.user.update({ where: { id: user.id }, data: { calendarToken: null } });
  return NextResponse.json({ ok: true });
}
