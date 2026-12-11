// Pruebas de la salud de las agencias (panel /admin).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tenantHealth } from '../lib/tenant-health';

const now = new Date('2026-12-10T12:00:00Z');
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
const base = { now, createdAt: daysAgo(90), lastSeen: daysAgo(1), sales30: 5, status: 'ACTIVE', blocked: null, warning: null, trialEndsAt: null };

test('agencia activa que vende esta sana', () => {
  const h = tenantHealth(base);
  assert.equal(h.level, 'ok');
  assert.equal(h.score, 100);
});

test('sin entrar 14 dias y sin ventas: en riesgo', () => {
  const h = tenantHealth({ ...base, lastSeen: daysAgo(20), sales30: 0 });
  assert.equal(h.level, 'risk');
  assert.ok(h.reasons.some((r) => r.includes('20 días')));
});

test('agencia nueva sin ventas no se castiga', () => {
  const h = tenantHealth({ ...base, createdAt: daysAgo(5), sales30: 0 });
  assert.equal(h.level, 'ok');
});

test('pago vencido baja a vigilar', () => {
  const h = tenantHealth({ ...base, status: 'PAST_DUE' });
  assert.equal(h.level, 'watch');
});

test('cancelada = se fue', () => {
  assert.equal(tenantHealth({ ...base, status: 'CANCELED' }).level, 'gone');
});
