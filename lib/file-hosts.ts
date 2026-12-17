/**
 * Servidores de archivos en los que confiamos (bucket publico de R2 y el CDN
 * antiguo). El proxy de imagenes y /api/files solo abren o redirigen a estos:
 * asi no sirven de puente para atacar otros servidores (SSRF) ni para mandar
 * al usuario a una pagina falsa (redireccion abierta).
 */
export function allowedFileHosts(): string[] {
  const hosts = ['gsxw2i31kz.ufs.sh'];
  for (const envVar of [process.env.R2_PUBLIC_URL, process.env.AWS_ENDPOINT_URL]) {
    if (!envVar) continue;
    try {
      hosts.push(new URL(envVar).host);
    } catch {
      // valor mal escrito: se ignora
    }
  }
  return hosts;
}

export function isAllowedFileUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && allowedFileHosts().includes(url.host);
  } catch {
    return false;
  }
}

/**
 * Imagenes que se pueden mostrar sin riesgo. SVG queda fuera a proposito: es
 * un documento que puede llevar JavaScript (XSS si se abre desde nuestro dominio).
 */
export const SAFE_IMAGE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp']);
