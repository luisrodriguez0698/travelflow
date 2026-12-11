// Apartados del resumen por correo (sin dependencias de servidor: los usa la pantalla).

export const DIGEST_SECTIONS = [
  { key: 'ventas', label: 'Ventas cerradas', hint: 'Cuántas ventas y por cuánto', module: 'ventas' },
  { key: 'cobros', label: 'Cobros recibidos', hint: 'Anticipos y abonos que entraron', module: 'ventas' },
  { key: 'por_cobrar', label: 'Pagos vencidos', hint: 'Lo que los clientes deben y ya se pasó', module: 'ventas' },
  { key: 'salidas', label: 'Próximas salidas', hint: 'Viajes de los siguientes 14 días', module: 'ventas' },
  { key: 'proveedores', label: 'Fechas límite con proveedores', hint: 'Pagos a proveedores de los siguientes 14 días', module: 'proveedores' },
  { key: 'cotizaciones', label: 'Cotizaciones', hint: 'Enviadas y aceptadas', module: 'cotizaciones' },
  { key: 'prospectos', label: 'Prospectos nuevos', hint: 'Personas interesadas que llegaron', module: 'prospectos' },
  { key: 'bancos', label: 'Saldo en cuentas', hint: 'Total disponible en bancos', module: 'bancos' },
] as const;

export type DigestSectionKey = (typeof DIGEST_SECTIONS)[number]['key'];
export const DIGEST_SECTION_KEYS = DIGEST_SECTIONS.map((s) => s.key) as DigestSectionKey[];
export const DEFAULT_DIGEST_SECTIONS: DigestSectionKey[] = ['ventas', 'cobros', 'por_cobrar', 'salidas', 'proveedores'];
export const DIGEST_AUDIENCES = ['ADMINS', 'ALL', 'CUSTOM'] as const;
export type DigestAudience = (typeof DIGEST_AUDIENCES)[number];

// ─── Cuando sale (hora de Mexico centro, UTC-6 fijo) ─────────────────────────

export const DIGEST_TZ_OFFSET = 6 * 60 * 60 * 1000;
export const WEEK_DAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'] as const;

export interface DigestSchedule {
  /** 0 domingo .. 6 sabado */
  weekDay: number;
  /** 1..28 (todos los meses lo tienen) */
  monthDay: number;
  /** 0..23 */
  sendHour: number;
}

export const DEFAULT_DIGEST_SCHEDULE: DigestSchedule = { weekDay: 1, monthDay: 1, sendHour: 8 };

/** "8:00 a.m.", "12:00 p.m.", "6:00 p.m." */
export function formatHour(h: number): string {
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:00 ${h < 12 ? 'a.m.' : 'p.m.'}`;
}

/** ¿Hoy toca este resumen y ya es la hora? (lo usa el programador cada hora) */
export function digestDue(kind: 'weekly' | 'monthly', s: DigestSchedule, now = new Date()): boolean {
  const local = new Date(now.getTime() - DIGEST_TZ_OFFSET);
  if (local.getUTCHours() < s.sendHour) return false;
  return kind === 'weekly' ? local.getUTCDay() === s.weekDay : local.getUTCDate() === s.monthDay;
}

/** Proximo envio programado (para mostrarlo en pantalla). */
export function nextDigestSend(kind: 'weekly' | 'monthly', s: DigestSchedule, now = new Date()): Date {
  const local = new Date(now.getTime() - DIGEST_TZ_OFFSET);
  for (let i = 0; i <= 62; i++) {
    const day = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + i, s.sendHour));
    const match = kind === 'weekly' ? day.getUTCDay() === s.weekDay : day.getUTCDate() === s.monthDay;
    if (!match || (i === 0 && local.getUTCHours() >= s.sendHour)) continue;
    return new Date(day.getTime() + DIGEST_TZ_OFFSET);
  }
  return now;
}
