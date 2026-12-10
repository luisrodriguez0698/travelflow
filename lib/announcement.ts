import { prisma } from './prisma';

// Aviso para todas las agencias (p. ej. "Mañana hay mantenimiento"). Lo prende el
// dueño de la plataforma en /admin/ajustes y sale arriba en el sistema de cada agencia.

export type AnnouncementLevel = 'info' | 'warning';
export interface Announcement {
  id: string;
  text: string;
  level: AnnouncementLevel;
  endsAt: string | null;
}

const cache = globalThis as unknown as { tfAnnouncement?: { at: number; value: Announcement | null } };

/** Aviso vigente (o null). Cache de 30 s: se lee en cada pantalla. */
export async function getAnnouncement(fresh = false): Promise<Announcement | null> {
  const hit = cache.tfAnnouncement;
  if (!fresh && hit && Date.now() - hit.at < 30_000) return stillValid(hit.value);
  let value: Announcement | null = null;
  try {
    const row = await prisma.platformSetting.findUnique({
      where: { id: 'default' },
      select: { announcementText: true, announcementLevel: true, announcementEndsAt: true, announcementId: true },
    });
    if (row?.announcementText) {
      value = {
        id: row.announcementId ?? 'aviso',
        text: row.announcementText,
        level: row.announcementLevel === 'warning' ? 'warning' : 'info',
        endsAt: row.announcementEndsAt?.toISOString() ?? null,
      };
    }
  } catch (error) {
    // Columnas aun no creadas: sin aviso
    console.error('Announcement read failed:', error);
  }
  cache.tfAnnouncement = { at: Date.now(), value };
  return stillValid(value);
}

const stillValid = (a: Announcement | null) => (a && (!a.endsAt || new Date(a.endsAt) > new Date()) ? a : null);
