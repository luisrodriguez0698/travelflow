// Eventos de seguridad: catalogo, reglas de alerta y resumenes del panel.
// Sin base de datos ni servidor: se usa en el panel y en las pruebas.

export type SecuritySeverity = 'info' | 'warning' | 'critical';

export const SECURITY_EVENTS = {
  LOGIN_FAILED: { label: 'Contraseña incorrecta', severity: 'info' },
  LOGIN_UNKNOWN_EMAIL: { label: 'Correo no registrado', severity: 'info' },
  LOGIN_BLOCKED: { label: 'Cuenta bloqueada por intentos', severity: 'warning' },
  LOGIN_IP_BLOCKED: { label: 'Conexión bloqueada por intentos', severity: 'warning' },
  LOGIN_DISABLED_USER: { label: 'Intento con usuario desactivado', severity: 'info' },
  TWO_FACTOR_FAILED: { label: 'Código 2FA incorrecto', severity: 'warning' },
  PLATFORM_ADMIN_LOGIN: { label: 'Entró un administrador de NIIX', severity: 'info' },
  PASSWORD_CHANGED: { label: 'Cambió su contraseña', severity: 'info' },
  PASSWORD_RESET_REQUESTED: { label: 'Pidió recuperar contraseña', severity: 'info' },
  PASSWORD_RESET: { label: 'Recuperó su contraseña', severity: 'info' },
  TWO_FACTOR_ENABLED: { label: 'Activó 2FA', severity: 'info' },
  TWO_FACTOR_DISABLED: { label: 'Desactivó 2FA', severity: 'warning' },
  PORTAL_PIN_FAILED: { label: 'PIN del portal incorrecto', severity: 'info' },
  PORTAL_PIN_BLOCKED: { label: 'Portal bloqueado por intentos', severity: 'warning' },
  EVENT_LOOKUP_BLOCKED: { label: 'Búsqueda de invitados bloqueada', severity: 'warning' },
  CROSS_TENANT_DENIED: { label: 'Intentó abrir datos de otra agencia', severity: 'critical' },
  ADMIN_ACCESS_DENIED: { label: 'Intentó entrar al panel de NIIX', severity: 'critical' },
  SECURITY_ALERT: { label: 'Alerta enviada', severity: 'critical' },
} as const satisfies Record<string, { label: string; severity: SecuritySeverity }>;

export type SecurityEventType = keyof typeof SECURITY_EVENTS;

export const isSecurityEventType = (v: unknown): v is SecurityEventType => typeof v === 'string' && v in SECURITY_EVENTS;
export const securityLabel = (type: string) => (isSecurityEventType(type) ? SECURITY_EVENTS[type].label : type);
export const securitySeverity = (type: string): SecuritySeverity => (isSecurityEventType(type) ? SECURITY_EVENTS[type].severity : 'info');

/** Dias que se guardan los eventos. */
export const SECURITY_RETENTION_DAYS = 90;

// ── Alertas ──────────────────────────────────────────────────────────────────

/** Minimo que necesita una regla de cada evento reciente. */
export interface SecurityEventLite {
  type: string;
  ip: string | null;
  email: string | null;
  tenantId: string | null;
  createdAt: Date;
}

export interface SpikeRule {
  id: string;
  title: string;
  /** Minutos hacia atras que revisa. */
  windowMin: number;
  /** Cuenta y umbral: devuelve el detalle si se rebaso (null si todo bien). */
  check: (events: SecurityEventLite[]) => { detail: string; tenantId?: string } | null;
}

const FAILED_LOGIN: string[] = ['LOGIN_FAILED', 'LOGIN_UNKNOWN_EMAIL', 'TWO_FACTOR_FAILED'];
const BLOCKS: string[] = ['LOGIN_BLOCKED', 'LOGIN_IP_BLOCKED', 'PORTAL_PIN_BLOCKED', 'EVENT_LOOKUP_BLOCKED'];

export const ALERT_LIMITS = {
  failedLogins: 50,
  blocks: 10,
  emailsPerIp: 15,
  failuresPerTenant: 30,
} as const;

