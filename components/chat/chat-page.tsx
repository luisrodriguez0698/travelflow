'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChatApp } from './chat-app';
import { MobileChatShell, useIsMobile } from './mobile-chat-shell';

/** /chat: en computadora, lista | conversacion; en celular, pantalla completa que se ajusta al teclado. */
export function ChatPageView() {
  const mobile = useIsMobile();
  const router = useRouter();
  // Computadora: el chat ocupa todo el alto disponible hasta el borde de la ventana
  const boxRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    if (mobile) return;
    const fit = () => {
      const el = boxRef.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      setHeight(Math.max(480, window.innerHeight - top - 16));
    };
    fit();
    const t = setTimeout(fit, 300); // por si arriba aparece un aviso al cargar
    window.addEventListener('resize', fit);
    return () => {
      clearTimeout(t);
      window.removeEventListener('resize', fit);
    };
  }, [mobile]);

  if (mobile) {
    return (
      <MobileChatShell>
        <ChatApp compact onClose={() => (window.history.length > 1 ? router.back() : router.push('/dashboard'))} />
      </MobileChatShell>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline gap-3">
        <h1 className="text-2xl font-bold">Chat</h1>
        <p className="truncate text-sm text-muted-foreground">Platica con tu equipo y con soporte de NIIX en tiempo real.</p>
      </div>
      <div ref={boxRef} className="min-h-0" style={{ height: height ?? 'calc(100dvh - 9rem)' }}>
        <ChatApp />
      </div>
    </div>
  );
}
