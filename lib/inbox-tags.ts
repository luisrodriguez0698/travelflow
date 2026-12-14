import { prisma } from '@/lib/prisma';
import { isTagColor, type InboxTagDTO } from '@/lib/inbox-shared';

/** Etiquetas de la agencia con cuantos chats abiertos tiene cada una. */
export async function listTags(tenantId: string): Promise<InboxTagDTO[]> {
  const [tags, counts] = await Promise.all([
    prisma.inboxTag.findMany({ where: { tenantId }, orderBy: { name: 'asc' }, select: { id: true, name: true, color: true } }),
    // Cuantos chats abiertos tiene cada etiqueta (consulta parametrizada)
    prisma.$queryRaw<{ id: string; n: bigint }[]>`
      SELECT t AS id, COUNT(*)::bigint AS n
      FROM inbox_conversations, unnest(tags) AS t
      WHERE "tenantId" = ${tenantId} AND status = 'OPEN'
      GROUP BY t`,
  ]);
  const byId = new Map(counts.map((c) => [c.id, Number(c.n)]));
  return tags.map((t) => ({ id: t.id, name: t.name, color: isTagColor(t.color) ? t.color : 'violet', count: byId.get(t.id) ?? 0 }));
}

/** Deja solo ids de etiquetas que existen en la agencia (sin repetir). */
export async function validTagIds(tenantId: string, ids: string[]): Promise<string[]> {
  const unique = [...new Set(ids)];
  if (!unique.length) return [];
  const found = await prisma.inboxTag.findMany({ where: { tenantId, id: { in: unique } }, select: { id: true } });
  const ok = new Set(found.map((t) => t.id));
  return unique.filter((id) => ok.has(id));
}
