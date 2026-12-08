import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getSessionUser } from '@/lib/get-tenant';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { rateLimit } from '@/lib/rate-limit';
import { notifyUsers, usersWithPermission } from '@/lib/activity';

// Uso de la ayuda: el navegador registra que ayudas se abren y si sirvieron;
// quien administra el equipo ve el resumen y las dudas en Equipo › Ayuda.

const HELP_KINDS = ['hint_open', 'intro_shown', 'intro_dismissed', 'intro_tour', 'tour_done', 'tour_skip', 'feedback'] as const;

const eventSchema = z.object({
  kind: z.enum(HELP_KINDS),
  key: z.string().trim().min(1).max(120),
  path: z.string().trim().max(200).optional(),
  helpful: z.boolean().optional(),
  comment: z.string().trim().max(1000).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: 'Tu sesión terminó. Vuelve a iniciar sesión.' }, { status: 401 });

    const parsed = eventSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
    const e = parsed.data;

    // Freno contra abusos: 60 eventos y 5 dudas por minuto por persona
    const limit = e.kind === 'feedback' ? rateLimit(`help-fb:${user.id}`, 5, 60_000) : rateLimit(`help:${user.id}`, 60, 60_000);
    if (!limit.allowed) return NextResponse.json({ error: 'Espera un momento antes de enviar otra.' }, { status: 429 });

    const comment = e.kind === 'feedback' && e.comment ? e.comment : null;
    await prisma.helpEvent.create({
      data: {
        tenantId: user.tenantId,
        userId: user.id,
        kind: e.kind,
        key: e.key,
        path: e.path ?? null,
        helpful: e.kind === 'feedback' ? (e.helpful ?? null) : null,
        comment,
      },
    });

    // Una duda escrita le llega a quien administra el equipo
    if (comment) {
      const admins = (await usersWithPermission(user.tenantId, 'usuarios')).filter((id) => id !== user.id);
      await notifyUsers({
        tenantId: user.tenantId,
        actorName: user.name,
        userIds: admins,
        type: 'UPDATE',
        title: `💬 Duda de ${user.name}`,
        body: `${e.key}: ${comment.length > 140 ? `${comment.slice(0, 140)}…` : comment}`,
        url: '/audit/help',
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Help event error:', error);
    return NextResponse.json({ error: 'No se pudo guardar' }, { status: 500 });
  }
}

type Row = { key: string; count: number };
const top = (rows: { key: string; _count: { _all: number } }[], n = 15): Row[] =>
  rows
    .map((r) => ({ key: r.key, count: r._count._all }))
    .sort((a, b) => b.count - a.count)
    .slice(0, n);

export async function GET(request: NextRequest) {
  try {
    const access = await requireAccess('usuarios');
    const days = Math.min(365, Math.max(1, Number(new URL(request.url).searchParams.get('days')) || 30));
    const since = new Date(Date.now() - days * 86_400_000);
    const base = { tenantId: access.tenantId, createdAt: { gte: since } };

    const [byKind, comments, people] = await Promise.all([
      prisma.helpEvent.groupBy({ by: ['kind', 'key'], where: base, _count: { _all: true } }),
      prisma.helpEvent.findMany({
        where: { ...base, kind: 'feedback', comment: { not: null } },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: { id: true, key: true, path: true, comment: true, helpful: true, userId: true, createdAt: true },
      }),
      prisma.helpEvent.findMany({ where: base, distinct: ['userId'], select: { userId: true } }),
    ]);
    const votes = await prisma.helpEvent.groupBy({
      by: ['key', 'helpful'],
      where: { ...base, kind: 'feedback', helpful: { not: null } },
      _count: { _all: true },
    });

    const of = (kind: string) => byKind.filter((r) => r.kind === kind);
    const countFor = (kind: string, key: string) => byKind.find((r) => r.kind === kind && r.key === key)?._count._all ?? 0;

    const pageKeys = [...new Set([...of('intro_shown'), ...of('intro_dismissed'), ...of('intro_tour')].map((r) => r.key))];
    const tourKeys = [...new Set([...of('tour_done'), ...of('tour_skip')].map((r) => r.key))];
    const voteKeys = [...new Set(votes.map((v) => v.key))];
    const vote = (key: string, helpful: boolean) => votes.find((v) => v.key === key && v.helpful === helpful)?._count._all ?? 0;

    const names = new Map(
      (
        await prisma.user.findMany({
          where: { tenantId: access.tenantId, id: { in: [...new Set(comments.map((c) => c.userId))] } },
          select: { id: true, name: true, email: true },
        })
      ).map((u) => [u.id, u.name || u.email])
    );

    return NextResponse.json({
      days,
      people: people.length,
      hints: top(of('hint_open')),
      pages: pageKeys
        .map((key) => ({ key, shown: countFor('intro_shown', key), dismissed: countFor('intro_dismissed', key), tour: countFor('intro_tour', key) }))
        .sort((a, b) => b.shown - a.shown),
      tours: tourKeys
        .map((key) => ({ key, done: countFor('tour_done', key), skipped: countFor('tour_skip', key) }))
        .sort((a, b) => b.done + b.skipped - (a.done + a.skipped)),
      votes: voteKeys.map((key) => ({ key, up: vote(key, true), down: vote(key, false) })).sort((a, b) => b.down - a.down || b.up - a.up),
      comments: comments.map((c) => ({ ...c, userName: names.get(c.userId) ?? 'Alguien del equipo' })),
    });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Help report error:', error);
    return NextResponse.json({ error: 'No se pudo cargar el reporte' }, { status: 500 });
  }
}
