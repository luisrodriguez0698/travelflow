'use client';

import { useEffect, useRef } from 'react';

// Una sola conexion en vivo (/api/admin/stream) para todo el panel, compartida
// por el contador del menu y la bandeja de chats.
const bus = typeof window !== 'undefined' ? new EventTarget() : null;
let source: EventSource | null = null;
let users = 0;
const EVENTS = ['ready', 'support-message', 'support-read'];

function connect() {
  if (!bus || source) return;
  source = new EventSource('/api/admin/stream');
  for (const name of EVENTS) {
    source.addEventListener(name, (e) => {
      let data: unknown = {};
      try {
        data = JSON.parse((e as MessageEvent).data || '{}');
      } catch {
        return;
      }
      bus.dispatchEvent(new CustomEvent(name, { detail: data }));
    });
  }
}

export function useStaffEvent<T = unknown>(event: string, handler: (data: T) => void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!bus) return;
    users += 1;
    connect();
    const listener = (e: Event) => ref.current((e as CustomEvent<T>).detail);
    bus.addEventListener(event, listener);
    return () => {
      bus.removeEventListener(event, listener);
      users -= 1;
      if (users === 0 && source) {
        source.close();
        source = null;
      }
    };
  }, [event]);
}
