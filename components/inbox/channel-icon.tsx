'use client';

import { Facebook, Instagram, MessageCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Channel } from '@/lib/inbox-shared';

// Icono redondo de cada red (con su color) y avatar del contacto con la red en la esquina.

const ICON_BG: Record<Channel, string> = {
  WHATSAPP: 'bg-[#25D366]',
  INSTAGRAM: 'bg-gradient-to-tr from-[#feda75] via-[#d62976] to-[#4f5bd5]',
  MESSENGER: 'bg-[#0866FF]',
};

export function ChannelIcon({ channel, className }: { channel: Channel; className?: string }) {
  const Icon = channel === 'WHATSAPP' ? MessageCircle : channel === 'INSTAGRAM' ? Instagram : Facebook;
  return (
    <span className={cn('inline-flex h-5 w-5 items-center justify-center rounded-full text-white shadow-sm', ICON_BG[channel], className)}>
      <Icon className="h-[60%] w-[60%]" strokeWidth={2.5} />
    </span>
  );
}

// Degradados suaves para las iniciales (siempre el mismo para la misma persona)
const AVATAR_TONES = [
  'from-sky-100 to-blue-200 text-blue-700 dark:from-sky-500/20 dark:to-blue-500/30 dark:text-sky-200',
  'from-violet-100 to-fuchsia-200 text-violet-700 dark:from-violet-500/20 dark:to-fuchsia-500/30 dark:text-violet-200',
  'from-amber-100 to-orange-200 text-orange-700 dark:from-amber-500/20 dark:to-orange-500/30 dark:text-amber-200',
  'from-emerald-100 to-teal-200 text-teal-700 dark:from-emerald-500/20 dark:to-teal-500/30 dark:text-emerald-200',
  'from-rose-100 to-pink-200 text-rose-700 dark:from-rose-500/20 dark:to-pink-500/30 dark:text-rose-200',
];
const toneOf = (seed: string) => AVATAR_TONES[[...seed].reduce((t, c) => t + c.charCodeAt(0), 0) % AVATAR_TONES.length];

export const initialsOf = (name: string) =>
  name
    .replace(/[^\p{L}\s]/gu, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('') || '#';

export function ContactAvatar({ name, channel, size = 44, className }: { name: string; channel?: Channel; size?: number; className?: string }) {
  return (
    <span className={cn('relative inline-flex shrink-0', className)} style={{ width: size, height: size }}>
      <span className={cn('flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br font-semibold', toneOf(name))} style={{ fontSize: size * 0.36 }}>
        {initialsOf(name)}
      </span>
      {channel && <ChannelIcon channel={channel} className="absolute -bottom-0.5 -right-0.5 h-[42%] w-[42%] ring-2 ring-background" />}
    </span>
  );
}
