'use client';

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Eraser } from 'lucide-react';

export interface SignaturePadHandle {
  /** PNG en data URL, o null si no ha firmado */
  toDataUrl: () => string | null;
  clear: () => void;
}

/** Recuadro para firmar con el dedo o el mouse. Exporta un PNG pequeño (fondo transparente). */
export const SignaturePad = forwardRef<SignaturePadHandle, { onChange?: (signed: boolean) => void }>(function SignaturePad({ onChange }, ref) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [signed, setSigned] = useState(false);

  // Tamano real del lienzo = tamano en pantalla (nitido en celulares)
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const rect = c.getBoundingClientRect();
    c.width = rect.width * ratio;
    c.height = rect.height * ratio;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';
  }, []);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    last.current = point(e);
  };

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !last.current) return;
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    const p = point(e);
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
    if (!signed) {
      setSigned(true);
      onChange?.(true);
    }
  };

  const up = () => {
    drawing.current = false;
    last.current = null;
  };

  const clear = useCallback(() => {
    const c = canvas.current;
    c?.getContext('2d')?.clearRect(0, 0, c.width, c.height);
    setSigned(false);
    onChange?.(false);
  }, [onChange]);

  useImperativeHandle(ref, () => ({
    toDataUrl: () => {
      const c = canvas.current;
      if (!c || !signed) return null;
      // Copia reducida (max. 600 px de ancho) para que pese poco
      const scale = Math.min(1, 600 / c.width);
      const out = document.createElement('canvas');
      out.width = Math.round(c.width * scale);
      out.height = Math.round(c.height * scale);
      out.getContext('2d')?.drawImage(c, 0, 0, out.width, out.height);
      return out.toDataURL('image/png');
    },
    clear,
  }));

  return (
    <div className="relative">
      <canvas
        ref={canvas}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        className="h-36 w-full touch-none rounded-2xl border-2 border-dashed border-slate-300 bg-white"
        aria-label="Firma aquí"
      />
      {!signed && <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-400">Firma aquí con tu dedo</span>}
      {signed && (
        <button type="button" onClick={clear} className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-1 text-xs text-slate-500 shadow">
          <Eraser className="h-3.5 w-3.5" /> Borrar
        </button>
      )}
    </div>
  );
});
