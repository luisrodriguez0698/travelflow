// Cancelaciones con politica, cargos extra y cambio de fecha: reglas puras.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CANCELLATION_POLICY,
  chargeCollectError,
  chargePending,
  chargeStatusFor,
  chargesSummary,
  daysUntil,
  normalizePolicy,
  policyError,
  policyLines,
  policyPercent,
  rescheduleError,
  shiftDate,
  shiftDays,
  suggestCancellation,
} from '../lib/sale-changes';

test('politica: se ordena, descarta lo invalido y vacia = la de ejemplo', () => {
  assert.deepEqual(normalizePolicy([{ days: 0, percent: 100 }, { days: 30, percent: 20 }]), [
    { days: 30, percent: 20 },
    { days: 0, percent: 100 },
  ]);
  assert.deepEqual(normalizePolicy(null), DEFAULT_CANCELLATION_POLICY);
  assert.deepEqual(normalizePolicy([{ days: -1, percent: 10 }, { days: 5, percent: 150 }]), DEFAULT_CANCELLATION_POLICY);
});

test('politica: errores al guardar', () => {
  assert.equal(policyError([{ days: 0, percent: 100 }]), null);
  assert.match(policyError([{ days: 10, percent: 50 }]) ?? '', /0 días/);
  assert.match(policyError([{ days: 0, percent: 100 }, { days: 0, percent: 50 }]) ?? '', /mismos días/);
  assert.match(policyError([{ days: 0, percent: 120 }]) ?? '', /0 a 100/);
  assert.match(policyError([]) ?? '', /al menos/);
});

test('politica: porcentaje segun los dias que faltan', () => {
  const t = DEFAULT_CANCELLATION_POLICY; // 31+:10, 15-30:50, 0-14:100
  assert.equal(policyPercent(t, 60), 10);
  assert.equal(policyPercent(t, 31), 10);
  assert.equal(policyPercent(t, 30), 50);
  assert.equal(policyPercent(t, 15), 50);
  assert.equal(policyPercent(t, 3), 100);
  assert.equal(policyPercent(t, -5), 100); // el viaje ya paso
  assert.equal(policyLines(t).length, 3);
});

test('sugerencia: devolucion o lo que queda debiendo', () => {
  const t = DEFAULT_CANCELLATION_POLICY;
  assert.deepEqual(suggestCancellation({ tiers: t, daysLeft: 40, total: 10000, paid: 5000 }), { percent: 10, penalty: 1000, refund: 4000, owed: 0 });
  assert.deepEqual(suggestCancellation({ tiers: t, daysLeft: 20, total: 10000, paid: 3000 }), { percent: 50, penalty: 5000, refund: 0, owed: 2000 });
  assert.equal(suggestCancellation({ tiers: t, daysLeft: null, total: 10000, paid: 3000 }), null);
});

test('dias que faltan: por dia de calendario en Mexico', () => {
  const now = new Date('2026-12-17T23:30:00-06:00'); // noche del 17 en Mexico
  assert.equal(daysUntil(new Date('2026-12-18T12:00:00Z'), now), 1);
  assert.equal(daysUntil(new Date('2026-12-17T12:00:00Z'), now), 0);
  assert.equal(daysUntil(new Date('2026-12-10T12:00:00Z'), now), -7);
});

test('cargos: pendiente, estado y cobro', () => {
  const c = { amount: 1500, paidAmount: 500, status: 'PENDING' };
  assert.equal(chargePending(c), 1000);
  assert.equal(chargePending({ ...c, status: 'WAIVED' }), 0);
  assert.equal(chargeStatusFor(1500, 1500), 'PAID');
  assert.equal(chargeStatusFor(1500, 1499.999), 'PAID'); // ruido de punto flotante
  assert.equal(chargeStatusFor(1500, 1499.99), 'PENDING'); // falta un centavo
  assert.equal(chargeStatusFor(1500, 1000), 'PENDING');
  assert.equal(chargeCollectError(c, 1000), null);
  assert.match(chargeCollectError(c, 1200) ?? '', /más de lo pendiente/);
  assert.match(chargeCollectError(c, 0) ?? '', /cuánto/);
  assert.match(chargeCollectError({ ...c, status: 'WAIVED' }, 100) ?? '', /quitó/);
  assert.match(chargeCollectError({ amount: 100, paidAmount: 100, status: 'PAID' }, 10) ?? '', /pagado/);
});

test('cargos: resumen sin contar los quitados', () => {
  const s = chargesSummary([
    { amount: 1000, paidAmount: 1000, status: 'PAID', supplierCost: 600 },
    { amount: 500, paidAmount: 0, status: 'PENDING', supplierCost: 0 },
    { amount: 9999, paidAmount: 0, status: 'WAIVED', supplierCost: 100 },
  ]);
  assert.deepEqual(s, { total: 1500, collected: 1000, pending: 500, supplierCost: 600 });
});

test('cambio de fecha: dias de diferencia, recorrer y validar', () => {
  const a = new Date('2027-03-10T12:00:00Z');
  const b = new Date('2027-03-17T12:00:00Z');
  assert.equal(shiftDays(a, b), 7);
  assert.equal(shiftDays(null, b), 0);
  assert.equal(shiftDate(new Date('2027-03-12T08:30:00Z'), 7)?.toISOString(), '2027-03-19T08:30:00.000Z');
  assert.equal(shiftDate(null, 7), null);
  assert.equal(rescheduleError({ departure: b, returnDate: null, charge: 0, supplierCost: 0 }), null);
  assert.match(rescheduleError({ departure: b, returnDate: a, charge: 0, supplierCost: 0 }) ?? '', /regreso/);
  assert.match(rescheduleError({ departure: null, returnDate: null, charge: 0, supplierCost: 0 }) ?? '', /salida/);
  assert.match(rescheduleError({ departure: b, returnDate: null, charge: -1, supplierCost: 0 }) ?? '', /cargo/);
});
