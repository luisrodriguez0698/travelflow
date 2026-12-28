'use client';

import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

// Nieve acumulada encima de una tarjeta (estilo "montoncito" de nieve):
// - Crece poco a poco hasta un limite (como si estuviera nevando).
// - Al pasar el mouse se va limpiando y suelta particulas de nieve.
// - Se puede agarrar una bolita (clic sostenido sobre la nieve) y lanzarla.
// Es un canvas ligero: solo dibuja cuando algo cambia (crece, se limpia o hay
// particulas); quieta no gasta nada. Nunca bloquea clics (pointer-events: none).

const ABOVE = 64; // espacio sobre la tarjeta (montones y particulas)
const BELOW = 40; // espacio sobre la tarjeta para que las particulas caigan encima
const OVERLAP = 6; // la nieve tapa un poquito el borde de la tarjeta
const COL = 3; // ancho de cada columna de nieve (px)
const GROW_PER_SEC = 0.22; // px por segundo al volver a acumularse
const REGROW_DELAY = 4000; // espera tras limpiar antes de volver a crecer
const MAX_PARTICLES = 260;

type Particle = { x: number; y: number; vx: number; vy: number; life: number; max: number; r: number };
type Ball = { x: number; y: number; vx: number; vy: number; held: boolean; born: number };

/**
 * Forma de la nieve (en pixeles, para que se vea igual en tarjetas anchas o angostas):
 * una capa con ondas largas y suaves mas algunos montoncitos redondos.
 */
function makeProfile(seed: number, max: number) {
  let s = seed;
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const waves = [
    { len: 420 + rand() * 260, a: max * 0.16 },
    { len: 170 + rand() * 90, a: max * 0.1 },
    { len: 70 + rand() * 30, a: max * 0.05 },
  ].map((w) => ({ ...w, p: rand() * Math.PI * 2 }));
  const mounds = Array.from({ length: 6 }, () => ({ c: rand(), w: 26 + rand() * 60, a: max * (0.22 + rand() * 0.38) }));
  return (x: number, width: number) => {
    let h = max * 0.58;
    for (const w of waves) h += Math.sin((x / w.len) * Math.PI * 2 + w.p) * w.a;
    // Un montoncito por cada ~320px de ancho
    const count = Math.max(1, Math.min(mounds.length, Math.round(width / 320)));
    for (let i = 0; i < count; i++) {
      const m = mounds[i];
      const cx = ((i + 0.15 + m.c * 0.7) / count) * width;
      h += m.a * Math.exp(-((x - cx) ** 2) / (2 * m.w * m.w));
    }
    // Puntas redondeadas: se adelgaza en las orillas
    const edge = Math.min(x, width - x) / 16;
    if (edge < 1) h *= 0.3 + 0.7 * Math.sin((Math.max(0, edge) * Math.PI) / 2);
    return Math.max(2.5, Math.min(max * 1.35, h));
  };
}

