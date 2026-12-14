import { prisma } from './prisma';
import { userLimit } from './plans';

/** Limite de las agencias anteriores a los planes (el que ya existia). */
export const LEGACY_MAX_USERS = 5;

/** Cuantos usuarios permite el plan de la agencia (null = sin limite). */
export async function maxUsersFor(tenantId: string): Promise<number | null> {
  let sub;
  try {
    sub = await prisma.subscription.findUnique({ where: { tenantId }, select: { extraUsers: true, plan: { select: { maxUsers: true } } } });
  } catch (error) {
    // Tabla aun no creada (falta prisma db push): limite de siempre
    console.error('User limit check failed:', error);
    return LEGACY_MAX_USERS;
  }
  if (!sub) return LEGACY_MAX_USERS;
  return userLimit(sub);
}

/** Error si la agencia ya llego a su limite de usuarios; null si aun cabe uno. */
export async function userLimitError(tenantId: string): Promise<string | null> {
  const max = await maxUsersFor(tenantId);
  if (max == null) return null;
  const count = await prisma.user.count({ where: { tenantId, deletedAt: null } });
  if (count < max) return null;
  return `Tu agencia llegó al límite de ${max} usuario${max === 1 ? '' : 's'} de su plan.`;
}
