// Arma la Agenda de una persona para un rango: sus reuniones/eventos + lo que se
// calcula (cumpleaños, aniversarios, feriados, viajes), respetando sus permisos.

import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { getAccess } from './access';
import { holidaysBetween } from './holidays-mx';
import { ABSENCE_KINDS, type AbsenceKind } from './team-absence';
import { EVENT_KINDS, todayMx, yearlyOccurrences, type AgendaEventDTO, type AgendaItem, type AgendaLayer, type EventKind, type Visibility } from './agenda';

/** Persona con sesion, lista para la Agenda (null si no hay sesion). */
export async function agendaUser(): Promise<AgendaUser | null> {
  const { getSessionUser } = await import('./get-tenant');
  const { can } = await import('./permissions');
  const u = await getSessionUser();
  if (!u) return null;
  const legacyAdmin = u.role === 'ADMIN' && u.permissions.length === 0;
  return { id: u.id, tenantId: u.tenantId, isAdmin: legacyAdmin || can(u.permissions, 'configuracion', 'edit') };
}

export interface AgendaUser {
  id: string;
  tenantId: string;
  /** Puede editar cualquier evento de la agencia (administrador) */
  isAdmin: boolean;
}

/** Inicio de un dia de Mexico (UTC-6) como Date. */
export const mxDayStart = (day: string) => new Date(`${day}T06:00:00.000Z`);
/** Dia de Mexico (YYYY-MM-DD) de una fecha. */
export const mxDay = (d: Date) => todayMx(d);

/** Que eventos puede ver esta persona. */
export function visibleEventsWhere(user: AgendaUser): Prisma.AgendaEventWhereInput {
  return {
    tenantId: user.tenantId,
    OR: [{ visibility: 'TEAM' }, { createdById: user.id }, { attendeeIds: { has: user.id } }],
  };
}

const EVENT_INCLUDE = { client: { select: { fullName: true } }, supplier: { select: { name: true } } } as const;
type EventRow = Prisma.AgendaEventGetPayload<{ include: typeof EVENT_INCLUDE }>;

export function toEventDTO(e: EventRow, user: AgendaUser): AgendaEventDTO {
  return {
    id: e.id,
    title: e.title,
    kind: (e.kind in EVENT_KINDS ? e.kind : 'OTHER') as EventKind,
    startsAt: e.startsAt.toISOString(),
    endsAt: e.endsAt.toISOString(),
    allDay: e.allDay,
    location: e.location,
    meetingUrl: e.meetingUrl,
    notes: e.notes,
    visibility: e.visibility as Visibility,
    attendeeIds: e.attendeeIds,
    clientId: e.clientId,
    clientName: e.client?.fullName ?? null,
    supplierId: e.supplierId,
    supplierName: e.supplier?.name ?? null,
    remindMinutes: e.remindMinutes,
    createdById: e.createdById,
    canEdit: user.isAdmin || e.createdById === user.id,
  };
}

export async function loadEvent(id: string, user: AgendaUser) {
  const e = await prisma.agendaEvent.findFirst({ where: { id, ...visibleEventsWhere(user) }, include: EVENT_INCLUDE });
  return e ? toEventDTO(e, user) : null;
}

