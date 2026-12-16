import { NextRequest, NextResponse } from 'next/server';
import { agendaUser, buildAgenda } from '@/lib/agenda-server';
import { prisma } from '@/lib/prisma';
import { DEFAULT_LAYERS, LAYER_KEYS, type AgendaLayer } from '@/lib/agenda';

export const dynamic = 'force-dynamic';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 100;

// Agenda de un rango: ?from=YYYY-MM-DD&to=YYYY-MM-DD&layers=events,team,...
export async function GET(request: NextRequest) {
  try {
    const user = await agendaUser();
    if (!user) return NextResponse.json({ error: 'Tu sesión terminó.' }, { status: 401 });
    const sp = request.nextUrl.searchParams;
    const from = sp.get('from') ?? '';
    const to = sp.get('to') ?? '';
    if (!DAY_RE.test(from) || !DAY_RE.test(to) || to < from) return NextResponse.json({ error: 'Rango inválido' }, { status: 400 });
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
    if (!Number.isFinite(days) || days > MAX_DAYS) return NextResponse.json({ error: 'Rango demasiado grande' }, { status: 400 });
    const raw = sp.get('layers');
    const layers = raw === null ? DEFAULT_LAYERS : (raw.split(',').filter((l) => (LAYER_KEYS as string[]).includes(l)) as AgendaLayer[]);
    const [items, tenant] = await Promise.all([buildAgenda(user, from, to, layers), prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { name: true } })]);
    return NextResponse.json({ items, isAdmin: user.isAdmin, me: user.id, agency: tenant?.name ?? '' });
  } catch (error) {
    console.error('Agenda error:', error);
    return NextResponse.json({ error: 'No se pudo cargar la agenda' }, { status: 500 });
  }
}
