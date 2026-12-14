'use client';

import type { InboxCardDTO, InboxMessageDTO } from './inbox-shared';

// Memoria de chats de la Bandeja (como el chat interno): al volver a un chat, o al cambiar
// de pagina con la ventana flotante, se ve AL INSTANTE lo ultimo que se cargo y se actualiza
// por detras. Vive mientras la pestaña este abierta (la navegacion no la borra).

export interface CachedConversation {
  card: InboxCardDTO;
  messages: InboxMessageDTO[];
  hasMore: boolean;
}

const MAX = 30;
// Un Map conserva el orden de insercion: el primero es el menos usado
const store = new Map<string, CachedConversation>();
const inflight = new Map<string, Promise<void>>();

export function getCachedConversation(id: string): CachedConversation | null {
  const hit = store.get(id);
  if (!hit) return null;
  store.delete(id);
  store.set(id, hit);
  return hit;
}

export function cacheConversation(id: string, value: CachedConversation) {
  store.delete(id);
  // Solo lo mas reciente: es para abrir rapido, no para guardar todo el historial
  store.set(id, { ...value, messages: value.messages.slice(-120), hasMore: value.hasMore || value.messages.length > 120 });
  while (store.size > MAX) store.delete(store.keys().next().value as string);
}

/** Precarga un chat (al pasar el mouse o el dedo por la lista) sin marcarlo como leido. */
export function prefetchConversation(id: string) {
  if (store.has(id) || inflight.has(id)) return;
  const p = fetch(`/api/inbox/conversations/${id}?peek=1`, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((b) => {
      if (b?.card && !store.has(id)) cacheConversation(id, { card: b.card, messages: b.messages, hasMore: b.hasMore });
    })
    .catch(() => undefined)
    .finally(() => inflight.delete(id));
  inflight.set(id, p);
}

// ─── Lista de la Bandeja ───────────────────────────────────────────────────
// La ultima lista que se vio, para pintar la Bandeja (o la ventana flotante) sin esperar.

let lastList: { key: string; data: unknown } | null = null;

export function getCachedList<T>(key: string): T | null {
  return lastList && lastList.key === key ? (lastList.data as T) : null;
}

export function cacheList(key: string, data: unknown) {
  lastList = { key, data };
}

/**
 * Tiempo real sin bajar toda la lista: aplica los chats que cambiaron.
 * `requested` son los ids pedidos; los que no regresaron ya no aplican al filtro
 * (archivado, reasignado...) y se quitan. El orden lo pone la lista al pintar.
 */
export function mergeCards<T extends { id: string }>(cards: T[], updates: T[], requested: string[]): { cards: T[]; added: boolean; removed: boolean } {
  const byId = new Map(updates.map((c) => [c.id, c]));
  const gone = new Set(requested.filter((id) => !byId.has(id)));
  let removed = false;
  const next: T[] = [];
  for (const c of cards) {
    if (gone.has(c.id)) {
      removed = true;
      continue;
    }
    const u = byId.get(c.id);
    next.push(u ?? c);
    if (u) byId.delete(c.id);
  }
  const added = byId.size > 0;
  // Chats nuevos (o que vuelven a aplicar): arriba; la lista los ordena por fecha
  return { cards: added ? [...Array.from(byId.values()), ...next] : next, added, removed };
}
