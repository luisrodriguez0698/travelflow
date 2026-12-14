'use client';

import type { ReactNode } from 'react';
import { useInboxTyping } from '@/lib/inbox-typing';

/** Puntitos animados de "escribiendo…" (como WhatsApp). */
export function TypingDots({ className }: { className?: string }) {
  return (
    <span className={className ?? 'inline-flex items-center gap-0.5 align-middle'} aria-hidden>
      <span className="tf-typing-dot !h-1 !w-1 !bg-current" />
      <span className="tf-typing-dot !h-1 !w-1 !bg-current [animation-delay:0.15s]" />
      <span className="tf-typing-dot !h-1 !w-1 !bg-current [animation-delay:0.3s]" />
    </span>
  );
}

/** En la lista de chats: "Ana escribiendo…" en verde en lugar del ultimo mensaje. */
export function TypingOr({ id, me, children }: { id: string; me: string; children: ReactNode }) {
  const name = useInboxTyping(id, me);
  if (!name) return <>{children}</>;
  return (
    <span className="inline-flex items-center gap-1 font-medium text-[#1da851]">
      {name.split(' ')[0]} escribiendo
      <TypingDots />
    </span>
  );
}
