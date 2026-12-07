'use client';

import { useEffect } from 'react';
import { openWhatsApp, shouldUseWhatsAppWeb } from '@/lib/whatsapp-open';

// Todos los links <a href="https://wa.me/..."> del sistema respetan la
// preferencia del dispositivo (WhatsApp Web en computadora) sin tocar cada boton.
// Escucha en la fase de burbuja: los onClick de React (p. ej. registrar el
// seguimiento) ya corrieron y se respeta a quien haya cancelado el clic.
export function WhatsAppLinkHandler() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || !shouldUseWhatsAppWeb(a.href)) return;
      e.preventDefault();
      openWhatsApp(a.href);
    };
    window.addEventListener('click', onClick);
    return () => window.removeEventListener('click', onClick);
  }, []);
  return null;
}
