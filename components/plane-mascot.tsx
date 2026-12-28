'use client';

import { useId } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useSeason } from '@/components/seasonal';
import { SEASONS, type SeasonId } from '@/lib/seasonal';

/** Trucos de Pilo (se ven una vez): guiña el ojo, da una voltereta o saca su laptop. */
export type PiloTrick = 'wink' | 'roll' | 'laptop';
export const PILO_TRICKS: PiloTrick[] = ['wink', 'roll', 'laptop'];
/** Cuanto dura cada truco (ms), para saber cuando termina. */
export const PILO_TRICK_MS: Record<PiloTrick, number> = { wink: 900, roll: 1100, laptop: 2800 };

/**
 * "Pilo", la mascota de NIIX: un avioncito con la marca (azul-cyan).
 * mood: idle (flota), wave (agita el ala para saludar), happy (salta contento).
 * trick + trickKey: hace un truco una vez (cambia trickKey para repetirlo).
 * En temporada se viste solo (gorro navideño, cempasúchil…), salvo seasonal={false}.
 * costume fuerza un atuendo (p. ej. el gorro de fiesta del aniversario de la agencia).
 */
export function PlaneMascot({
  size = 32,
  mood = 'idle',
  className,
  seasonal = true,
  trick = null,
  trickKey = 0,
  costume,
}: {
  size?: number;
  mood?: 'idle' | 'wave' | 'happy';
  className?: string;
  seasonal?: boolean;
  trick?: PiloTrick | null;
  trickKey?: number;
  costume?: SeasonId | null;
}) {
  const id = useId().replace(/:/g, '');
  const reduce = useReducedMotion();
  const still = !!reduce;
  const season = useSeason();
  const outfit = costume ? SEASONS[costume] : seasonal ? season : null;
  const doing = still ? null : trick;

  return (
    <motion.svg
      viewBox="0 0 72 52"
      width={size}
      height={(size * 52) / 72}
      className={className}
      aria-hidden
      animate={still ? undefined : mood === 'happy' ? { y: [0, -6, 0, -3, 0], rotate: [0, -6, 0, 4, 0] } : { y: [0, -2.5, 0], rotate: [0, -2, 0] }}
      transition={{ duration: mood === 'happy' ? 0.9 : 3, repeat: Infinity, ease: 'easeInOut' }}
    >
      <defs>
        <linearGradient id={`${id}-body`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#3b82f6" />
          <stop offset="100%" stopColor="#06b6d4" />
        </linearGradient>
        <linearGradient id={`${id}-wing`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2563eb" />
          <stop offset="100%" stopColor="#1d4ed8" />
        </linearGradient>
      </defs>

      <motion.g
        key={`trick-${trickKey}`}
        style={{ originX: '36px', originY: '26px' }}
        animate={doing === 'roll' ? { rotate: [0, -20, -360], y: [0, -5, 0], scale: [1, 0.92, 1] } : doing === 'laptop' ? { y: [0, -2, -2, 0] } : undefined}
        transition={doing === 'roll' ? { duration: 1.05, ease: [0.45, 0, 0.2, 1] } : { duration: 2.8, times: [0, 0.12, 0.88, 1] }}
      >
        {/* Estelas de viento */}
        {!still &&
          [14, 26, 36].map((y, i) => (
            <motion.line
              key={y}
              x1="2"
              x2="10"
              y1={y}
              y2={y}
              stroke="#06b6d4"
              strokeWidth="2"
              strokeLinecap="round"
              animate={{ x: [0, -4, 0], opacity: [0, 0.7, 0] }}
              transition={{ duration: 1.4, repeat: Infinity, delay: i * 0.3 }}
            />
          ))}

        {/* Cola */}
        <path d="M14 22 L9 8 Q9 6 11 6.5 L19 9 L24 21 Z" fill={`url(#${id}-wing)`} />

        {/* Ala trasera */}
        <path d="M30 27 L22 40 Q21.5 42 23.5 42 L29 42 L40 30 Z" fill="#1e40af" opacity="0.55" />

        {/* Cuerpo */}
        <ellipse cx="36" cy="25" rx="24" ry="12" fill={`url(#${id}-body)`} />
        <ellipse cx="38" cy="30" rx="17" ry="5" fill="#ffffff" opacity="0.28" />
        <ellipse cx="34" cy="18" rx="13" ry="3" fill="#ffffff" opacity="0.22" />

        {/* Ala delantera (saluda) */}
        <motion.path
          d="M32 28 L25 44 Q24.6 46 26.6 46 L32 46 L43 31 Z"
          fill={`url(#${id}-wing)`}
          style={{ originX: '40px', originY: '30px' }}
          animate={!still && mood === 'wave' ? { rotate: [0, -22, 0, -22, 0] } : { rotate: 0 }}
          transition={{ duration: 1.2, repeat: mood === 'wave' ? Infinity : 0, repeatDelay: 0.8 }}
        />

        {/* Ojos (parpadean; en el guiño el derecho se cierra como "^") */}
        <motion.g
          style={{ originY: '21px' }}
          animate={still ? undefined : { scaleY: [1, 1, 0.1, 1, 1] }}
          transition={{ duration: 4, repeat: Infinity, times: [0, 0.9, 0.93, 0.96, 1] }}
        >
          <ellipse cx="46" cy="21" rx="3.4" ry="4" fill="#ffffff" />
          <motion.g
            animate={doing === 'laptop' ? { x: [0, 0.6, 0.6, 0], y: [0, 1.3, 1.3, 0] } : undefined}
            transition={{ duration: 2.8, times: [0, 0.15, 0.85, 1] }}
          >
            <circle cx="47" cy="21.6" r="1.8" fill="#0f172a" />
            <circle cx="47.6" cy="20.8" r="0.6" fill="#ffffff" />
          </motion.g>
          <motion.g
            style={{ originY: '21px' }}
            animate={doing === 'wink' ? { scaleY: [1, 0.08, 0.08, 1] } : undefined}
            transition={{ duration: 0.85, times: [0, 0.2, 0.75, 1] }}
          >
            <ellipse cx="54" cy="21" rx="3" ry="3.6" fill="#ffffff" />
            <motion.g
              animate={doing === 'laptop' ? { x: [0, 0.6, 0.6, 0], y: [0, 1.3, 1.3, 0] } : undefined}
              transition={{ duration: 2.8, times: [0, 0.15, 0.85, 1] }}
            >
              <circle cx="54.6" cy="21.6" r="1.6" fill="#0f172a" />
              <circle cx="55.1" cy="20.8" r="0.5" fill="#ffffff" />
            </motion.g>
          </motion.g>
        </motion.g>
        {doing === 'wink' && (
          <motion.path
            d="M51.2 21.4 Q54 18.6 56.8 21.4"
            stroke="#0f172a"
            strokeWidth="1.4"
            strokeLinecap="round"
            fill="none"
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 1, 1, 0] }}
            transition={{ duration: 0.85, times: [0, 0.2, 0.75, 1] }}
          />
        )}

        {/* Mejillas y sonrisa */}
        <circle cx="43" cy="27" r="1.8" fill="#f472b6" opacity="0.55" />
        <circle cx="57" cy="26.5" r="1.5" fill="#f472b6" opacity="0.55" />
        <path
          d={mood === 'happy' || doing === 'wink' ? 'M47 27 Q50.5 31.5 54 27' : 'M47.5 27.5 Q50.5 30 53.5 27.5'}
          stroke="#0f172a"
          strokeWidth="1.5"
          strokeLinecap="round"
          fill="none"
        />

        {/* Helice que gira */}
        <rect x="59.5" y="22" width="3" height="6" rx="1.5" fill="#1e40af" />
        <motion.ellipse
          cx="63.5"
          cy="25"
          rx="1.6"
          ry="9"
          fill="#94a3b8"
          opacity="0.75"
          style={{ originY: '25px' }}
          animate={still ? undefined : { scaleY: [1, 0.15, 1] }}
          transition={{ duration: 0.18, repeat: Infinity, ease: 'linear' }}
        />

        {doing === 'laptop' && <PiloLaptop />}
        {outfit && (
          <>
            <title>{outfit.greeting}</title>
            <SeasonOutfit season={outfit.id} still={still} />
          </>
        )}
      </motion.g>
    </motion.svg>
  );
}

