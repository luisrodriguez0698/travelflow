// Panel de seguridad: reglas de alerta y resumen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALERT_LIMITS, evaluateSpikes, parseSecurityRange, securityLabel, securitySeverity, summarizeSecurity, type SecurityEventLite } from '../lib/security-shared';

const NOW = new Date('2026-12-17T18:00:00Z');
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000);
const ev = (type: string, extra: Partial<SecurityEventLite> = {}): SecurityEventLite => ({
  type,
  ip: '1.1.1.1',
  email: 'a@x.com',
  tenantId: 't1',
  createdAt: ago(1),
  ...extra,
});
const times = (n: number, make: (i: number) => SecurityEventLite) => Array.from({ length: n }, (_, i) => make(i));

test('alertas: dia normal no avisa', () => {
  const events = [ev('LOGIN_FAILED'), ev('LOGIN_FAILED', { email: 'b@x.com' }), ev('PASSWORD_CHANGED'), ev('PORTAL_PIN_FAILED')];
  assert.deepEqual(evaluateSpikes(events, NOW), []);
});

test('alertas: pico de inicios fallidos', () => {
  const events = times(ALERT_LIMITS.failedLogins, (i) => ev('LOGIN_FAILED', { ip: `10.0.0.${i % 5}`, email: `u${i % 3}@x.com`, tenantId: `t${i % 4}` }));
  const rules = evaluateSpikes(events, NOW).map((a) => a.rule);
  assert.deepEqual(rules, ['failed-logins']);
});

test('alertas: eventos fuera de la ventana de 15 min no cuentan', () => {
  const events = times(ALERT_LIMITS.failedLogins, () => ev('LOGIN_FAILED', { createdAt: ago(20) }));
  assert.deepEqual(evaluateSpikes(events, NOW), []);
});

test('alertas: una IP probando muchas cuentas', () => {
  const events = times(ALERT_LIMITS.emailsPerIp, (i) => ev('LOGIN_UNKNOWN_EMAIL', { ip: '6.6.6.6', email: `victima${i}@x.com`, tenantId: null }));
  const [alert] = evaluateSpikes(events, NOW);
  assert.equal(alert.rule, 'ip-many-accounts');
  assert.match(alert.detail, /6\.6\.6\.6/);
  assert.match(alert.detail, new RegExp(`${ALERT_LIMITS.emailsPerIp} cuentas`));
});

test('alertas: una agencia bajo ataque lleva su id', () => {
  const events = times(ALERT_LIMITS.failuresPerTenant, (i) => ev('LOGIN_FAILED', { ip: `10.1.${i}.1`, tenantId: 'agencia-9' }));
  const alert = evaluateSpikes(events, NOW).find((a) => a.rule === 'tenant-under-attack');
  assert.ok(alert);
  assert.equal(alert.tenantId, 'agencia-9');
});

test('alertas: un solo acceso indebido ya avisa', () => {
  const [alert] = evaluateSpikes([ev('CROSS_TENANT_DENIED', { email: 'malo@x.com' })], NOW);
  assert.equal(alert.rule, 'critical');
  assert.match(alert.detail, /malo@x\.com/);
});

test('resumen: totales y lo mas repetido', () => {
  const events = [
    ev('LOGIN_FAILED', { ip: '9.9.9.9', email: 'a@x.com' }),
    ev('LOGIN_FAILED', { ip: '9.9.9.9', email: 'b@x.com' }),
    ev('LOGIN_UNKNOWN_EMAIL', { ip: '9.9.9.9', email: 'c@x.com', tenantId: null }),
    ev('LOGIN_BLOCKED', { ip: '8.8.8.8', email: 'a@x.com' }),
    ev('ADMIN_ACCESS_DENIED', { ip: '7.7.7.7', email: 'curioso@x.com', tenantId: 't2' }),
    ev('SECURITY_ALERT', { ip: null, email: null }),
    ev('PASSWORD_CHANGED', { ip: '5.5.5.5', email: 'z@x.com' }), // cambio normal: no es "problema"
  ];
  const s = summarizeSecurity(events);
  assert.equal(s.failedLogins, 3);
  assert.equal(s.blocks, 1);
  assert.equal(s.critical, 1); // la alerta enviada no se cuenta como acceso indebido
  assert.equal(s.alerts, 1);
  assert.deepEqual(s.topIps[0], { ip: '9.9.9.9', count: 3, accounts: 3 });
  assert.equal(s.topEmails[0].email, 'a@x.com');
  assert.ok(!s.topEmails.some((e) => e.email === 'z@x.com'));
  assert.equal(s.topTenants[0].tenantId, 't1');
});

test('catalogo: etiquetas, gravedad y periodo', () => {
  assert.equal(securityLabel('LOGIN_FAILED'), 'Contraseña incorrecta');
  assert.equal(securityLabel('ALGO_NUEVO'), 'ALGO_NUEVO');
  assert.equal(securitySeverity('CROSS_TENANT_DENIED'), 'critical');
  assert.equal(securitySeverity('ALGO_NUEVO'), 'info');
  assert.equal(parseSecurityRange('30d'), '30d');
  assert.equal(parseSecurityRange('999d'), '7d');
  assert.equal(parseSecurityRange(undefined), '7d');
});

test('sentry: tapa correos y telefonos, deja fechas y montos', async () => {
  const { scrubText, scrubEvent } = await import('../lib/sentry-options');
  assert.equal(scrubText('No se pudo avisar a juan.perez@gmail.com'), 'No se pudo avisar a [correo]');
  assert.equal(scrubText('Tel +52 55 1234 5678 invalido'), 'Tel [número] invalido');
  assert.equal(scrubText('Corte del 2026-12-17 por 15000.50'), 'Corte del 2026-12-17 por 15000.50');
  const ev = scrubEvent({
    message: 'cliente ana@x.com',
    exception: { values: [{ value: 'llamar 5512345678' }] },
    request: { cookies: 'sesion=1', data: '{"password":"x"}', query_string: 'token=abc' },
  });
  assert.equal(ev.message, 'cliente [correo]');
  assert.equal(ev.exception?.values?.[0].value, 'llamar [número]');
  assert.deepEqual(ev.request, {});
});
