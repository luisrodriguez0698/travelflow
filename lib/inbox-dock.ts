'use client';

import { useEffect, useRef, useState } from 'react';
import type { Channel } from './inbox-shared';

// Chats de la Bandeja "flotando" sobre el resto del sistema (como el chat interno):
// se quedan abiertos al cambiar de pagina o recargar, para cotizar o vender sin perder la conversacion.

export interface DockItem {
  id: string;
  name: string;
  channel: Channel;
  minimized: boolean;
}

const KEY = 'tf-inbox-dock';
const EVENT = 'tf-inbox-dock';
const MAX = 3;

function read(): DockItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => x && typeof x.id === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}

function write(items: DockItem[]) {
  localStorage.setItem(KEY, JSON.stringify(items.slice(0, MAX)));
  window.dispatchEvent(new Event(EVENT));
}

/** Pone el chat a flotar (abierto). Si ya flotaba, lo trae al frente. */
export function dockConversation(item: Omit<DockItem, 'minimized'>) {
  write([{ ...item, minimized: false }, ...read().filter((x) => x.id !== item.id)]);
}

export function undockConversation(id: string) {
  write(read().filter((x) => x.id !== id));
}

export function setDockMinimized(id: string, minimized: boolean) {
  write(read().map((x) => (x.id === id ? { ...x, minimized } : x)));
}

export function useDock(): DockItem[] {
  const [items, setItems] = useState<DockItem[]>([]);
  useEffect(() => {
    const sync = () => setItems(read());
    sync();
    window.addEventListener(EVENT, sync);
    // Otra pestaña cambio la lista
    const onStorage = (e: StorageEvent) => e.key === KEY && sync();
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  return items;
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
