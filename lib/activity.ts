import { prisma } from './prisma';
import { resolvePermissionList, can, ALL_MODULES, isProtectedRole, type PermissionAction } from './permissions';
import { publishToUser } from './realtime';
import type { NotifyTopic } from './notify-prefs';

// Avisos de actividad para el equipo ("nueva venta", "abono", "ingreso").
// Cada evento exige el acceso de su apartado: solo lo recibe quien puede verlo.

export type ActivityType = 'SALE_CREATED' | 'PAYMENT_RECEIVED' | 'BANK_INCOME' | 'GOAL_REACHED' | 'FIXED_EXPENSE' | 'EVENT_RSVP' | 'LEAD' | 'QUOTE' | 'UPDATE' | 'AGENDA' | 'TEAM' | 'INBOX';

/** Que preferencia de avisos aplica a cada tipo (Mi perfil → Qué me avisa). */
const EVENT_TOPIC: Record<ActivityType, NotifyTopic> = {
  SALE_CREATED: 'sales',
  PAYMENT_RECEIVED: 'sales',
  BANK_INCOME: 'bank',
  GOAL_REACHED: 'sales',
  FIXED_EXPENSE: 'expenses',
  EVENT_RSVP: 'events',
  LEAD: 'leads',
  QUOTE: 'quotes',
  UPDATE: 'updates',
  AGENDA: 'agenda',
  TEAM: 'team',
  INBOX: 'leads',
};

const EVENT_MODULE: Record<ActivityType, string> = {
  SALE_CREATED: 'ventas',
  PAYMENT_RECEIVED: 'ventas',
  BANK_INCOME: 'bancos',
  GOAL_REACHED: 'ventas',
  FIXED_EXPENSE: 'gastos',
  EVENT_RSVP: 'eventos',
  LEAD: 'prospectos',
  QUOTE: 'cotizaciones',
  UPDATE: 'dashboard', // novedades de NIIX (se envian con notifyUsers a todos)
  AGENDA: 'dashboard', // recordatorios de la Agenda (se envian con notifyUsers a los invitados)
  TEAM: 'usuarios', // vacaciones y permisos (se envian con notifyUsers a quien aprueba o a quien pidio)
  INBOX: 'prospectos', // bandeja: un mensaje programado que no se pudo enviar (va con notifyUsers a quien lo programo)
};

/**
 * Roles que reciben avisos por ahora. Para abrirlo a todos los roles (siempre
 * filtrado por acceso), basta con dejar esta lista en null.
 */
const NOTIFY_ROLE_NAMES: string[] | null = ['Admin', 'Contador'];

interface ActivityInput {
  tenantId: string;
  actor: { id: string; name: string };
  type: ActivityType;
  title: string;
  body: string;
  url?: string;
}

export const formatMoney = (n: number) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 }).format(n);

export type RecipientUser = {
  id: string;
  role: string;
  roleRef: { name: string; permissions: unknown; ownDataOnly: boolean; isDefault: boolean } | null;
};

/** Permisos efectivos de un usuario (igual que en la sesion: lib/auth-options.ts) */
export function permissionsOf(u: RecipientUser): string[] {
  // El Admin protegido tiene todo, incluidos modulos nuevos que su lista guardada no trae
  return u.roleRef && isProtectedRole(u.roleRef)
    ? resolvePermissionList([...ALL_MODULES])
    : u.roleRef
      ? resolvePermissionList(u.roleRef.permissions)
      : u.role === 'ADMIN'
        ? resolvePermissionList([...ALL_MODULES])
        : [];
}

const RECIPIENT_SELECT = { id: true, role: true, roleRef: { select: { name: true, permissions: true, ownDataOnly: true, isDefault: true } } } as const;

