import { prisma } from './prisma';
import { accessState, type AccessState } from './plans';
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
