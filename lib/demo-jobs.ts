import { prismaBase } from './prisma';
import { resetDemoTenant } from './demo-seed';

const DAY = 86_400_000;

/** Si existe la demo y sus datos tienen mas de un dia, se recrea (fechas al dia de hoy). */
export async function refreshDemoIfStale(): Promise<void> {
  const demo = await prismaBase.tenant.findFirst({ where: { isDemo: true }, select: { createdAt: true } });
  if (!demo || Date.now() - demo.createdAt.getTime() < DAY) return;
  await resetDemoTenant();
}

/** ¿Hay demo creada? (para /admin y la pagina principal) */
export async function demoInfo(): Promise<{ createdAt: Date } | null> {
  try {
    return await prismaBase.tenant.findFirst({ where: { isDemo: true }, select: { createdAt: true } });
  } catch {
    return null;
  }
}
