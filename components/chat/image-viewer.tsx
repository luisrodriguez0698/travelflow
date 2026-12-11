'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, X, ZoomIn, ZoomOut } from 'lucide-react';

// Foto del chat en grande, encima de todo (como WhatsApp):
// doble toque / doble clic para acercar, pellizcar, rueda del mouse y arrastrar.
// Se cierra con la X, con Esc o tocando fuera de la foto.

const MIN = 1;
const MAX = 5;
const clamp = (s: number) => Math.min(MAX, Math.max(MIN, s));

type View = { s: number; x: number; y: number };

export function ImageViewer({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
  const [view, setView] = useState<View>({ s: 1, x: 0, y: 0 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const stageRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ dist: number; s: number; x: number; y: number; px: number; py: number } | null>(null);
  const moved = useRef(false);
  const lastTap = useRef(0);

  /** Punto de la pantalla respecto al centro (para acercar justo donde se toca). */
  const fromCenter = (cx: number, cy: number) => {
    const r = stageRef.current?.getBoundingClientRect();
    return r ? { x: cx - (r.left + r.width / 2), y: cy - (r.top + r.height / 2) } : { x: 0, y: 0 };
  };

  const zoomAt = useCallback((next: number, cx: number, cy: number) => {
    const cur = viewRef.current;
    const s = clamp(next);
    if (s === 1) return setView({ s: 1, x: 0, y: 0 });
    const c = fromCenter(cx, cy);
    setView({ s, x: c.x - ((c.x - cur.x) * s) / cur.s, y: c.y - ((c.y - cur.y) * s) / cur.s });
  }, []);

  // Esc para cerrar y la pagina de atras quieta
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  // Rueda del mouse (necesita listener no pasivo para no mover la pagina)
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(viewRef.current.s * (e.deltaY < 0 ? 1.2 : 1 / 1.2), e.clientX, e.clientY);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const onPointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    const cur = viewRef.current;
    moved.current = pts.length > 1 ? true : false;
    if (pts.length === 2) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      gesture.current = { dist, s: cur.s, x: cur.x, y: cur.y, px: (pts[0].x + pts[1].x) / 2, py: (pts[0].y + pts[1].y) / 2 };
    } else {
      gesture.current = { dist: 0, s: cur.s, x: cur.x, y: cur.y, px: e.clientX, py: e.clientY };
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId) || !gesture.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    const g = gesture.current;
    if (pts.length === 2 && g.dist > 0) {
      // Pellizcar
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const s = clamp((g.s * dist) / g.dist);
      const c = fromCenter(g.px, g.py);
      setView(s === 1 ? { s: 1, x: 0, y: 0 } : { s, x: c.x - ((c.x - g.x) * s) / g.s, y: c.y - ((c.y - g.y) * s) / g.s });
      moved.current = true;
    } else if (pts.length === 1) {
      const dx = e.clientX - g.px;
      const dy = e.clientY - g.py;
      if (Math.abs(dx) + Math.abs(dy) > 6) moved.current = true;
      // Arrastrar solo si esta acercada
      if (viewRef.current.s > 1) setView((v) => ({ ...v, x: g.x + dx, y: g.y + dy }));
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size > 0) {
      // Queda un dedo: sigue arrastrando desde donde esta
      const [p] = [...pointers.current.values()];
      const cur = viewRef.current;
      gesture.current = { dist: 0, s: cur.s, x: cur.x, y: cur.y, px: p.x, py: p.y };
      return;
    }
    gesture.current = null;
    if (moved.current) return;
    const now = Date.now();
    if (now - lastTap.current < 300) {
      // Doble toque / doble clic: acercar ahi o regresar
      lastTap.current = 0;
      if (viewRef.current.s > 1) setView({ s: 1, x: 0, y: 0 });
      else zoomAt(2.5, e.clientX, e.clientY);
      return;
    }
    lastTap.current = now;
    // Un toque fuera de la foto (sin zoom) cierra
    if ((e.target as HTMLElement).tagName !== 'IMG' && viewRef.current.s === 1) {
      const at = now;
      setTimeout(() => lastTap.current === at && onClose(), 280);
    }
  };

  const btn = 'rounded-full p-2 text-white/90 hover:bg-white/15';

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={name} className="fixed inset-0 z-[200] flex flex-col bg-black/95 animate-in fade-in">
      <div className="flex items-center gap-2 px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] text-white">
        <p className="min-w-0 flex-1 truncate text-sm font-medium">{name}</p>
        <button type="button" className={btn} aria-label="Alejar" onClick={() => zoomAt(view.s / 1.5, window.innerWidth / 2, window.innerHeight / 2)}>
          <ZoomOut className="h-5 w-5" />
        </button>
        <button type="button" className={btn} aria-label="Acercar" onClick={() => zoomAt(view.s * 1.5, window.innerWidth / 2, window.innerHeight / 2)}>
          <ZoomIn className="h-5 w-5" />
        </button>
        <a href={src} target="_blank" rel="noreferrer" className={btn} aria-label="Abrir original" title="Abrir original">
          <ExternalLink className="h-5 w-5" />
        </a>
        <button type="button" className={btn} aria-label="Cerrar" onClick={onClose}>
          <X className="h-5 w-5" />
        </button>
      </div>
      <div
        ref={stageRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="relative flex min-h-0 flex-1 select-none items-center justify-center overflow-hidden"
        style={{ touchAction: 'none', cursor: view.s > 1 ? 'grab' : 'zoom-in' }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={name}
          draggable={false}
          className="max-h-full max-w-full object-contain"
          style={{
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})`,
            transition: gesture.current ? 'none' : 'transform 0.18s ease-out',
          }}
        />
      </div>
      <p className="pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 text-center text-[11px] text-white/50">
        {view.s > 1 ? 'Arrastra para moverte · doble toque para regresar' : 'Doble toque o pellizca para acercar'}
      </p>
    </div>,
    document.body
  );
}