/** Usuarios activos de la agencia con esa accion en el apartado (p. ej. prospectos:assign). */
export async function usersWithPermission(tenantId: string, module: string, action: PermissionAction = 'view'): Promise<string[]> {
  const users = await prisma.user.findMany({ where: { tenantId, deletedAt: null, isActive: true }, select: RECIPIENT_SELECT });
  return users.filter((u) => can(permissionsOf(u), module, action)).map((u) => u.id);
}

/**
 * Aviso dirigido a usuarios concretos (p. ej. "te asignaron un prospecto").
 * Nunca lanza error.
 */
export async function notifyUsers(input: Omit<ActivityInput, 'actor'> & { actorName: string; userIds: string[] }): Promise<void> {
  try {
    const userIds = [...new Set(input.userIds)];
    if (userIds.length === 0) return;
    const created = await prisma.activityNotification.createManyAndReturn({
      select: { id: true, userId: true, type: true, title: true, body: true, url: true, read: true, actorName: true, createdAt: true },
      data: userIds.map((userId) => ({
        tenantId: input.tenantId,
        userId,
        actorName: input.actorName,
        type: input.type,
        title: input.title,
        body: input.body,
        url: input.url ?? null,
      })),
    });
    for (const { userId, ...item } of created) publishToUser(userId, 'activity', item);
    import('./push')
      .then(({ sendPushToUser }) =>
        Promise.all(userIds.map((id) => sendPushToUser(id, { title: input.title, body: input.body, url: input.url }, EVENT_TOPIC[input.type]).catch(() => {})))
      )
      .catch((error) => console.error('Activity push error:', error));
  } catch (error) {
    console.error('Activity notification error:', error);
  }
}

/**
 * Registra el aviso para cada destinatario y manda push. Nunca lanza error:
 * un fallo aqui no debe tumbar la venta o el pago que lo origino.
 */
export async function notifyActivity(input: ActivityInput): Promise<void> {
  try {
    const module = EVENT_MODULE[input.type];
    const users = await prisma.user.findMany({
      where: { tenantId: input.tenantId, deletedAt: null, isActive: true, id: { not: input.actor.id } },
      select: RECIPIENT_SELECT,
    });

    // Recordatorios de gastos fijos y respuestas a invitaciones: son de la agencia,
    // llegan a todo el que tenga el apartado
    const agencyReminder = input.type === 'FIXED_EXPENSE' || input.type === 'EVENT_RSVP';
    const recipients = users.filter((u) => {
      const roleName = u.roleRef?.name ?? u.role;
      if (!agencyReminder && NOTIFY_ROLE_NAMES && !NOTIFY_ROLE_NAMES.some((r) => r.toLowerCase() === roleName.toLowerCase())) {
        return false;
      }
      // "Solo lo suyo": no debe enterarse de lo que hacen los demas
      if (!agencyReminder && u.roleRef?.ownDataOnly) return false;
      return can(permissionsOf(u), module);
    });
    if (recipients.length === 0) return;

    const created = await prisma.activityNotification.createManyAndReturn({
      select: { id: true, userId: true, type: true, title: true, body: true, url: true, read: true, actorName: true, createdAt: true },
      data: recipients.map((u) => ({
        tenantId: input.tenantId,
        userId: u.id,
        actorName: input.actor.name,
        type: input.type,
        title: input.title,
        body: input.body,
        url: input.url ?? null,
      })),
    });

    // Tiempo real: a cada destinatario conectado por SSE le llega al instante
    for (const { userId, ...item } of created) publishToUser(userId, 'activity', item);

    // Push al celular/PC aunque la app este cerrada. Import dinamico: web-push
    // falla al cargar si faltan las llaves VAPID y no debe afectar lo demas.
    import('./push')
      .then(({ sendPushToUser }) =>
        Promise.all(
          recipients.map((u) =>
            sendPushToUser(u.id, { title: input.title, body: input.body, url: input.url }, EVENT_TOPIC[input.type]).catch(() => {})
          )
        )
      )
      .catch((error) => console.error('Activity push error:', error));
  } catch (error) {
    console.error('Activity notification error:', error);
  }
}
