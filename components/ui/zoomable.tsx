'use client';

import { useState } from 'react';
import { Maximize2 } from 'lucide-react';
import { ImageViewer, type ViewerImage } from '@/components/chat/image-viewer';
import { cn } from '@/lib/utils';

/**
 * Envuelve una miniatura: al tocarla se abre en grande (zoom, y galeria si se
 * pasan varias). Muestra una lupa al pasar el mouse; en celular siempre.
 */
export function Zoomable({
  src,
  name,
  gallery,
  index = 0,
  className,
  children,
  iconClassName,
}: {
  src: string;
  name?: string;
  /** Todas las fotos del grupo (para pasar de una a otra). */
  gallery?: ViewerImage[];
  index?: number;
  className?: string;
  iconClassName?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (!src) return <>{children}</>;
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        aria-label={name ? `Ver ${name} en grande` : 'Ver imagen en grande'}
        className={cn(
          'group/zoom relative block cursor-zoom-in overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          className,
        )}
      >
        {children}
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute bottom-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white shadow backdrop-blur-sm transition-opacity md:opacity-0 md:group-hover/zoom:opacity-100',
            iconClassName,
          )}
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </span>
      </button>
      {open && <ImageViewer src={src} name={name} gallery={gallery} startIndex={index} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * Boton de lupa (para miniaturas que al tocarlas hacen otra cosa, como "Cambiar
 * logo"): abre la imagen en grande.
 */
export function ZoomButton({
  src,
  name,
  gallery,
  index = 0,
  className,
}: {
  src: string;
  name?: string;
  gallery?: ViewerImage[];
  index?: number;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  if (!src) return null;
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        aria-label={name ? `Ver ${name} en grande` : 'Ver imagen en grande'}
        title="Ver en grande"
        className={cn(
          'absolute bottom-1.5 right-1.5 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white shadow backdrop-blur-sm hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          className,
        )}
      >
        <Maximize2 className="h-3.5 w-3.5" />
      </button>
      {open && <ImageViewer src={src} name={name} gallery={gallery} startIndex={index} onClose={() => setOpen(false)} />}
    </>
  );
}
