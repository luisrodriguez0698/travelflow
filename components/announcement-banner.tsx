'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Info, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Announcement, AnnouncementLevel } from '@/lib/announcement';

const KEY = 'tf-announcement-closed';

/** Barra del aviso (tambien se usa como vista previa en /admin). */
export function AnnouncementBar({ text, level, onClose }: { text: string; level: AnnouncementLevel; onClose?: () => void }) {
  const Icon = level === 'warning' ? AlertTriangle : Info;
  return (
    <div
      role="status"
      className={cn(
        'mb-4 flex items-start gap-3 rounded-xl border px-4 py-3 text-sm',
        level === 'warning'
          ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100'
          : 'border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-100',
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <p className="flex-1 whitespace-pre-line">{text}</p>
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Cerrar aviso" className="shrink-0 opacity-60 hover:opacity-100">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

/** Aviso de la plataforma; una vez cerrado no vuelve a salir (hasta que haya uno nuevo). */
export function AnnouncementBanner({ announcement }: { announcement: Announcement | null }) {
  const [closed, setClosed] = useState(true);
  useEffect(() => {
    try {
      setClosed(!announcement || window.localStorage.getItem(KEY) === announcement.id);
    } catch {
      setClosed(false);
    }
  }, [announcement]);
  if (!announcement || closed) return null;
  const close = () => {
    try {
      window.localStorage.setItem(KEY, announcement.id);
    } catch {
      /* modo privado */
    }
    setClosed(true);
  };
  return <AnnouncementBar text={announcement.text} level={announcement.level} onClose={close} />;
}
