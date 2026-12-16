import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { todayMx } from '@/lib/agenda';
import { absenceRequestSchema, countWorkDays, daysLabel, overlaps } from '@/lib/team-absence';
import {
  absencesEnabled,
  approverIds,
  broadcastAbsences,
  loadAbsences,
  notifyNewRequest,
  teamUser,
  tenantWorkDays,
} from '@/lib/team-server';

export const dynamic = 'force-dynamic';

const LOCKED = 'Vacaciones y permisos no viene en tu plan.';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_DAYS = 90;

// Solicitudes: ?view=mine | pending (por aprobar) | all (quien aprueba) | range&from&to (quien esta fuera)
export async function GET(request: NextRequest) {
  try {
    const me = await teamUser();
    if (!me) return NextResponse.json({ error: 'Tu sesión terminó.' }, { status: 401 });
    if (!(await absencesEnabled(me.tenantId))) return NextResponse.json({ error: LOCKED }, { status: 403 });
    const sp = request.nextUrl.searchParams;
    const view = sp.get('view') ?? 'mine';

    if (view === 'pending') {
      if (!me.isApprover) return NextResponse.json({ absences: [] });
      return NextResponse.json({ absences: await loadAbsences(me, { status: 'PENDING' }) });
    }
    if (view === 'all') {
      if (!me.isApprover) return NextResponse.json({ error: 'Solo quien aprueba ve todas las solicitudes.' }, { status: 403 });
      return NextResponse.json({ absences: await loadAbsences(me, {}) });
    }
    if (view === 'range') {
      // Quien esta fuera en un rango: todo el equipo lo ve (sin motivos)
      const from = sp.get('from') ?? '';
      const to = sp.get('to') ?? '';
      if (!DAY_RE.test(from) || !DAY_RE.test(to) || to < from) return NextResponse.json({ error: 'Rango inválido' }, { status: 400 });
      return NextResponse.json({ absences: await loadAbsences(me, { status: 'APPROVED', startDay: { lte: to }, endDay: { gte: from } }) });
    }
    return NextResponse.json({ absences: await loadAbsences(me, { userId: me.id }) });
  } catch (error) {
    console.error('Absences list error:', error);
    return NextResponse.json({ error: 'No se pudieron cargar las solicitudes' }, { status: 500 });
  }
}

// Pedir vacaciones o permiso (quien aprueba puede registrarla a nombre de alguien)
export async function POST(request: NextRequest) {
  try {
    const me = await teamUser();
    if (!me) return NextResponse.json({ error: 'Tu sesión terminó.' }, { status: 401 });
    if (!(await absencesEnabled(me.tenantId))) return NextResponse.json({ error: LOCKED }, { status: 403 });
    if (!rateLimit(`absence-create:${me.id}`, 30, 60 * 60 * 1000).allowed) return NextResponse.json({ error: 'Demasiadas solicitudes seguidas. Intenta en un rato.' }, { status: 429 });
    const parsed = absenceRequestSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }, { status: 400 });
    const input = parsed.data;

    // A nombre de otra persona: solo quien aprueba, y que sea de la agencia
    const forOther = !!input.userId && input.userId !== me.id;
    if (forOther && !me.isApprover) return NextResponse.json({ error: 'Solo quien aprueba puede registrar ausencias de otras personas.' }, { status: 403 });
    const userId = forOther ? input.userId! : me.id;
    const target = await prisma.user.findFirst({ where: { id: userId, tenantId: me.tenantId, deletedAt: null, isActive: true }, select: { id: true } });
    if (!target) return NextResponse.json({ error: 'Persona no encontrada' }, { status: 404 });

    const span = (Date.parse(input.endDay) - Date.parse(input.startDay)) / 86_400_000;
    if (span > MAX_RANGE_DAYS) return NextResponse.json({ error: `Máximo ${MAX_RANGE_DAYS} días por solicitud.` }, { status: 400 });
    // Hacia atras: solo para registrar algo reciente (p. ej. una incapacidad)
    const today = todayMx();
    const oldest = new Date(Date.parse(today) - 60 * 86_400_000).toISOString().slice(0, 10);
    if (!me.isApprover && input.startDay < oldest) return NextResponse.json({ error: 'Esa fecha ya pasó hace mucho. Pídele a tu administrador que la registre.' }, { status: 400 });

    const workDays = await tenantWorkDays(me.tenantId);
    const full = countWorkDays(input.startDay, input.endDay, workDays);
    const days = input.halfDay ? (full > 0 ? 0.5 : 0) : full;
    if (days === 0) return NextResponse.json({ error: 'Esas fechas son días de descanso o feriado: no hace falta pedirlas.' }, { status: 400 });

    const existing = await prisma.absence.findMany({
      where: { tenantId: me.tenantId, userId, status: { in: ['PENDING', 'APPROVED'] }, startDay: { lte: input.endDay }, endDay: { gte: input.startDay } },
      select: { startDay: true, endDay: true },
    });
    if (existing.some((e) => overlaps(e, input))) {
      return NextResponse.json({ error: forOther ? 'Esa persona ya tiene una solicitud en esas fechas.' : 'Ya tienes una solicitud en esas fechas.' }, { status: 409 });
    }

    // Quien aprueba y la registra para otro: queda aprobada. Si pide para si y no hay
    // nadie mas que apruebe, tambien (no se puede quedar esperando a nadie).
    const otherApprovers = me.isApprover && !forOther ? (await approverIds(me.tenantId)).filter((id) => id !== me.id) : [];
    const autoApprove = me.isApprover && (forOther || otherApprovers.length === 0);

    const created = await prisma.absence.create({
      data: {
        tenantId: me.tenantId,
        userId,
        kind: input.kind,
        startDay: input.startDay,
        endDay: input.endDay,
        halfDay: input.halfDay,
        days,
        reason: input.reason || null,
        status: autoApprove ? 'APPROVED' : 'PENDING',
        decidedById: autoApprove ? me.id : null,
        decidedAt: autoApprove ? new Date() : null,
        createdById: me.id,
      },
    });
    if (!autoApprove) void notifyNewRequest(me, created);
    broadcastAbsences(me.tenantId);
    return NextResponse.json(
      { id: created.id, status: created.status, message: autoApprove ? `Registrada y aprobada (${daysLabel(days)})` : `Solicitud enviada (${daysLabel(days)})` },
      { status: 201 }
    );
  } catch (error) {
    console.error('Absence create error:', error);
    return NextResponse.json({ error: 'No se pudo guardar la solicitud' }, { status: 500 });
  }
}