/** Agenda entre dos dias (YYYY-MM-DD, inclusive). */
export async function buildAgenda(user: AgendaUser, from: string, to: string, layers: AgendaLayer[]): Promise<AgendaItem[]> {
  const want = new Set(layers);
  const start = mxDayStart(from);
  const end = new Date(mxDayStart(to).getTime() + 86_400_000);
  const items: AgendaItem[] = [];
  const tasks: Promise<void>[] = [];

  // Reuniones, eventos y asuetos propios
  if (want.has('events') || want.has('holidays')) {
    tasks.push(
      prisma.agendaEvent
        .findMany({
          where: { ...visibleEventsWhere(user), startsAt: { lt: end }, endsAt: { gte: start } },
          include: EVENT_INCLUDE,
          orderBy: { startsAt: 'asc' },
          take: 1000,
        })
        .then((rows) => {
          for (const e of rows) {
            const layer: AgendaLayer = e.kind === 'DAY_OFF' ? 'holidays' : 'events';
            if (!want.has(layer)) continue;
            const dto = toEventDTO(e, user);
            items.push({
              id: `ev:${e.id}`,
              layer,
              title: e.title,
              start: e.allDay ? mxDay(e.startsAt) : dto.startsAt,
              end: e.allDay ? mxDay(e.endsAt) : dto.endsAt,
              allDay: e.allDay,
              emoji: EVENT_KINDS[dto.kind].emoji,
              detail: dto.clientName ?? dto.supplierName ?? undefined,
              meetingUrl: e.meetingUrl,
              event: dto,
            });
          }
        })
    );
  }

  // Feriados oficiales y comunes
  if (want.has('holidays')) {
    for (const h of holidaysBetween(from, to)) {
      items.push({ id: `hol:${h.day}:${h.name}`, layer: 'holidays', title: h.name, start: h.day, allDay: true, emoji: h.official ? '🇲🇽' : '🗓️', detail: h.official ? 'Feriado oficial' : 'No oficial' });
    }
  }

  // Equipo: cumpleaños y aniversario laboral; y el aniversario de la agencia
  if (want.has('team')) {
    tasks.push(
      Promise.all([
        prisma.user.findMany({
          where: { tenantId: user.tenantId, deletedAt: null, isActive: true, OR: [{ birthDate: { not: null } }, { hireDate: { not: null } }] },
          select: { id: true, name: true, email: true, phone: true, birthDate: true, hireDate: true },
        }),
        prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { name: true, anniversaryDate: true } }),
      ]).then(([users, tenant]) => {
        for (const u of users) {
          const name = u.name || u.email;
          if (u.birthDate) {
            for (const o of yearlyOccurrences(u.birthDate, from, to)) {
              items.push({ id: `ub:${u.id}:${o.day}`, layer: 'team', title: `Cumple ${name}`, start: o.day, allDay: true, emoji: '🎂', detail: 'Equipo', phone: u.phone });
            }
          }
          if (u.hireDate) {
            for (const o of yearlyOccurrences(u.hireDate, from, to)) {
              if (o.years < 1) continue;
              items.push({ id: `uh:${u.id}:${o.day}`, layer: 'team', title: `${name}: ${o.years} ${o.years === 1 ? 'año' : 'años'} en la agencia`, start: o.day, allDay: true, emoji: '🏅', detail: 'Aniversario laboral', phone: u.phone });
            }
          }
        }
        if (tenant?.anniversaryDate) {
          for (const o of yearlyOccurrences(tenant.anniversaryDate, from, to)) {
            if (o.years < 1) continue;
            items.push({ id: `ta:${o.day}`, layer: 'team', title: `Aniversario de ${tenant.name}: ${o.years} ${o.years === 1 ? 'año' : 'años'}`, start: o.day, allDay: true, emoji: '🏢', detail: 'Tu agencia' });
          }
        }
      })
    );
    // Vacaciones y permisos aprobados (sin el motivo: solo "de vacaciones" / "fuera")
    tasks.push(
      prisma.absence
        .findMany({
          where: { tenantId: user.tenantId, status: 'APPROVED', startDay: { lte: to }, endDay: { gte: from } },
          select: { id: true, userId: true, kind: true, startDay: true, endDay: true, halfDay: true, user: { select: { name: true, email: true } } },
        })
        .then((rows) => {
          for (const a of rows) {
            const kind = (a.kind in ABSENCE_KINDS ? a.kind : 'OTHER') as AbsenceKind;
            const shown = a.userId === user.id || kind === 'VACATION' || kind === 'HOME_OFFICE' ? kind : 'OTHER';
            const name = a.user.name || a.user.email;
            items.push({
              id: `ab:${a.id}`,
              layer: 'team',
              title: `${name} ${ABSENCE_KINDS[shown].public}`,
              start: a.startDay,
              end: a.endDay,
              allDay: true,
              emoji: ABSENCE_KINDS[shown].emoji,
              detail: a.halfDay ? 'Medio día' : a.userId === user.id ? ABSENCE_KINDS[kind].label : 'Equipo',
              href: '/team/absences',
            });
          }
        })
        .catch(() => undefined) // tabla aun no creada (falta prisma db push)
    );
  }

  // Clientes: cumpleaños (solo los clientes que esta persona puede ver)
  if (want.has('clients')) {
    tasks.push(
      getAccess('clientes').then(async (access) => {
        if (!access || access.tenantId !== user.tenantId) return;
        const clients = await prisma.client.findMany({
          where: { ...access.clientScope, birthDate: { not: null } },
          select: { id: true, fullName: true, phone: true, birthDate: true },
          take: 20000,
        });
        for (const c of clients) {
          for (const o of yearlyOccurrences(c.birthDate!, from, to)) {
            items.push({ id: `cb:${c.id}:${o.day}`, layer: 'clients', title: `Cumple ${c.fullName}`, start: o.day, allDay: true, emoji: '🎈', detail: o.years > 0 ? `Cumple ${o.years}` : 'Cliente', href: `/clients/${c.id}`, phone: c.phone });
          }
        }
      })
    );
  }

  // Proveedores: cumpleaños del contacto y aniversario de la empresa
  if (want.has('suppliers')) {
    tasks.push(
      getAccess('proveedores').then(async (access) => {
        if (!access || access.tenantId !== user.tenantId) return;
        const suppliers = await prisma.supplier.findMany({
          where: { tenantId: user.tenantId, OR: [{ contactBirthDate: { not: null } }, { anniversaryDate: { not: null } }] },
          select: { id: true, name: true, phone: true, contactName: true, contactBirthDate: true, anniversaryDate: true },
        });
        for (const s of suppliers) {
          if (s.contactBirthDate) {
            for (const o of yearlyOccurrences(s.contactBirthDate, from, to)) {
              items.push({ id: `sb:${s.id}:${o.day}`, layer: 'suppliers', title: `Cumple ${s.contactName || 'contacto'} (${s.name})`, start: o.day, allDay: true, emoji: '🎂', detail: 'Proveedor', href: '/suppliers', phone: s.phone });
            }
          }
          if (s.anniversaryDate) {
            for (const o of yearlyOccurrences(s.anniversaryDate, from, to)) {
              if (o.years < 1) continue;
              items.push({ id: `sa:${s.id}:${o.day}`, layer: 'suppliers', title: `Aniversario de ${s.name}: ${o.years} ${o.years === 1 ? 'año' : 'años'}`, start: o.day, allDay: true, emoji: '🤝', detail: 'Proveedor', href: '/suppliers', phone: s.phone });
            }
          }
        }
      })
    );
  }

  // Viajes: salidas y regresos de ventas activas
  if (want.has('trips')) {
    tasks.push(
      getAccess('ventas').then(async (access) => {
        if (!access || access.tenantId !== user.tenantId) return;
        const sales = await prisma.booking.findMany({
          where: {
            ...access.bookingScope,
            type: 'SALE',
            status: { not: 'CANCELLED' },
            OR: [{ departureDate: { gte: start, lt: end } }, { returnDate: { gte: start, lt: end } }],
          },
          select: { id: true, departureDate: true, returnDate: true, client: { select: { fullName: true } }, destination: { select: { name: true } } },
          take: 2000,
        });
        for (const s of sales) {
          const where = s.destination?.name ? ` → ${s.destination.name}` : '';
          if (s.departureDate && s.departureDate >= start && s.departureDate < end) {
            items.push({ id: `td:${s.id}`, layer: 'trips', title: `Sale ${s.client.fullName}${where}`, start: mxDay(s.departureDate), allDay: true, emoji: '🛫', detail: 'Salida', href: `/sales/${s.id}` });
          }
          if (s.returnDate && s.returnDate >= start && s.returnDate < end) {
            items.push({ id: `tr:${s.id}`, layer: 'trips', title: `Regresa ${s.client.fullName}`, start: mxDay(s.returnDate), allDay: true, emoji: '🛬', detail: 'Regreso', href: `/sales/${s.id}` });
          }
        }
      })
    );
  }

  await Promise.all(tasks);
  return items.sort((a, b) => a.start.localeCompare(b.start) || Number(b.allDay) - Number(a.allDay) || a.title.localeCompare(b.title));
}
