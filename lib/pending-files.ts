// Archivos elegidos pero aun NO subidos: se ven con una vista previa local (blob:)
// y se suben a Cloudflare hasta que el usuario presiona Guardar. Si cancela, no
// se sube nada (ni quedan archivos huerfanos).

const pending = new Map<string, File>();

/** ¿Es una vista previa local sin subir? */
export const isPendingUrl = (url: unknown): url is string => typeof url === 'string' && url.startsWith('blob:');

/** Registra el archivo y devuelve su vista previa local. */
export function addPendingFile(file: File): string {
  const url = URL.createObjectURL(file);
  pending.set(url, file);
  return url;
}

export const pendingFile = (url: string): File | undefined => pending.get(url);

/** Suelta una vista previa (ya se subio o se descarto). */
export function discardPending(url: string | null | undefined) {
  if (!isPendingUrl(url)) return;
  pending.delete(url);
  URL.revokeObjectURL(url);
}

/**
 * Sube las vistas previas de la lista y devuelve la lista con las URLs reales
 * (mismo orden). Lo ya subido se queda igual.
 */
export async function uploadPending(urls: string[], upload: (file: File) => Promise<string>): Promise<string[]> {
  const out: string[] = [];
  for (const url of urls) {
    if (!isPendingUrl(url)) {
      out.push(url);
      continue;
    }
    const file = pending.get(url);
    if (!file) throw new Error('Una imagen ya no está disponible; vuelve a elegirla');
    out.push(await upload(file));
  }
  // Ya subidas: las vistas previas ya no hacen falta
  urls.forEach((u) => discardPending(u));
  return out;
}
