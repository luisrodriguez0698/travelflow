'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { toast } from '@/lib/toast';
import { NIIX_OPEN_EVENT, externalMode, isDesktop, openExternal, openWhatsApp, setNiixAvailable, shouldUseWhatsAppWeb } from '@/lib/whatsapp-open';
import { dockConversation, setComposerDraft } from '@/lib/inbox-dock';
import { fetchClientChats } from '@/components/inbox/send-to-chat';

// Todos los links <a href="https://wa.me/..."> del sistema respetan la
// preferencia del dispositivo sin tocar cada boton:
// - NIIX: abre el chat del cliente en la Bandeja con el mensaje listo.
// - WhatsApp Web (computadora) o la app.
// Escucha en la fase de burbuja: los onClick de React (p. ej. registrar el
// seguimiento) ya corrieron y se respeta a quien haya cancelado el clic.

function parseWa(href: string): { phone: string; text: string } | null {
  try {
    const url = new URL(href);
    const phone = url.hostname === 'wa.me' ? url.pathname.replace(/\D/g, '') : (url.searchParams.get('phone') ?? '').replace(/\D/g, '');
    return { phone, text: url.searchParams.get('text') ?? '' };
  } catch {
    return null;
  }
}

export function WhatsAppLinkHandler() {
  const router = useRouter();
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  pathRef.current = pathname;

  // ¿Esta agencia puede mandar WhatsApp desde NIIX? (una vez por sesion)
  useEffect(() => {
    fetch('/api/inbox/me')
      .then((r) => (r.ok ? r.json() : { available: false }))
      .then((d: { available?: boolean }) => setNiixAvailable(!!d.available))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const fallback = (href: string, reason: string) => {
      // En el celular abrir otra app tras una espera lo bloquea el navegador: se ofrece el boton
      const opened = isDesktop() && openExternal(href);
      const where = externalMode() === 'web' ? 'WhatsApp Web' : 'WhatsApp';
      if (opened) toast(reason, { description: `Se abrió ${where}.` });
      else toast(reason, { action: { label: `Abrir ${where}`, onClick: () => openExternal(href) } });
    };

    const openInNiix = async (href: string) => {
      const wa = parseWa(href);
      if (!wa || wa.phone.length < 10) return void openExternal(href);
      const { available, chats } = await fetchClientChats('', wa.phone);
      if (!available) return void openExternal(href);
      const chat = chats.find((c) => c.windowOpen);
      if (!chat) {
        return fallback(
          href,
          chats.length ? 'Pasaron más de 24 h desde su último mensaje: Meta no deja escribirle desde NIIX.' : 'Este número aún no tiene chat en la Bandeja.',
        );
      }
      if (wa.text) setComposerDraft(chat.id, wa.text);
      // Computadora: ventana flotante sin salir de la pagina. Celular o en la bandeja: abre el chat ahi
      const desktop = window.matchMedia('(min-width: 1024px)').matches;
      if (desktop && !pathRef.current.startsWith('/bandeja')) dockConversation({ id: chat.id, name: chat.name, channel: chat.channel });
      else router.push(`/bandeja?c=${encodeURIComponent(chat.id)}`);
    };

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || !shouldUseWhatsAppWeb(a.href)) return;
      e.preventDefault();
      openWhatsApp(a.href);
    };
    const onNiix = (e: Event) => void openInNiix((e as CustomEvent<string>).detail);
    window.addEventListener('click', onClick);
    window.addEventListener(NIIX_OPEN_EVENT, onNiix);
    return () => {
      window.removeEventListener('click', onClick);
      window.removeEventListener(NIIX_OPEN_EVENT, onNiix);
    };
  }, [router]);
  return null;
}
