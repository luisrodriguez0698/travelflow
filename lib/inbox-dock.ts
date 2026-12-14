'use client';

import { useEffect, useRef, useState } from 'react';
import type { Channel } from './inbox-shared';

// Chats de la Bandeja en una ventana flotante sobre el resto del sistema (como el chat interno):
// se quedan abiertos al cambiar de pagina o recargar, para cotizar o vender sin perder la conversacion.

export interface DockItem {
  id: string;
  name: string;
  channel: Channel;
}

/** Una sola ventana flotante (como el chat interno): sus chats abiertos como pestañas. */
export interface DockState {
  items: DockItem[];
  /** Chat que se ve en la ventana; null = la lista de chats */
  active: string | null;
  open: boolean;
}

const KEY = 'tf-inbox-dock';
const EVENT = 'tf-inbox-dock';
const MAX = 6;
const EMPTY: DockState = { items: [], active: null, open: false };

function read(): DockState {
  if (typeof window === 'undefined') return EMPTY;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    // Formato anterior: una lista de burbujas sueltas
    const raw = Array.isArray(v) ? { items: v, active: v[0]?.id ?? null, open: false } : v;
    if (!raw || !Array.isArray(raw.items)) return EMPTY;
    const items = (raw.items as DockItem[])
      .filter((x) => x && typeof x.id === 'string')
      .map((x) => ({ id: x.id, name: String(x.name ?? 'Chat'), channel: x.channel }))
      .slice(0, MAX);
    const active = typeof raw.active === 'string' && items.some((x) => x.id === raw.active) ? raw.active : null;
    return { items, active, open: !!raw.open };
  } catch {
    return EMPTY;
  }
}

function write(next: DockState) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...next, items: next.items.slice(0, MAX) }));
  } catch {
    /* modo privado: solo dura esta pagina */
  }
  window.dispatchEvent(new Event(EVENT));
}

/** Abre el chat en la ventana flotante (si ya estaba, pasa al frente). */
export function dockConversation(item: DockItem) {
  const s = read();
  write({ items: [{ id: item.id, name: item.name, channel: item.channel }, ...s.items.filter((x) => x.id !== item.id)], active: item.id, open: true });
}

/** Quita el chat de la ventana (sigue en la Bandeja). */
export function undockConversation(id: string) {
  const s = read();
  const items = s.items.filter((x) => x.id !== id);
  write({ items, active: s.active === id ? null : s.active, open: s.open });
}

/** Cambia de pestaña (null = lista de chats) y abre la ventana. */
export function setDockActive(id: string | null) {
  write({ ...read(), active: id, open: true });
}

export function setDockOpen(open: boolean) {
  write({ ...read(), open });
}

export function useDock(): DockState {
  const [state, setState] = useState<DockState>(EMPTY);
  useEffect(() => {
    const sync = () => setState(read());
    sync();
    window.addEventListener(EVENT, sync);
    // Otra pestaña cambio la ventana
    const onStorage = (e: StorageEvent) => e.key === KEY && sync();
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  return state;
}

// ─── Mensaje listo para enviar ─────────────────────────────────────────────
// Los botones de WhatsApp del sistema (modo NIIX) abren el chat con el texto ya
// escrito en la caja; la persona lo revisa y lo envia.

const DRAFT_KEY = 'tf-inbox-compose';
const DRAFT_EVENT = 'tf-inbox-compose';

export function setComposerDraft(conversationId: string, text: string) {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ id: conversationId, text, at: Date.now() }));
  } catch {
    /* sin almacenamiento: el evento basta si el chat ya esta abierto */
  }
  window.dispatchEvent(new CustomEvent(DRAFT_EVENT, { detail: conversationId }));
}

/** Toma (y borra) el texto pendiente de este chat. Caduca al minuto. */
export function takeComposerDraft(conversationId: string): string | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as { id: string; text: string; at: number };
    if (d.id !== conversationId) return null;
    sessionStorage.removeItem(DRAFT_KEY);
    return Date.now() - d.at < 60_000 && typeof d.text === 'string' ? d.text : null;
  } catch {
    return null;
  }
}

/** Avisa cuando llega un texto para este chat (abierto o recien abierto). */
export function useComposerDraft(conversationId: string, apply: (text: string) => void) {
  const applyRef = useRef(apply);
  applyRef.current = apply;
  useEffect(() => {
    const pull = () => {
      const t = takeComposerDraft(conversationId);
      if (t) applyRef.current(t);
    };
    pull();
    const onDraft = (e: Event) => (e as CustomEvent<string>).detail === conversationId && pull();
    window.addEventListener(DRAFT_EVENT, onDraft);
    return () => window.removeEventListener(DRAFT_EVENT, onDraft);
  }, [conversationId]);
}

// ─── Chat de la Bandeja en pantalla ───────────────────────────────────────
// Mientras hay uno abierto, la burbuja del chat interno se hace a la orilla
// para no tapar el boton de enviar.

const COMPOSER_EVENT = 'tf-inbox-composer';
let composers = 0;

export function useRegisterComposer(active = true) {
  useEffect(() => {
    if (!active) return;
    composers += 1;
    window.dispatchEvent(new Event(COMPOSER_EVENT));
    return () => {
      composers -= 1;
      window.dispatchEvent(new Event(COMPOSER_EVENT));
    };
  }, [active]);
}

export function useInboxComposerOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const sync = () => setOpen(composers > 0);
    sync();
    window.addEventListener(COMPOSER_EVENT, sync);
    return () => window.removeEventListener(COMPOSER_EVENT, sync);
  }, []);
  return open;
}

// ─── Burbuja del chat interno (para acomodar la de la Bandeja) ────────────
// El chat interno avisa si su burbuja redonda se ve (abajo a la derecha) y si su
// ventana esta abierta: la burbuja de la Bandeja baja a su lugar o se oculta.

export interface ChatBubbleState {
  /** La burbuja redonda del chat interno ocupa la esquina */
  bubble: boolean;
  /** La ventana del chat interno esta abierta */
  open: boolean;
}
const CHAT_BUBBLE_EVENT = 'tf-chat-bubble';
let chatBubble: ChatBubbleState = { bubble: false, open: false };

export function setChatBubbleState(next: ChatBubbleState) {
  if (next.bubble === chatBubble.bubble && next.open === chatBubble.open) return;
  chatBubble = next;
  window.dispatchEvent(new Event(CHAT_BUBBLE_EVENT));
}

export function useChatBubbleState(): ChatBubbleState {
  const [state, setState] = useState(chatBubble);
  useEffect(() => {
    const sync = () => setState(chatBubble);
    sync();
    window.addEventListener(CHAT_BUBBLE_EVENT, sync);
    return () => window.removeEventListener(CHAT_BUBBLE_EVENT, sync);
  }, []);
  return state;
}
