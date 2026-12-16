// Equipo (servidor): quien aprueba, saldos de vacaciones, ausencias visibles y
// quien esta fuera hoy (la Bandeja no le asigna chats).

import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { getSessionUser } from './get-tenant';
import { can } from './permissions';
import { notifyUsers, permissionsOf } from './activity';
import { publishToTenant } from './realtime';
import { tenantHasPlanItem } from './tenant-plan';
import { ABSENCE_PLAN_ITEM } from './plans';
import { todayMx } from './agenda';
import {
  ABSENCE_KINDS,
  isUnavailable,
  parseWorkDays,
  rangeLabel,
  daysLabel,
  vacationBalance,
  type AbsenceDTO,
  type AbsenceKind,
  type AbsenceStatus,
  type TeamMemberDTO,
} from './team-absence';

export interface TeamUser {
  id: string;
  tenantId: string;
  name: string;
  /** Aprueba solicitudes y ve los motivos (quien puede editar Usuarios) */
  isApprover: boolean;
}

/** Persona con sesion (null = sin sesion). */
export async function teamUser(): Promise<TeamUser | null> {
  const u = await getSessionUser();
  if (!u) return null;
  const legacyAdmin = u.role === 'ADMIN' && u.permissions.length === 0;
  return { id: u.id, tenantId: u.tenantId, name: u.name ?? 'Alguien', isApprover: legacyAdmin || can(u.permissions, 'usuarios', 'edit') };
}

/** ¿El plan de la agencia incluye vacaciones y permisos? */
export const absencesEnabled = (tenantId: string) => tenantHasPlanItem(tenantId, ABSENCE_PLAN_ITEM);

/** Usuarios activos que aprueban solicitudes. */
export async function approverIds(tenantId: string): Promise<string[]> {
  const users = await prisma.user.findMany({
    where: { tenantId, deletedAt: null, isActive: true },
    select: { id: true, role: true, roleRef: { select: { name: true, permissions: true, ownDataOnly: true, isDefault: true } } },
  });
  return users.filter((u) => can(permissionsOf(u), 'usuarios', 'edit')).map((u) => u.id);
}

export async function tenantWorkDays(tenantId: string): Promise<number[]> {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { workDays: true } });
  return parseWorkDays(t?.workDays);
}

const ABSENCE_INCLUDE = { user: { select: { name: true, email: true, avatar: true } } } as const;
type AbsenceRow = Prisma.AbsenceGetPayload<{ include: typeof ABSENCE_INCLUDE }>;

export async function namesOf(tenantId: string, ids: (string | null)[]): Promise<Record<string, string>> {
  const list = Array.from(new Set(ids.filter((i): i is string => !!i)));
  if (!list.length) return {};
  const users = await prisma.user.findMany({ where: { tenantId, id: { in: list } }, select: { id: true, name: true, email: true } });
  return Object.fromEntries(users.map((u) => [u.id, u.name || u.email]));
}

export function toAbsenceDTO(a: AbsenceRow, me: TeamUser, names: Record<string, string>): AbsenceDTO {
  const mine = a.userId === me.id;
  const seesPrivate = mine || me.isApprover;
  // Para el resto del equipo, permisos e incapacidades se ven como "Ausente"
  const kind = (a.kind in ABSENCE_KINDS ? a.kind : 'OTHER') as AbsenceKind;
  return {
    id: a.id,
    userId: a.userId,
    userName: a.user.name || a.user.email,
    userAvatar: a.user.avatar,
    kind: seesPrivate || kind === 'VACATION' || kind === 'HOME_OFFICE' ? kind : 'OTHER',
    startDay: a.startDay,
    endDay: a.endDay,
    halfDay: a.halfDay,
    days: a.days,
    status: a.status as AbsenceStatus,
    reason: seesPrivate ? a.reason : null,
    decisionNote: seesPrivate ? a.decisionNote : null,
    decidedByName: a.decidedById ? names[a.decidedById] ?? null : null,
    decidedAt: a.decidedAt?.toISOString() ?? null,
    createdAt: a.createdAt.toISOString(),
    canDecide: me.isApprover && a.status === 'PENDING' && !mine,
    // Quien la pidio la cancela mientras no empiece; quien aprueba, cuando sea
    canCancel: (a.status === 'PENDING' || a.status === 'APPROVED') && (me.isApprover || (mine && a.startDay > todayMx())),
  };
}

export async function loadAbsences(me: TeamUser, where: Prisma.AbsenceWhereInput): Promise<AbsenceDTO[]> {
  const rows = await prisma.absence.findMany({ where: { tenantId: me.tenantId, ...where }, include: ABSENCE_INCLUDE, orderBy: { startDay: 'desc' }, take: 300 });
  const names = await namesOf(me.tenantId, rows.map((r) => r.decidedById));
  return rows.map((r) => toAbsenceDTO(r, me, names));
}