export function SnowDrift({ className, max = 16, radius = 12 }: { className?: string; max?: number; radius?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const profile = makeProfile(Math.floor(Math.random() * 1e9) + 1, max);

    let w = 0;
    let dpr = 1;
    let target: number[] = [];
    let h: number[] = [];
    let lastTouch = 0;
    let particles: Particle[] = [];
    let ball: Ball | null = null;
    let raf = 0;
    let visible = true;
    const base = ABOVE + OVERLAP; // linea donde se apoya la nieve (borde de la tarjeta + traslape)
    const R = radius;
    /** Donde se apoya la nieve: sigue la esquina redondeada de la tarjeta (ahi "escurre"). */
    const bottomAt = (x: number) => {
      const dx = x < R ? R - x : x > w - R ? x - (w - R) : 0;
      return base + (dx ? R - Math.sqrt(Math.max(0, R * R - dx * dx)) : 0);
    };

    // Textura granulada (una sola vez) para que no se vea plana
    const grain = document.createElement('canvas');
    grain.width = grain.height = 64;
    const g = grain.getContext('2d')!;
    for (let i = 0; i < 520; i++) {
      g.fillStyle = `rgba(100,116,139,${0.04 + Math.random() * 0.07})`;
      g.fillRect(Math.random() * 64, Math.random() * 64, 1, 1);
    }
    const grainPattern = ctx.createPattern(grain, 'repeat');

    // Lienzo de toda la pantalla solo mientras vuela una bolita
    let sky: HTMLCanvasElement | null = null;
    const skyCtx = () => {
      if (!sky) {
        sky = document.createElement('canvas');
        sky.setAttribute('aria-hidden', 'true');
        Object.assign(sky.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: '60' });
        document.body.appendChild(sky);
      }
      const r = window.devicePixelRatio || 1;
      if (sky.width !== Math.round(innerWidth * r)) {
        sky.width = Math.round(innerWidth * r);
        sky.height = Math.round(innerHeight * r);
      }
      const c = sky.getContext('2d')!;
      c.setTransform(r, 0, 0, r, 0, 0);
      return c;
    };
    let splats: Particle[] = [];

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width) return;
      dpr = window.devicePixelRatio || 1;
      w = rect.width;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round((ABOVE + BELOW) * dpr);
      const n = Math.max(2, Math.ceil(w / COL) + 1);
      const prev = h;
      target = Array.from({ length: n }, (_, i) => profile((i / (n - 1)) * w, w));
      // Al cambiar de tamaño conserva la proporcion de lo acumulado
      h = target.map((t, i) => {
        if (!prev.length) return reduce ? t : t * 0.55;
        const old = prev[Math.min(prev.length - 1, Math.round((i / (n - 1)) * (prev.length - 1)))];
        return Math.min(t, old);
      });
      draw();
    };

    const isDark = () => document.documentElement.classList.contains('dark');

    const draw = () => {
      if (!w) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, ABOVE + BELOW);
      const n = h.length;
      const x = (i: number) => (i / (n - 1)) * w;
      const y = (i: number) => bottomAt(x(i)) - h[i];

      // Contorno suave de la nieve
      ctx.beginPath();
      ctx.moveTo(0, bottomAt(0));
      ctx.lineTo(0, y(0));
      for (let i = 1; i < n; i++) {
        const mx = (x(i - 1) + x(i)) / 2;
        const my = (y(i - 1) + y(i)) / 2;
        ctx.quadraticCurveTo(x(i - 1), y(i - 1), mx, my);
      }
      ctx.lineTo(w, y(n - 1));
      // Base: recta sobre la tarjeta y curva en las esquinas
      for (let px = w; px >= 0; px -= 2) ctx.lineTo(px, bottomAt(px));
      ctx.closePath();

      const dark = isDark();
      const grad = ctx.createLinearGradient(0, base - max * 1.4, 0, base);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.55, dark ? '#eef2f7' : '#f6f8fb');
      grad.addColorStop(1, dark ? '#c9d3df' : '#dbe3ec');
      ctx.save();
      ctx.shadowColor = dark ? 'rgba(0,0,0,0.45)' : 'rgba(15,23,42,0.18)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
      if (grainPattern) {
        ctx.save();
        ctx.clip();
        ctx.fillStyle = grainPattern;
        ctx.fillRect(0, 0, w, base + R + 2);
        // Sombra azulada en la parte de abajo (volumen)
        const shade = ctx.createLinearGradient(0, base - 6, 0, base);
        shade.addColorStop(0, 'rgba(148,163,184,0)');
        shade.addColorStop(1, 'rgba(148,163,184,0.35)');
        ctx.fillStyle = shade;
        ctx.fillRect(0, base - 6, w, 6);
        ctx.restore();
      }
      // Brillo en la cresta
      ctx.beginPath();
      for (let i = 0; i < n; i++) (i ? ctx.lineTo : ctx.moveTo).call(ctx, x(i), y(i) + 1);
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 1;
      ctx.stroke();
      if (!dark) {
        // En tema claro, una orilla sutil para que se distinga del fondo blanco
        ctx.beginPath();
        for (let i = 0; i < n; i++) (i ? ctx.lineTo : ctx.moveTo).call(ctx, x(i), y(i));
        ctx.strokeStyle = 'rgba(148,163,184,0.55)';
        ctx.stroke();
      }

      // Particulas que se desprenden
      for (const p of particles) {
        ctx.globalAlpha = Math.max(0, 1 - p.life / p.max);
        ctx.fillStyle = dark ? '#f8fafc' : '#e2e8f0';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const stepParticles = (list: Particle[]) => {
      for (const p of list) {
        p.vy += 0.12;
        p.vx *= 0.985;
        p.x += p.vx;
        p.y += p.vy;
        p.life++;
      }
      return list.filter((p) => p.life < p.max);
    };

    const drawSky = () => {
      if (!ball && !splats.length) {
        sky?.remove();
        sky = null;
        return;
      }
      const c = skyCtx();
      c.clearRect(0, 0, innerWidth, innerHeight);
      if (ball) {
        const grd = c.createRadialGradient(ball.x - 2, ball.y - 3, 1, ball.x, ball.y, 8);
        grd.addColorStop(0, '#ffffff');
        grd.addColorStop(1, '#cbd5e1');
        c.fillStyle = grd;
        c.shadowColor = 'rgba(15,23,42,0.3)';
        c.shadowBlur = 6;
        c.beginPath();
        c.arc(ball.x, ball.y, 7.5, 0, Math.PI * 2);
        c.fill();
        c.shadowBlur = 0;
      }
      for (const p of splats) {
        c.globalAlpha = Math.max(0, 1 - p.life / p.max);
        c.fillStyle = '#f1f5f9';
        c.beginPath();
        c.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        c.fill();
      }
      c.globalAlpha = 1;
    };

    const splat = (x: number, y: number, vx: number) => {
      for (let i = 0; i < 26; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = 1 + Math.random() * 4;
        splats.push({ x, y, vx: Math.cos(a) * s + vx * 0.15, vy: Math.sin(a) * s - 2, life: 0, max: 40 + Math.random() * 30, r: 1 + Math.random() * 2.2 });
      }
    };

    const tick = () => {
      raf = 0;
      particles = stepParticles(particles);
      splats = stepParticles(splats);
      if (ball && !ball.held) {
        ball.vy += 0.38;
        ball.x += ball.vx;
        ball.y += ball.vy;
        const out = ball.y > innerHeight - 6 || ball.x < -20 || ball.x > innerWidth + 20 || performance.now() - ball.born > 3500;
        if (out) {
          splat(Math.max(0, Math.min(innerWidth, ball.x)), Math.min(innerHeight - 6, ball.y), ball.vx);
          ball = null;
        }
      }
      draw();
      drawSky();
      if (particles.length || splats.length || ball) loop();
    };
    const loop = () => {
      if (!raf && visible) raf = requestAnimationFrame(tick);
    };

    // Acumulacion: crece despacio hasta su limite (sin animar nada mientras tanto)
    const grow = setInterval(() => {
      if (reduce || !visible || document.hidden || performance.now() - lastTouch < REGROW_DELAY) return;
      let changed = false;
      for (let i = 0; i < h.length; i++) {
        if (h[i] < target[i]) {
          h[i] = Math.min(target[i], h[i] + GROW_PER_SEC * 0.25 * (0.7 + ((i * 7919) % 10) / 16));
          changed = true;
        }
      }
      if (changed && !raf) draw();
    }, 250);

    // Pasar el mouse limpia la nieve (y suelta particulas)
    let lastX = 0;
    let lastY = 0;
    let history: { x: number; y: number; t: number }[] = [];
    const sweep = (lx: number, ly: number, vx: number, strength: number, radius: number) => {
      const n = h.length;
      const center = Math.round((lx / w) * (n - 1));
      const span = Math.ceil(radius / COL);
      let removed = 0;
      for (let j = Math.max(0, center - span); j <= Math.min(n - 1, center + span); j++) {
        const bottom = bottomAt((j / (n - 1)) * w);
        const top = bottom - h[j];
        if (ly < top - 14 || ly > bottom + 4) continue; // solo si toca la nieve
        const d = Math.abs(j - center) / (span || 1);
        const cut = Math.min(h[j], strength * (1 - d * d));
        if (cut <= 0) continue;
        h[j] -= cut;
        removed += cut;
        if (!reduce && particles.length < MAX_PARTICLES && Math.random() < cut / 1.2) {
          particles.push({
            x: (j / (n - 1)) * w + (Math.random() - 0.5) * 3,
            y: top + Math.random() * 3,
            vx: vx * 0.25 + (Math.random() - 0.5) * 1.6,
            vy: -1 - Math.random() * 2.2,
            life: 0,
            max: 45 + Math.random() * 35,
            r: 0.8 + Math.random() * 1.7,
          });
        }
      }
      if (removed > 0) {
        lastTouch = performance.now();
        if (reduce) draw();
        else loop();
      }
      return removed;
    };

    const onMove = (e: PointerEvent) => {
      if (ball?.held) {
        history.push({ x: e.clientX, y: e.clientY, t: performance.now() });
        history = history.filter((p) => performance.now() - p.t < 90);
        ball.x = e.clientX;
        ball.y = e.clientY;
        loop();
        return;
      }
      if (e.pointerType === 'touch') return;
      const rect = canvas.getBoundingClientRect();
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      const vx = e.clientX - lastX;
      const speed = Math.hypot(vx, e.clientY - lastY);
      lastX = e.clientX;
      lastY = e.clientY;
      if (lx < -10 || lx > w + 10 || ly < 0 || ly > base + R + 6) return;
      sweep(lx, ly, vx, Math.min(7, 1.8 + speed * 0.3), 18);
    };

    // Clic sostenido sobre la nieve: forma una bolita; al soltar sale volando
    const onDown = (e: PointerEvent) => {
      if (reduce || e.button !== 0) return;
      const rect = canvas.getBoundingClientRect();
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      if (lx < 0 || lx > w || ly > bottomAt(lx) + 2) return;
      const j = Math.round((lx / w) * (h.length - 1));
      if (ly < bottomAt(lx) - h[j] - 6) return; // no toco la nieve
      if (e.pointerType === 'touch') {
        sweep(lx, ly, 0, 6, 14); // en el celular, un toque solo la desmorona
        return;
      }
      if (sweep(lx, ly, 0, 7, 12) < 3) return; // muy poca nieve para una bola
      ball = { x: e.clientX, y: e.clientY, vx: 0, vy: 0, held: true, born: performance.now() };
      history = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
      document.body.style.userSelect = 'none';
      loop();
    };
    const onUp = () => {
      if (!ball?.held) return;
      document.body.style.userSelect = '';
      const first = history[0];
      const last = history[history.length - 1];
      const dt = Math.max(16, (last?.t ?? 0) - (first?.t ?? 0));
      ball.vx = Math.max(-28, Math.min(28, ((last.x - first.x) / dt) * 16));
      ball.vy = Math.max(-28, Math.min(20, ((last.y - first.y) / dt) * 16));
      // Sin arrastrar: la suelta con un saltito
      if (Math.hypot(ball.vx, ball.vy) < 2) {
        ball.vx = (Math.random() - 0.5) * 6;
        ball.vy = -7;
      }
      ball.held = false;
      ball.born = performance.now();
      loop();
    };

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const io = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? true;
      if (visible) draw();
    });
    io.observe(canvas);
    const themeObserver = new MutationObserver(() => draw());
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    resize();

    return () => {
      clearInterval(grow);
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      themeObserver.disconnect();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.body.style.userSelect = '';
      sky?.remove();
    };
  }, [max, radius]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className={cn('pointer-events-none absolute inset-x-0 z-10 w-full', className)}
      style={{ top: -ABOVE, height: ABOVE + BELOW }}
    />
  );
}
