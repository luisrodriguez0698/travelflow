// Salud de una agencia (0-100) para el panel /admin: detecta a las que estan por
// irse para escribirles a tiempo. Sin dependencias de servidor (tiene pruebas).

export type HealthLevel = 'ok' | 'watch' | 'risk' | 'gone';

export interface HealthInput {
  now: Date;
  createdAt: Date;
  /** Ultima vez que alguien de la agencia inicio sesion (o, si no hay dato, su ultimo movimiento) */
  lastSeen: Date | null;
  /** Ventas registradas en los ultimos 30 dias */
  sales30: number;
  status: string | null;
  blocked: string | null;
  warning: string | null;
  trialEndsAt: Date | null;
}

export interface Health {
  score: number;
  level: HealthLevel;
  reasons: string[];
}

const DAY = 86_400_000;

export function tenantHealth(t: HealthInput): Health {
  if (t.status === 'CANCELED') return { score: 0, level: 'gone', reasons: ['Canceló su cuenta'] };
  let score = 100;
  const reasons: string[] = [];
  const ageDays = (t.now.getTime() - t.createdAt.getTime()) / DAY;

  const idle = t.lastSeen ? Math.floor((t.now.getTime() - t.lastSeen.getTime()) / DAY) : null;
  if (idle === null) {
    if (ageDays > 3) {
      score -= 35;
      reasons.push('Nunca ha usado el sistema');
    }
  } else if (idle >= 14) {
    score -= 35;
    reasons.push(`No entra hace ${idle} días`);
  } else if (idle >= 7) {
    score -= 15;
    reasons.push(`No entra hace ${idle} días`);
  }

  // Agencias nuevas (menos de 14 dias) aun no tienen por que vender
  if (t.sales30 === 0 && ageDays >= 14) {
    score -= 25;
    reasons.push('Sin ventas en 30 días');
  }

  if (t.blocked) {
    score -= 40;
    reasons.push(t.blocked === 'paused' ? 'Cuenta pausada' : 'Cuenta bloqueada');
  } else if (t.status === 'PAST_DUE' || t.warning) {
    score -= 25;
    reasons.push('Pago vencido o por vencer');
  }

  if (t.status === 'TRIAL' && t.trialEndsAt) {
    const left = (t.trialEndsAt.getTime() - t.now.getTime()) / DAY;
    if (left >= 0 && left <= 3 && t.sales30 === 0) {
      score -= 10;
      reasons.push('Su prueba termina y no ha vendido');
    }
  }

  score = Math.max(0, Math.min(100, score));
  return { score, level: score >= 80 ? 'ok' : score >= 50 ? 'watch' : 'risk', reasons };
}

export const HEALTH_LABELS: Record<HealthLevel, string> = { ok: 'Sana', watch: 'Vigilar', risk: 'En riesgo', gone: 'Se fue' };
