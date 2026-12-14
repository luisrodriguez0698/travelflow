import { prisma } from './prisma';
import { ALL_MODULES, can, isProtectedRole, resolvePermissionList } from './permissions';

// Notas internas del chat: solo las ve el equipo, nunca salen a Meta.
// Se guardan como mensajes con direction 'NOTE' (sin cambiar la base de datos).

export const NOTE_DIRECTION = 'NOTE';
export const MAX_NOTE = 2000;

type ConvForMentions = { tenantId: string; assignedUserId: string | null; sharedWith: string[]; connection: { ownerUserId: string | null; visibility: string } };

/** Permisos efectivos de un usuario (misma regla que la sesion). */
function permissionsOf(u: { role: string; roleRef: { permissions: unknown; name: string; isDefault: boolean } | null }): string[] {
  if (u.roleRef && isProtectedRole(u.roleRef)) return resolvePermissionList([...ALL_MODULES]);
  if (u.roleRef) return resolvePermissionList(u.roleRef.permissions);
  return u.role === 'ADMIN' ? resolvePermissionList([...ALL_MODULES]) : [];
}

const allowsAll = (u: { role: string; roleRef: unknown }, perms: string[]) => u.role === 'ADMIN' && !u.roleRef && perms.length === 0;

/**
 * Quienes pueden ver este chat (y por eso se les puede mencionar): con acceso a la
 * bandeja y, si el numero es personal, el dueño, quien lo atiende o quien supervisa.
 */
export async function mentionableUsers(conv: ConvForMentions): Promise<{ id: string; name: string }[]> {
  const users = await prisma.user.findMany({
    where: { tenantId: conv.tenantId, deletedAt: null, isActive: true },
    select: { id: true, name: true, email: true, role: true, roleRef: { select: { permissions: true, name: true, isDefault: true } } },
    orderBy: { name: 'asc' },
  });
  return users
    .filter((u) => {
      const perms = permissionsOf(u);
      const all = allowsAll(u, perms);
      if (!all && !can(perms, 'prospectos', 'view')) return false;
      const owner = conv.connection.ownerUserId;
      if (!owner) return true;
      // Solo quien puede ver el chat (misma regla que conversationScope)
      if (u.id === owner || u.id === conv.assignedUserId || conv.sharedWith.includes(u.id)) return true;
      if (conv.connection.visibility === 'TEAM') return true;
      return conv.connection.visibility === 'SUPERVISORS' && (all || can(perms, 'prospectos', 'assign'));
    })
    .map((u) => ({ id: u.id, name: u.name?.trim() || u.email.split('@')[0] }));
}