/** La laptop que Pilo saca: sube, teclea (la pantalla escribe renglones) y la guarda. */
function PiloLaptop() {
  return (
    <motion.g
      initial={{ y: 18, opacity: 0 }}
      animate={{ y: [18, 0, 0, 18], opacity: [0, 1, 1, 0] }}
      transition={{ duration: 2.8, times: [0, 0.16, 0.84, 1], ease: 'easeOut' }}
    >
      {/* Pantalla (vista por detras, inclinada hacia Pilo) */}
      <rect x="40.5" y="31" width="17" height="11.5" rx="1.6" fill="#334155" />
      <rect x="41.8" y="32.3" width="14.4" height="8.9" rx="0.8" fill="#0f172a" />
      {/* Renglones que se van escribiendo */}
      {[0, 1, 2].map((i) => (
        <motion.rect
          key={i}
          x="43"
          y={33.8 + i * 2.4}
          height="1.1"
          rx="0.55"
          fill={i === 1 ? '#22d3ee' : '#60a5fa'}
          initial={{ width: 0 }}
          animate={{ width: [0, 0, 8 + (i % 2) * 3, 8 + (i % 2) * 3] }}
          transition={{ duration: 2.8, times: [0, 0.22 + i * 0.14, 0.4 + i * 0.14, 1] }}
        />
      ))}
      {/* Logo brillante atras */}
      <circle cx="49" cy="36.8" r="0.7" fill="#38bdf8" opacity="0.5" />
      {/* Teclado */}
      <path d="M37.5 42.5 L60.5 42.5 L62.5 45.6 Q62.6 46.4 61.8 46.4 L36.2 46.4 Q35.4 46.4 35.5 45.6 Z" fill="#94a3b8" />
      <rect x="45" y="44.8" width="8" height="0.9" rx="0.45" fill="#64748b" />
    </motion.g>
  );
}

