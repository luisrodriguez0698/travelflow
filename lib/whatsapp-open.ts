// Como se abren los links de WhatsApp en ESTE dispositivo (se guarda en el navegador).
//
// La app de WhatsApp para Windows recibe mal el texto de los links wa.me y los
// emojis llegan como "�". En computadora se usa WhatsApp Web por defecto, que si
// los respeta; en el celular siempre se abre la app.

export type WhatsAppMode = 'web' | 'app';

const KEY = 'tf-whatsapp-mode';
const WEB_TAB = 'tf-whatsapp-web';

export function isDesktop(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return false;
  // iPad con iPadOS se presenta como Mac
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return false;
  return true;
}

export function getWhatsAppMode(): WhatsAppMode {
  if (!isDesktop()) return 'app';
  try {
    return window.localStorage.getItem(KEY) === 'app' ? 'app' : 'web';
  } catch {
    return 'web';
  }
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
export function openWhatsApp(href: string | null | undefined) {
  if (!href) return;
  const web = getWhatsAppMode() === 'web' ? toWhatsAppWeb(href) : null;
  if (web) {
    // Reutiliza la misma pestaña de WhatsApp Web en lugar de abrir una nueva cada vez
    const w = window.open(web, WEB_TAB);
    if (w) w.opener = null;
    return;
  }
  window.open(href, '_blank', 'noopener,noreferrer');
}

/** true si el link es de WhatsApp y se debe abrir en WhatsApp Web. */
export function shouldUseWhatsAppWeb(href: string): boolean {
  return getWhatsAppMode() === 'web' && toWhatsAppWeb(href) !== null;
}
