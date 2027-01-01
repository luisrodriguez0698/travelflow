'use client';

import { useEffect, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';
import { cn } from '@/lib/utils';

// Fuegos artificiales sobre la postal (año nuevo, aniversario, fiestas patrias).
// Canvas encima de la postal, sin eventos del mouse, y fuera del nodo que se
// exporta a imagen: la descarga sale limpia. Dura unos segundos y se detiene.
// Con "reducir movimiento" no se dibuja nada.

const COLORS = ['#fcd34d', '#f472b6', '#60a5fa', '#a78bfa', '#34d399', '#ffffff', '#fb923c'];

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  size: number;
}

interface Rocket {
  x: number;
  y: number;
  vy: number;
  targetY: number;
  color: string;
}

export function Fireworks({ className, duration = 5200, colors = COLORS }: { className?: string; duration?: number; colors?: string[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduce = useReducedMotion();

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || reduce) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { width: w, height: h } = canvas.getBoundingClientRect();
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.scale(dpr, dpr);

    const particles: Particle[] = [];
    const rockets: Rocket[] = [];
    const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];
    const start = performance.now();
    let lastLaunch = -1000;
    let frame = 0;

    const launch = () => {
      rockets.push({
        x: w * (0.18 + Math.random() * 0.64),
        y: h + 4,
        vy: -(6 + Math.random() * 2.5),
        targetY: h * (0.12 + Math.random() * 0.3),
        color: pick(colors),
      });
    };

    const explode = (x: number, y: number, color: string) => {
      const count = 56 + Math.floor(Math.random() * 20);
      const second = pick(colors);
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.2;
        const speed = 1.8 + Math.random() * 3;
        particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0,
          max: 55 + Math.random() * 30,
          color: i % 4 === 0 ? second : color,
          size: 2 + Math.random() * 1.8,
        });
      }
    };

    const tick = (now: number) => {
      const elapsed = now - start;
      if (elapsed < duration && now - lastLaunch > 420 + Math.random() * 380) {
        launch();
        lastLaunch = now;
      }
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';

      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.y += r.vy;
        r.vy *= 0.985;
        ctx.fillStyle = r.color;
        ctx.globalAlpha = 0.9;
        ctx.fillRect(r.x - 1, r.y, 2, 7);
        if (r.y <= r.targetY) {
          explode(r.x, r.y, r.color);
          rockets.splice(i, 1);
        }
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life++;
        p.vx *= 0.97;
        p.vy = p.vy * 0.97 + 0.05; // gravedad
        p.x += p.vx;
        p.y += p.vy;
        const t = p.life / p.max;
        if (t >= 1) {
          particles.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = (1 - t) * (Math.random() > 0.08 ? 1 : 0.3); // destello
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 - t * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';

      if (elapsed < duration || rockets.length || particles.length) frame = requestAnimationFrame(tick);
      else ctx.clearRect(0, 0, w, h);
    };

    // Primera salva: tres cohetes juntos para que se note desde el primer instante
    launch();
    const timers = [setTimeout(launch, 120), setTimeout(launch, 240)];
    lastLaunch = performance.now() + 300;
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
    };
  }, [reduce, duration, colors]);

  if (reduce) return null;
  return <canvas ref={ref} aria-hidden className={cn('pointer-events-none absolute inset-0 h-full w-full', className)} />;
}
