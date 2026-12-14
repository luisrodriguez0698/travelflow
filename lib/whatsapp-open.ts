// Como se abren los links de WhatsApp en ESTE dispositivo (se guarda en el navegador).
//
// La app de WhatsApp para Windows recibe mal el texto de los links wa.me y los
// emojis llegan como "�". En computadora se usa WhatsApp Web por defecto, que si
// los respeta; en el celular siempre se abre la app.

// "niix": con la Bandeja contratada y un WhatsApp conectado, los links abren el
// chat del cliente dentro del sistema con el mensaje listo (se envia con su numero).
export type WhatsAppMode = 'niix' | 'web' | 'app';

const KEY = 'tf-whatsapp-mode';
const WEB_TAB = 'tf-whatsapp-web';
const NIIX_KEY = 'tf-whatsapp-niix';
/** Evento que atiende WhatsAppLinkHandler (tiene el router para abrir el chat). */
export const NIIX_OPEN_EVENT = 'tf-whatsapp-niix-open';

/** La Bandeja puede enviar por WhatsApp (lo confirma el servidor al entrar; se recuerda para decidir al instante). */
export function niixAvailable(): boolean {
  try {
    return window.localStorage.getItem(NIIX_KEY) === '1';
  } catch {
    return false;
  }
}

export function setNiixAvailable(ok: boolean) {
  try {
    if (ok) window.localStorage.setItem(NIIX_KEY, '1');
    else window.localStorage.removeItem(NIIX_KEY);
  } catch {
    /* modo privado */
  }
}

/** Web en computadora, app en el celular (respaldo cuando NIIX no puede enviar). */
export function externalMode(): Exclude<WhatsAppMode, 'niix'> {
  if (!isDesktop()) return 'app';
  try {
    return window.localStorage.getItem(KEY) === 'app' ? 'app' : 'web';
  } catch {
    return 'web';
  }
}

export function isDesktop(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return false;
  // iPad con iPadOS se presenta como Mac
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return false;
  return true;
}

/** Con la Bandeja disponible se usa NIIX salvo que el usuario haya elegido otra cosa. */
export function getWhatsAppMode(): WhatsAppMode {
  if (niixAvailable()) {
    try {
      const saved = window.localStorage.getItem(KEY);
      if (!saved || saved === 'niix') return 'niix';
    } catch {
      return 'niix';
    }
  }
  return externalMode();
}

export function setWhatsAppMode(mode: WhatsAppMode) {
  try {
    window.localStorage.setItem(KEY, mode);
  } catch {
    /* modo privado */
  }
}

/** wa.me / api.whatsapp.com → web.whatsapp.com (null si no es un link de WhatsApp). */
export function toWhatsAppWeb(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  let phone = '';
  if (url.hostname === 'wa.me') {
    phone = url.pathname.replace(/\D/g, '');
  } else if (url.hostname === 'api.whatsapp.com' && url.pathname.startsWith('/send')) {
    phone = (url.searchParams.get('phone') ?? '').replace(/\D/g, '');
  } else {
    return null;
  }
  const params = new URLSearchParams();
  if (phone) params.set('phone', phone);
  const text = url.searchParams.get('text');
  if (text) params.set('text', text);
  // URLSearchParams codifica el espacio como "+": WhatsApp Web lo espera como %20
  return `https://web.whatsapp.com/send?${params.toString().replace(/\+/g, '%20')}`;
}

/** Abre un link de WhatsApp segun la preferencia del dispositivo. */
/** Devuelve true si el chat se abrio DENTRO del sistema (para cerrar lo que lo tape). */
export function openWhatsApp(href: string | null | undefined): boolean {
  if (!href) return false;
  if (getWhatsAppMode() === 'niix' && toWhatsAppWeb(href)) {
    window.dispatchEvent(new CustomEvent(NIIX_OPEN_EVENT, { detail: href }));
    return true;
  }
  openExternal(href);
  return false;
}

/** Abre WhatsApp Web o la app (sin pasar por NIIX). Devuelve false si el navegador bloqueo la ventana. */
export function openExternal(href: string): boolean {
  const web = externalMode() === 'web' ? toWhatsAppWeb(href) : null;
  if (web) {
    // Reutiliza la misma pestaña de WhatsApp Web en lugar de abrir una nueva cada vez
    const w = window.open(web, WEB_TAB);
    if (w) w.opener = null;
    return !!w;
  }
  // Con noopener window.open siempre devuelve null: no se puede saber si se bloqueo
  window.open(href, '_blank', 'noopener,noreferrer');
  return true;
}

/** true si el clic en este link lo debe atender el sistema (NIIX o WhatsApp Web). */
export function shouldUseWhatsAppWeb(href: string): boolean {
  const mode = getWhatsAppMode();
  return mode !== 'app' && toWhatsAppWeb(href) !== null;
}
