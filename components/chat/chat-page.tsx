'use client';

import { useRouter } from 'next/navigation';
import { ChatApp } from './chat-app';
import { MobileChatShell, useIsMobile } from './mobile-chat-shell';

/** /chat: en computadora, lista | conversacion; en celular, pantalla completa que se ajusta al teclado. */
export function ChatPageView() {
  const mobile = useIsMobile();
  const router = useRouter();

  if (mobile) {
    return (
      <MobileChatShell>
        <ChatApp compact onClose={() => (window.history.length > 1 ? router.back() : router.push('/dashboard'))} />
      </MobileChatShell>
    );
  }

  return (
    <div className="flex h-[calc(100dvh-8rem)] min-h-[420px] flex-col gap-3">
      <div>
        <h1 className="text-2xl font-bold">Chat</h1>
        <p className="text-sm text-muted-foreground">Platica con tu equipo y con soporte de NIIX en tiempo real.</p>
      </div>
      <div className="min-h-0 flex-1">
        <ChatApp />
      </div>
    </div>
  );
}
