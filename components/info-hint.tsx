'use client';

import { useRef, useState } from 'react';
import { Info } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { openHelpFeedback, trackHelp } from '@/lib/help-track';

// Globito ⓘ de ayuda: explica que significa algo y como funciona.
// Se abre al pasar el mouse (computadora) o al tocarlo (celular).
//
//   <InfoHint title="Etapa">En qué punto va el prospecto…</InfoHint>

export function InfoHint({
  title,
  children,
  className,
  side = 'top',
  align = 'center',
}: {
  title?: string;
  children: React.ReactNode;
  className?: string;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
}) {
  const [open, setOpen] = useState(false);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Abierto con clic/toque: no se cierra al quitar el mouse
  const pinned = useRef(false);
  const clicking = useRef(false);

  const show = (o: boolean) => {
    if (o) trackHelp('hint_open', title ?? 'ⓘ');
    setOpen(o);
  };
  const enter = () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => show(true), 150);
  };
  const leave = () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    if (pinned.current) return;
    hoverTimer.current = setTimeout(() => setOpen(false), 120);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        if (clicking.current) {
          // Clic/toque en el ⓘ: lo deja fijo (si ya estaba fijo, lo cierra)
          clicking.current = false;
          pinned.current = !pinned.current;
          show(pinned.current);
          return;
        }
        // Clic fuera o Esc
        pinned.current = false;
        show(o);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={title ? `¿Qué es ${title}?` : 'Más información'}
          onPointerDown={() => {
            clicking.current = true;
          }}
          onClick={(e) => e.stopPropagation()}
          onMouseEnter={enter}
          onMouseLeave={leave}
          className={cn(
            'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full align-middle text-muted-foreground/70 transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            className
          )}
        >
          <Info className="h-3.5 w-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side={side}
        align={align}
        className="w-72 p-3 text-xs leading-relaxed normal-case tracking-normal"
        onMouseEnter={enter}
        onMouseLeave={leave}
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {title && <p className="mb-1 text-sm font-semibold text-foreground">{title}</p>}
        <div className="space-y-1.5 font-normal text-muted-foreground [&_b]:font-semibold [&_b]:text-foreground">{children}</div>
        <button
          type="button"
          onClick={() => {
            pinned.current = false;
            setOpen(false);
            openHelpFeedback({ key: `ⓘ ${title ?? 'Ayuda'}`, helpful: false });
          }}
          className="mt-2 text-[11px] font-medium text-primary hover:underline"
        >
          ¿No quedó claro? Escríbenos
        </button>
      </PopoverContent>
    </Popover>
  );
}
