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

function tone(ac: AudioContext, freq: number, start: number, length: number, volume: number) {
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(ac.destination);
  osc.start(start);
  osc.stop(start + length + 0.02);
}

/**
 * 'message': dos notas suaves (llego un mensaje).
 * 'soft': un toque discreto (llego en la conversacion que tienes abierta).
 * 'mention': tres notas (te mencionaron o te escribio soporte).
 */
export function playChatSound(kind: 'message' | 'soft' | 'mention' = 'message') {
  if (!chatSoundEnabled()) return;
  const now = Date.now();
  if (now - lastAt < 700) return; // varios mensajes juntos: un solo sonido
  lastAt = now;
  const ac = audio();
  if (!ac || ac.state !== 'running') return;
  const t = ac.currentTime;
  if (kind === 'soft') {
    tone(ac, 880, t, 0.12, 0.05);
  } else if (kind === 'mention') {
    tone(ac, 784, t, 0.16, 0.12);
    tone(ac, 988, t + 0.12, 0.16, 0.12);
    tone(ac, 1319, t + 0.24, 0.24, 0.1);
  } else {
    tone(ac, 660, t, 0.14, 0.1);
    tone(ac, 990, t + 0.1, 0.2, 0.09);
  }
}