export async function loadAbsence(me: TeamUser, id: string) {
  return prisma.absence.findFirst({ where: { id, tenantId: me.tenantId }, include: ABSENCE_INCLUDE });
}

const dayOf = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Equipo con su saldo de vacaciones y si esta fuera hoy. */
export async function loadMembers(tenantId: string, onlyUserId?: string): Promise<TeamMemberDTO[]> {
  const today = todayMx();
  const users = await prisma.user.findMany({
    where: { tenantId, deletedAt: null, isActive: true, ...(onlyUserId ? { id: onlyUserId } : {}) },
    select: { id: true, name: true, email: true, avatar: true, jobTitle: true, hireDate: true, birthDate: true, vacationAdjust: true },
    orderBy: { name: 'asc' },
  });
  // Solo lo necesario: lo de los ultimos 2 años (cubre el periodo actual completo)
  const since = `${Number(today.slice(0, 4)) - 2}${today.slice(4)}`;
  const absences = await prisma.absence.findMany({
    where: { tenantId, userId: { in: users.map((u) => u.id) }, status: { in: ['PENDING', 'APPROVED'] }, endDay: { gte: since } },
    select: { userId: true, kind: true, status: true, startDay: true, endDay: true, days: true },
  });
  return users.map((u) => {
    const mine = absences.filter((a) => a.userId === u.id);
    const out = mine.find((a) => a.status === 'APPROVED' && a.startDay <= today && a.endDay >= today);
    return {
      id: u.id,
      name: u.name || u.email,
      avatar: u.avatar,
      jobTitle: u.jobTitle,
      hireDate: dayOf(u.hireDate),
      birthDate: dayOf(u.birthDate),
      vacationAdjust: u.vacationAdjust,
      balance: vacationBalance(dayOf(u.hireDate), u.vacationAdjust, mine, today),
      outToday: out ? { kind: (out.kind in ABSENCE_KINDS ? out.kind : 'OTHER') as AbsenceKind, until: out.endDay } : null,
    };
  });
}

/** Quienes estan fuera ese dia (aprobado, sin contar home office). */
export async function absentUserIds(tenantId: string, day = todayMx()): Promise<Set<string>> {
  try {
    const rows = await prisma.absence.findMany({
      where: { tenantId, status: 'APPROVED', startDay: { lte: day }, endDay: { gte: day } },
      select: { userId: true, kind: true },
    });
    return new Set(rows.filter((r) => isUnavailable(r.kind)).map((r) => r.userId));
  } catch {
    // Tabla aun no creada (falta prisma db push): no se excluye a nadie
    return new Set();
  }
}

/** Avisa a todo el equipo en pantalla que cambiaron las ausencias. */
export const broadcastAbsences = (tenantId: string) => publishToTenant(tenantId, 'data-changed', { entity: 'absences' });

/** Texto corto: "Vacaciones · 3 al 7 de feb (5 días)". */
export const absenceSummary = (a: { kind: string; startDay: string; endDay: string; days: number }) =>
  `${ABSENCE_KINDS[(a.kind in ABSENCE_KINDS ? a.kind : 'OTHER') as AbsenceKind].label} · ${rangeLabel(a.startDay, a.endDay)} (${daysLabel(a.days)})`;

export async function notifyNewRequest(me: TeamUser, a: { id: string; userId: string; kind: string; startDay: string; endDay: string; days: number }) {
  const ids = (await approverIds(me.tenantId)).filter((id) => id !== a.userId);
  await notifyUsers({
    tenantId: me.tenantId,
    actorName: me.name,
    userIds: ids,
    type: 'TEAM',
    title: `${me.name} pide ${ABSENCE_KINDS[(a.kind in ABSENCE_KINDS ? a.kind : 'OTHER') as AbsenceKind].label.toLowerCase()}`,
    body: absenceSummary(a),
    url: `/team/absences?ver=${a.id}`,
  });
}

export async function notifyDecision(me: TeamUser, a: { id: string; userId: string; kind: string; startDay: string; endDay: string; days: number }, status: 'APPROVED' | 'REJECTED' | 'CANCELLED', note: string | null) {
  if (a.userId === me.id) return;
  const verb = status === 'APPROVED' ? 'aprobó ✅' : status === 'REJECTED' ? 'no aprobó' : 'canceló';
  await notifyUsers({
    tenantId: me.tenantId,
    actorName: me.name,
    userIds: [a.userId],
    type: 'TEAM',
    title: `${me.name} ${verb} tu solicitud`,
    body: `${absenceSummary(a)}${note ? ` · "${note}"` : ''}`,
    url: `/team/absences?ver=${a.id}`,
  });
}