/** Lo que Pilo se pone en cada temporada (dibujado sobre su cabeza, en el viewBox 72×52). */
function SeasonOutfit({ season, still }: { season: SeasonId; still: boolean }) {
  switch (season) {
    case 'navidad':
      // Gorro de Santa caido hacia la cola
      return (
        <g>
          <path d="M42 14 Q43.5 6 37 3.2 Q47 2.5 57.5 13 Z" fill="#dc2626" />
          <path d="M44 13 Q45 8 41 5" stroke="#ffffff" strokeOpacity="0.25" strokeWidth="1.2" fill="none" strokeLinecap="round" />
          <rect x="40" y="12" width="19.5" height="3.8" rx="1.9" fill="#ffffff" transform="rotate(-4 49.75 13.9)" />
          <circle cx="37" cy="3.6" r="2.5" fill="#ffffff" />
        </g>
      );
    case 'anio-nuevo':
      // Gorro de fiesta dorado
      return (
        <g>
          <path d="M44 14.5 L50.5 1.8 L57 14 Z" fill="#fbbf24" />
          <path d="M46.2 10.5 L54.6 10.2 M48.2 6.4 L52.8 6.2" stroke="#b45309" strokeWidth="1.1" strokeLinecap="round" />
          <circle cx="50.5" cy="2" r="1.8" fill="#a78bfa" />
        </g>
      );
    case 'amor':
      // Corazon que late junto a Pilo
      return (
        <motion.path
          d="M63 12 C56.5 8 58.5 2.2 63 5.4 C67.5 2.2 69.5 8 63 12 Z"
          fill="#f43f5e"
          style={{ originX: '63px', originY: '8px' }}
          animate={still ? undefined : { scale: [1, 1.18, 1] }}
          transition={{ duration: 1, repeat: Infinity, ease: 'easeInOut' }}
        />
      );
    case 'madres':
      // Flor rosa sobre la cabeza
      return (
        <g>
          {[0, 72, 144, 216, 288].map((a) => (
            <circle key={a} cx={50 + 3.3 * Math.cos((a * Math.PI) / 180)} cy={10 + 3.3 * Math.sin((a * Math.PI) / 180)} r="2.8" fill="#f472b6" />
          ))}
          <circle cx="50" cy="10" r="2.1" fill="#fde047" />
        </g>
      );
    case 'patrias':
      // Banderita de México en la cola
      return (
        <g>
          <line x1="12" y1="9" x2="12" y2="0.6" stroke="#475569" strokeWidth="0.9" strokeLinecap="round" />
          <rect x="12.4" y="0.8" width="4.2" height="7.4" fill="#16a34a" />
          <rect x="16.6" y="0.8" width="4.2" height="7.4" fill="#f8fafc" />
          <rect x="20.8" y="0.8" width="4.2" height="7.4" fill="#dc2626" />
          <circle cx="18.7" cy="4.5" r="1.1" fill="#a16207" />
        </g>
      );
    case 'muertos':
      // Flor de cempasuchil sobre la cabeza
      return (
        <g>
          {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
            <circle
              key={a}
              cx={50 + 3.8 * Math.cos((a * Math.PI) / 180)}
              cy={9.5 + 3.8 * Math.sin((a * Math.PI) / 180)}
              r="2.6"
              fill={a % 90 === 0 ? '#f97316' : '#fb923c'}
            />
          ))}
          <circle cx="50" cy="9.5" r="2.8" fill="#ea580c" />
          <circle cx="50" cy="9.5" r="1.3" fill="#facc15" />
        </g>
      );
    case 'aniversario':
      // Gorro de fiesta a rayas con pompon y un globo amarrado a la cola
      return (
        <g>
          <path d="M44 14.5 L50.5 1.8 L57 14 Z" fill="#ec4899" />
          <path d="M45.6 11.4 L55.4 11.2 M47.4 7.8 L53.6 7.6 M49.2 4.4 L51.8 4.3" stroke="#fde047" strokeWidth="1.3" strokeLinecap="round" />
          <circle cx="50.5" cy="2" r="2" fill="#38bdf8" />
          <motion.g
            style={{ originX: '12px', originY: '14px' }}
            animate={still ? undefined : { rotate: [-6, 6, -6] }}
            transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
          >
            <path d="M12 14 Q10 10 11.5 7.5" stroke="#64748b" strokeWidth="0.6" fill="none" />
            <ellipse cx="11.5" cy="4.2" rx="3" ry="3.6" fill="#f59e0b" />
            <path d="M11 8 L12 8 L11.5 7.2 Z" fill="#d97706" />
            <ellipse cx="10.4" cy="3" rx="0.8" ry="1.1" fill="#ffffff" opacity="0.6" />
          </motion.g>
        </g>
      );
  }
}
