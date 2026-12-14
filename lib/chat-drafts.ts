'use client';

import { useSyncExternalStore } from 'react';

// Borradores de chats (Bandeja y chat interno), estilo WhatsApp:
//  - En memoria: todo lo que no se envio (texto, archivos, respuesta) por chat.
//    Sobrevive al cambiar de chat o de pagina; los archivos no salen del navegador.
//  - En localStorage: solo el texto, por usuario, para que no se pierda al recargar
//    o si se cierra la pestaña. Caduca a los 7 dias.

const PREFIX = 'tf-chat-draft:';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_TEXT = 4000;

const memory = new Map<string, unknown>();
const listeners = new Set<() => void>();
let version = 0;
const notify = () => {
  version += 1;
  listeners.forEach((l) => l());
};

const storageKey = (userId: string, key: string) => `${PREFIX}${userId}:${key}`;

/** Borrador completo en memoria (con archivos). */
export function getMemoryDraft<T>(key: string): T | undefined {
  return memory.get(key) as T | undefined;
}

export function setMemoryDraft<T>(key: string, draft: T | null) {
  if (draft == null) {
    if (!memory.delete(key)) return;
  } else memory.set(key, draft);
  notify();
}

/** Texto guardado en este navegador para el chat (o null). */
export function loadTextDraft(userId: string, key: string): string | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(storageKey(userId, key));
    if (!raw) return null;
    const d = JSON.parse(raw) as { t?: unknown; at?: unknown };
    if (typeof d.t !== 'string' || typeof d.at !== 'number' || Date.now() - d.at > MAX_AGE_MS) {
      localStorage.removeItem(storageKey(userId, key));
      return null;
    }
    return d.t;
  } catch {
    return null;
  }
}

/** Guarda (o borra, si va vacio) el texto del chat. */
export function saveTextDraft(userId: string, key: string, text: string) {
  if (!userId) return;
  try {
    const k = storageKey(userId, key);
    const had = localStorage.getItem(k) != null;
    if (!text.trim()) {
      if (had) {
        localStorage.removeItem(k);
        notify();
      }
      return;
    }
    localStorage.setItem(k, JSON.stringify({ t: text.slice(0, MAX_TEXT), at: Date.now() }));
    if (!had) notify();
  } catch {
    /* cuota llena o modo privado: queda solo en memoria */
  }
}

/** Borra los textos vencidos (una vez por carga). */
let swept = false;
export function sweepTextDrafts() {
  if (swept) return;
  swept = true;
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (!k?.startsWith(PREFIX)) continue;
      try {
        const d = JSON.parse(localStorage.getItem(k) ?? '{}') as { at?: number };
        if (typeof d.at !== 'number' || Date.now() - d.at > MAX_AGE_MS) localStorage.removeItem(k);
      } catch {
        localStorage.removeItem(k);
      }
    }
  } catch {
    /* sin acceso a localStorage */
  }
}

/** Cambia cuando se crea o se borra un borrador (para pintar "Borrador:" en las listas). */
export function useChatDraftsVersion(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
    () => 0
  );
}

/** Texto corto del borrador para la lista de chats ('' = sin borrador). */
export function draftPreview(userId: string, key: string): string {
  const m = memory.get(key) as { text?: string; caption?: string; file?: File | null; staged?: unknown[] } | undefined;
  const t = ((m?.text || m?.caption || '').trim() || (loadTextDraft(userId, key) ?? '').trim()).replace(/\s+/g, ' ');
  if (t) return t.slice(0, 80);
  if (m?.file) return `📎 ${m.file.name}`;
  if (m?.staged?.length) return m.staged.length > 1 ? `📎 ${m.staged.length} archivos` : '📎 Archivo';
  return '';
}
