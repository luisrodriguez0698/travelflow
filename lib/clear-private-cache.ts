/**
 * Al salir de la cuenta: borra las copias de paginas y respuestas que guardo el
 * service worker de la app instalable. Asi, en una computadora compartida, el
 * siguiente que la use no puede ver datos de la agencia sin internet ni desde
 * la cache. Se conservan los archivos de la app (js, css, fuentes, imagenes):
 * no tienen datos y volver a bajarlos solo haria lenta la siguiente entrada.
 */
const KEEP = /precache|static|font|image|^next-static/i;

export async function clearPrivateCache(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => !KEEP.test(name)).map((name) => caches.delete(name)));
  } catch {
    // navegador sin permiso para la cache (modo privado): nada que borrar
  }
}
