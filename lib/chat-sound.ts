'use client';

// Sonidos del chat, generados en el navegador (sin archivos de audio).
// Los navegadores solo dejan sonar despues de que la persona toco la pagina,
// asi que el audio se "despierta" con el primer toque o clic.

const STORAGE_KEY = 'tf-chat-sound';

let ctx: AudioContext | null = null;
let lastAt = 0;

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  return ctx;
}

if (typeof window !== 'undefined') {
  const wake = () => {
    void audio()?.resume().catch(() => undefined);
    window.removeEventListener('pointerdown', wake);
    window.removeEventListener('keydown', wake);
  };
  window.addEventListener('pointerdown', wake);
  window.addEventListener('keydown', wake);
}

export const chatSoundEnabled = () => {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
};

export function setChatSoundEnabled(on: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
  } catch {
    /* sin almacenamiento */
  }
}

/** Una nota corta y suave (con deslizamiento opcional de tono, tipo "burbuja"). */
function tone(
  ac: AudioContext,
  { freq, to, start, length, volume, wave = 'sine' }: { freq: number; to?: number; start: number; length: number; volume: number; wave?: OscillatorType }
) {
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, start);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, start + length * 0.6);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(ac.destination);
  osc.start(start);
  osc.stop(start + length + 0.03);
}

export type ChatSound = 'direct' | 'team' | 'mention' | 'support' | 'soft';

/**
 * Un sonido distinto para cada caso, todos cortos y a volumen bajo:
 * - direct:  "burbuja" que sube (te escribe un compañero, tipo Messenger)
 * - team:    gotita muy suave (mensaje en "Toda la agencia")
 * - mention: campanita de dos notas (te mencionaron con @)
 * - support: tres notas calidas (te respondio Soporte NIIX)
 * - soft:    un toque apenas audible (llego en el chat que ya tienes abierto)
 */
export function playChatSound(kind: ChatSound = 'direct') {
  if (!chatSoundEnabled()) return;
  const now = Date.now();
  if (now - lastAt < 700) return; // varios mensajes juntos: un solo sonido
  lastAt = now;
  const ac = audio();
  if (!ac || ac.state !== 'running') return;
  const t = ac.currentTime;
  switch (kind) {
    case 'direct':
      tone(ac, { freq: 520, to: 860, start: t, length: 0.16, volume: 0.07 });
      break;
    case 'team':
      tone(ac, { freq: 1180, to: 900, start: t, length: 0.12, volume: 0.04, wave: 'triangle' });
      break;
    case 'mention':
      tone(ac, { freq: 988, start: t, length: 0.22, volume: 0.06, wave: 'triangle' });
      tone(ac, { freq: 1319, start: t + 0.11, length: 0.3, volume: 0.055, wave: 'triangle' });
      break;
    case 'support':
      tone(ac, { freq: 523, start: t, length: 0.22, volume: 0.05 });
      tone(ac, { freq: 659, start: t + 0.1, length: 0.22, volume: 0.05 });
      tone(ac, { freq: 784, start: t + 0.2, length: 0.32, volume: 0.05 });
      break;
    default:
      tone(ac, { freq: 900, to: 760, start: t, length: 0.08, volume: 0.025 });
  }
}
