'use client';

import { useEffect, useState } from 'react';

// Estado de Pilo IA para la Bandeja (una sola consulta compartida por todas las ventanas de chat).

export interface PiloAiStatus {
  included: boolean;
  enabled: boolean;
  used: number;
  limit: number | null;
  resetsAt: string;
}

const TTL = 60_000;
let cached: { at: number; value: PiloAiStatus | null } | null = null;
let inflight: Promise<PiloAiStatus | null> | null = null;
const listeners = new Set<(s: PiloAiStatus | null) => void>();

function load(): Promise<PiloAiStatus | null> {
  if (cached && Date.now() - cached.at < TTL) return Promise.resolve(cached.value);
  inflight ??= fetch('/api/inbox/ai', { cache: 'no-store' })
    .then((r) => (r.ok ? (r.json() as Promise<PiloAiStatus>) : null))
    .catch(() => null)
    .then((value) => {
      cached = { at: Date.now(), value };
      inflight = null;
      return value;
    });
  return inflight;
}

/** Tras usar a Pilo, el servidor devuelve el conteo nuevo: se comparte con todas las ventanas. */
export function setPiloAiStatus(value: PiloAiStatus) {
  cached = { at: Date.now(), value };
  listeners.forEach((l) => l(value));
}

export function usePiloAi(): PiloAiStatus | null {
  const [status, setStatus] = useState<PiloAiStatus | null>(() => cached?.value ?? null);
  useEffect(() => {
    let alive = true;
    void load().then((s) => alive && setStatus(s));
    listeners.add(setStatus);
    return () => {
      alive = false;
      listeners.delete(setStatus);
    };
  }, []);
  return status;
}
