// Equipo y navegador a partir del user-agent (sin dependencias: sirve en servidor y pruebas).

export interface DeviceInfo {
  kind: 'mobile' | 'tablet' | 'desktop';
  os: string;
  browser: string;
}

/** "Chrome en Windows", "Safari en iPhone"... a partir del user-agent. */
export function describeDevice(ua: string | null | undefined): DeviceInfo {
  const s = ua ?? '';
  const os = /iPhone/.test(s)
    ? 'iPhone'
    : /iPad/.test(s)
      ? 'iPad'
      : /Android/.test(s)
        ? 'Android'
        : /Windows/.test(s)
          ? 'Windows'
          : /Mac OS X|Macintosh/.test(s)
            ? 'Mac'
            : /CrOS/.test(s)
              ? 'Chromebook'
              : /Linux/.test(s)
                ? 'Linux'
                : 'Equipo desconocido';
  const browser = /Edg\//.test(s)
    ? 'Edge'
    : /OPR\/|Opera/.test(s)
      ? 'Opera'
      : /SamsungBrowser/.test(s)
        ? 'Samsung Internet'
        : /Firefox|FxiOS/.test(s)
          ? 'Firefox'
          : /CriOS|Chrome\//.test(s)
            ? 'Chrome'
            : /Safari\//.test(s)
              ? 'Safari'
              : 'Navegador';
  const kind = /iPad|Tablet/.test(s) || (/Android/.test(s) && !/Mobile/.test(s)) ? 'tablet' : /Mobi|iPhone|Android/.test(s) ? 'mobile' : 'desktop';
  return { kind, os, browser };
}
