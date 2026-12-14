// Calculos de las metricas de la bandeja (sin base de datos: se prueban solos).

export interface MetricMessage {
  conversationId: string;
  direction: string; // IN | OUT | NOTE
  sender: string; // CONTACT | USER | AUTO | AI
  userId: string | null;
  createdAt: Date;
}

export interface ResponseSample {
  conversationId: string;
  userId: string | null;
  /** cuando el cliente empezo a esperar */
  waitingSince: Date;
  /** minutos hasta que una persona contesto */
  minutes: number;
}

/**
 * Tiempo de respuesta: desde el primer mensaje del cliente que quedo sin contestar
 * hasta la siguiente respuesta de una PERSONA. Las respuestas automaticas y las
 * notas internas no cuentan (el cliente sigue esperando a alguien).
 * Los mensajes deben venir ordenados por conversacion y fecha.
 */
export function responseSamples(messages: MetricMessage[]): ResponseSample[] {
  const out: ResponseSample[] = [];
  let conv: string | null = null;
  let waiting: Date | null = null;
  for (const m of messages) {
    if (m.conversationId !== conv) {
      conv = m.conversationId;
      waiting = null;
    }
    if (m.direction === 'IN') {
      waiting ??= m.createdAt;
    } else if (m.direction === 'OUT' && m.sender === 'USER' && waiting) {
      out.push({ conversationId: m.conversationId, userId: m.userId, waitingSince: waiting, minutes: Math.max(0, (m.createdAt.getTime() - waiting.getTime()) / 60_000) });
      waiting = null;
    }
  }
  return out;
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Porcentaje que cambia de un periodo al otro (null si no hay base para comparar). */
export function delta(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

/** "8 min", "1 h 20 min", "2 d" */
export function durationLabel(minutes: number | null): string {
  if (minutes === null) return '—';
  if (minutes < 1) return '< 1 min';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  if (minutes < 24 * 60) {
    const h = Math.floor(minutes / 60);
    const m = Math.round(minutes % 60);
    return m ? `${h} h ${m} min` : `${h} h`;
  }
  return `${Math.round(minutes / (24 * 60))} d`;
}
