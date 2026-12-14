import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth-options';
import { getSessionUser } from '@/lib/get-tenant';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { describeDevice, revokeOtherSessions, revokeUserSession, SESSION_IDLE_MS } from '@/lib/user-sessions';

export const dynamic = 'force-dynamic';

const SID_RE = /^[a-z0-9]{10,40}$/;

async function currentSid(): Promise<string | null> {
  const session = await getServerSession(authOptions);
  const sid = (session?.user as { sid?: string | null } | undefined)?.sid;
  return typeof sid === 'string' ? sid : null;
}

/** Mis sesiones abiertas (equipo, navegador, ubicacion aproximada, ultima actividad). */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const [sid, rows] = await Promise.all([
    currentSid(),
    prisma.userSession.findMany({
      where: { userId: user.id, revokedAt: null, lastSeenAt: { gt: new Date(Date.now() - SESSION_IDLE_MS) } },
      orderBy: { lastSeenAt: 'desc' },
      take: 20,
      select: { id: true, userAgent: true, ip: true, location: true, createdAt: true, lastSeenAt: true },
    }),
  ]);
  const sessions = rows
    .map((r) => ({
      id: r.id,
      ...describeDevice(r.userAgent),
      ip: r.ip,
      location: r.location,
      createdAt: r.createdAt,
      lastSeenAt: r.lastSeenAt,
      current: r.id === sid,
    }))
    // La actual siempre primero
    .sort((a, b) => Number(b.current) - Number(a.current));
  return NextResponse.json({ sessions, tracked: Boolean(sid) });
}

/** Cerrar una sesion concreta (de otro equipo). */
export async function DELETE(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!rateLimit(`sessions:${user.id}`, 20, 15 * 60 * 1000).allowed) {
    return NextResponse.json({ error: 'Espera unos minutos.' }, { status: 429 });
  }
  const id = request.nextUrl.searchParams.get('id') ?? '';
  if (!SID_RE.test(id)) return NextResponse.json({ error: 'Sesión no válida' }, { status: 400 });
  const ok = await revokeUserSession(user.id, id);
  if (!ok) return NextResponse.json({ error: 'Esa sesión ya estaba cerrada' }, { status: 404 });
  return NextResponse.json({ ok: true });
}

/**
 * Cerrar sesiones en otros equipos.
 *  - { others: true }: todas menos esta (te quedas dentro).
 *  - sin cuerpo: todas, incluida esta (cambia el numero de sesion: comportamiento de siempre).
 */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!rateLimit(`sessions:${user.id}`, 20, 15 * 60 * 1000).allowed) {
    return NextResponse.json({ error: 'Espera unos minutos.' }, { status: 429 });
  }
  const body = (await request.json().catch(() => null)) as { others?: unknown } | null;
  if (body?.others === true) {
    const sid = await currentSid();
    const closed = await revokeOtherSessions(user.id, sid);
    return NextResponse.json({ ok: true, closed });
  }
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { sessionVersion: { increment: 1 } } }),
    prisma.userSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
  ]);
  return NextResponse.json({ ok: true });
}
