import { prisma } from './prisma';
import { accessState, hasPlanItem, planModules, type AccessState } from './plans';
import { getPlatformSettings } from './platform-core';

/** Estado de acceso actual de la agencia, leido de la base de datos (no de la cookie). */
export async function getTenantAccess(tenantId: string): Promise<AccessState> {
  try {
    const [sub, settings] = await Promise.all([
      prisma.subscription.findUnique({ where: { tenantId }, include: { plan: true } }),
      getPlatformSettings(),
    ]);
    return accessState(sub, settings);
  } catch (error) {
    // Tablas aun no creadas: no se bloquea a nadie
    console.error('Tenant access check failed:', error);
    return { blocked: null, warning: null };
  }
}

/** ¿El plan de la agencia (o sus extras) incluye esta funcion? Sin plan = si. Ante un error, si. */
export async function tenantHasPlanItem(tenantId: string, key: string): Promise<boolean> {
  try {
    const sub = await prisma.subscription.findUnique({ where: { tenantId }, select: { extraModules: true, plan: { select: { modules: true } } } });
    return hasPlanItem(planModules(sub), key);
  } catch (error) {
    console.error('Plan feature check failed:', error);
    return true;
  }
}

export const WEB_LOCKED_MESSAGE = 'La página web no viene en tu plan. Mejora tu plan para editarla.';
