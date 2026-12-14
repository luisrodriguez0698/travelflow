'use client';

import { useSyncExternalStore } from 'react';

// "Escribiendo…" de la Bandeja: quien del equipo esta respondiendo cada chat.
// Un solo oyente (en la ventana flotante, que siempre esta montada) alimenta esta
// memoria; la lista y el chat abierto solo la leen. Caduca sola a los pocos segundos.

const TTL_MS = 4500;

interface Typing {
  userId: string;
  name: string;
  until: number;
}
const typing = new Map<string, Typing>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function noteInboxTyping(d: { conversationId?: string; userId?: string; name?: string } | undefined) {
  if (!d?.conversationId || !d.userId) return;
  typing.set(d.conversationId, { userId: d.userId, name: (d.name ?? 'Alguien').slice(0, 60), until: Date.now() + TTL_MS });
  notify();
  setTimeout(() => {
    const t = typing.get(d.conversationId!);
    if (t && t.until <= Date.now()) {
      typing.delete(d.conversationId!);
      notify();
    }
  }, TTL_MS + 50);
}

/** Llego un mensaje a ese chat: ya no esta escribiendo. */
export function clearInboxTyping(conversationId: string | undefined) {
  if (conversationId && typing.delete(conversationId)) notify();
}

/** Nombre de quien escribe en ese chat (sin contarme a mi), o null. */
export function useInboxTyping(conversationId: string, me: string): string | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => {
      const t = typing.get(conversationId);
      return t && t.until > Date.now() && t.userId !== me ? t.name : null;
    },
    () => null
  );
}
