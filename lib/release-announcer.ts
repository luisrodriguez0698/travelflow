import { prismaBase } from '@/lib/prisma';
import { notifyUsers } from '@/lib/activity';
import { LATEST_RELEASE } from '@/lib/changelog';

// Al publicar una version con novedades (nueva entrada en lib/changelog.ts),
// se avisa una sola vez a todos los usuarios activos: campana + celular.

const MAX_AGE_DAYS = 14; // una novedad vieja ya no se anuncia (p. ej. en una base nueva)

export async function announceLatestRelease() {
  const release = LATEST_RELEASE;
  if (!release) return;
  const age = (Date.now() - Date.parse(`${release.date}T12:00:00Z`)) / 86_400_000;
  if (!(age <= MAX_AGE_DAYS)) return;

  try {
    if (await prismaBase.appRelease.findUnique({ where: { id: release.id } })) return;
    // La llave unica evita anunciar dos veces aunque haya dos servidores arrancando
    await prismaBase.appRelease.create({ data: { id: release.id } });
  } catch {
    return; // ya anunciada por otro proceso (o la tabla aun no existe: falta db push)
  }

  const tenants = await prismaBase.tenant.findMany({
    select: { id: true, users: { where: { deletedAt: null, isActive: true }, select: { id: true } } },
  });
  for (const t of tenants) {
    if (t.users.length === 0) continue;
    await notifyUsers({
      tenantId: t.id,
      userIds: t.users.map((u) => u.id),
      actorName: 'TravelFlow',
      type: 'UPDATE',
      title: `✨ Novedades: ${release.title}`,
      body: release.summary,
      url: '/dashboard?novedades=1',
    });
  }
  console.log(`Release ${release.id} announced to ${tenants.length} agencies`);
}