function topBy<T>(items: T[], key: (item: T) => string | null): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const item of items) {
    const k = key(item);
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

export const SPIKE_RULES: SpikeRule[] = [
  {
    id: 'failed-logins',
    title: 'Muchos inicios de sesión fallidos',
    windowMin: 15,
    check: (events) => {
      const n = events.filter((e) => FAILED_LOGIN.includes(e.type)).length;
      return n >= ALERT_LIMITS.failedLogins ? { detail: `${n} inicios de sesión fallidos en 15 minutos (normal: unos pocos).` } : null;
    },
  },
  {
    id: 'ip-many-accounts',
    title: 'Una misma conexión probando muchas cuentas',
    windowMin: 15,
    check: (events) => {
      const perIp = new Map<string, Set<string>>();
      for (const e of events) {
        if (!FAILED_LOGIN.includes(e.type) || !e.ip || !e.email) continue;
        const set = perIp.get(e.ip) ?? new Set<string>();
        set.add(e.email.toLowerCase());
        perIp.set(e.ip, set);
      }
      const worst = [...perIp.entries()].sort((a, b) => b[1].size - a[1].size)[0];
      return worst && worst[1].size >= ALERT_LIMITS.emailsPerIp ? { detail: `La IP ${worst[0]} probó ${worst[1].size} cuentas distintas en 15 minutos.` } : null;
    },
  },
  {
    id: 'tenant-under-attack',
    title: 'Una agencia recibe muchos intentos fallidos',
    windowMin: 15,
    check: (events) => {
      const [top] = topBy(events.filter((e) => FAILED_LOGIN.includes(e.type)), (e) => e.tenantId);
      return top && top[1] >= ALERT_LIMITS.failuresPerTenant ? { detail: `Una agencia tuvo ${top[1]} intentos fallidos en 15 minutos.`, tenantId: top[0] } : null;
    },
  },
  {
    id: 'blocks',
    title: 'Muchos bloqueos por intentos',
    windowMin: 15,
    check: (events) => {
      const n = events.filter((e) => BLOCKS.includes(e.type)).length;
      return n >= ALERT_LIMITS.blocks ? { detail: `${n} bloqueos (login, PIN del portal o eventos) en 15 minutos.` } : null;
    },
  },
  {
    id: 'critical',
    title: 'Intento de acceso indebido',
    windowMin: 15,
    check: (events) => {
      const bad = events.filter((e) => e.type === 'CROSS_TENANT_DENIED' || e.type === 'ADMIN_ACCESS_DENIED');
      if (bad.length === 0) return null;
      const who = [...new Set(bad.map((e) => e.email).filter(Boolean))].slice(0, 3).join(', ');
      return { detail: `${bad.length} intento${bad.length === 1 ? '' : 's'} de abrir datos de otra agencia o el panel de NIIX${who ? ` (${who})` : ''}.` };
    },
  },
];

export interface TriggeredAlert {
  rule: string;
  title: string;
  detail: string;
  tenantId: string | null;
}

/** Reglas rebasadas con los eventos recientes. */
export function evaluateSpikes(events: SecurityEventLite[], now: Date = new Date()): TriggeredAlert[] {
  const out: TriggeredAlert[] = [];
  for (const rule of SPIKE_RULES) {
    const from = now.getTime() - rule.windowMin * 60_000;
    const recent = events.filter((e) => e.createdAt.getTime() >= from);
    const hit = rule.check(recent);
    if (!hit) continue;
    out.push({ rule: rule.id, title: rule.title, detail: hit.detail, tenantId: hit.tenantId ?? null });
  }
  return out;
}

// ── Panel ────────────────────────────────────────────────────────────────────

export const SECURITY_RANGES = { '24h': 1, '7d': 7, '30d': 30, '90d': 90 } as const;
export type SecurityRange = keyof typeof SECURITY_RANGES;
export const SECURITY_RANGE_LABEL: Record<SecurityRange, string> = { '24h': '24 horas', '7d': '7 días', '30d': '30 días', '90d': '90 días' };
export const parseSecurityRange = (v: unknown): SecurityRange => (typeof v === 'string' && v in SECURITY_RANGES ? (v as SecurityRange) : '7d');

export interface SecuritySummary {
  failedLogins: number;
  blocks: number;
  critical: number;
  alerts: number;
  distinctIps: number;
  topIps: Array<{ ip: string; count: number; accounts: number }>;
  topEmails: Array<{ email: string; count: number }>;
  topTenants: Array<{ tenantId: string; count: number }>;
}

/** Totales y lo mas repetido (de los eventos de problema, no de los cambios normales). */
export function summarizeSecurity(events: SecurityEventLite[]): SecuritySummary {
  const problems = events.filter((e) => FAILED_LOGIN.includes(e.type) || BLOCKS.includes(e.type) || securitySeverity(e.type) === 'critical');
  const accountsPerIp = new Map<string, Set<string>>();
  for (const e of problems) {
    if (!e.ip) continue;
    const set = accountsPerIp.get(e.ip) ?? new Set<string>();
    if (e.email) set.add(e.email.toLowerCase());
    accountsPerIp.set(e.ip, set);
  }
  return {
    failedLogins: events.filter((e) => FAILED_LOGIN.includes(e.type)).length,
    blocks: events.filter((e) => BLOCKS.includes(e.type)).length,
    critical: events.filter((e) => e.type !== 'SECURITY_ALERT' && securitySeverity(e.type) === 'critical').length,
    alerts: events.filter((e) => e.type === 'SECURITY_ALERT').length,
    distinctIps: new Set(events.map((e) => e.ip).filter(Boolean)).size,
    topIps: topBy(problems, (e) => e.ip)
      .slice(0, 8)
      .map(([ip, count]) => ({ ip, count, accounts: accountsPerIp.get(ip)?.size ?? 0 })),
    topEmails: topBy(problems, (e) => e.email?.toLowerCase() ?? null)
      .slice(0, 8)
      .map(([email, count]) => ({ email, count })),
    topTenants: topBy(problems, (e) => e.tenantId)
      .slice(0, 8)
      .map(([tenantId, count]) => ({ tenantId, count })),
  };
}
