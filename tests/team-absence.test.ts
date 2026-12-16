// Pruebas de vacaciones y permisos: dias por ley, dias habiles y saldo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countWorkDays, lftVacationDays, overlaps, parseWorkDays, vacationBalance } from '../lib/team-absence';

test('dias de vacaciones por ley (art. 76 LFT, reforma 2023)', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(lftVacationDays), [0, 12, 14, 16, 18, 20]);
  assert.deepEqual([6, 10, 11, 15, 16, 20, 21, 26].map(lftVacationDays), [22, 22, 24, 24, 26, 26, 28, 30]);
});

test('dias habiles: sin fines de semana ni feriados oficiales', () => {
  const lv = [1, 2, 3, 4, 5];
  // Lunes 2 a domingo 8 de feb 2026; el lunes 2 es Dia de la Constitucion
  assert.equal(countWorkDays('2026-02-02', '2026-02-08', lv), 4);
  // Con sabado laborable cuenta uno mas
  assert.equal(countWorkDays('2026-02-02', '2026-02-08', [1, 2, 3, 4, 5, 6]), 5);
  // Viernes Santo no es oficial: si cuenta
  assert.equal(countWorkDays('2026-04-03', '2026-04-03', lv), 1);
  assert.equal(countWorkDays('2026-02-07', '2026-02-08', lv), 0);
  assert.equal(countWorkDays('2026-02-08', '2026-02-07', lv), 0);
});

test('dias laborables guardados', () => {
  assert.deepEqual(parseWorkDays('1,2,3,4,5,6'), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(parseWorkDays('9,x'), [1, 2, 3, 4, 5]);
  assert.deepEqual(parseWorkDays(null), [1, 2, 3, 4, 5]);
});

test('rangos encimados', () => {
  assert.ok(overlaps({ startDay: '2026-03-02', endDay: '2026-03-06' }, { startDay: '2026-03-06', endDay: '2026-03-10' }));
  assert.ok(!overlaps({ startDay: '2026-03-02', endDay: '2026-03-05' }, { startDay: '2026-03-06', endDay: '2026-03-10' }));
});

test('saldo del periodo actual', () => {
  const abs = [
    { kind: 'VACATION', status: 'APPROVED', startDay: '2026-04-06', days: 5 },
    { kind: 'VACATION', status: 'PENDING', startDay: '2026-08-03', days: 2 },
    { kind: 'VACATION', status: 'APPROVED', startDay: '2025-12-01', days: 4 }, // periodo anterior
    { kind: 'PERSONAL', status: 'APPROVED', startDay: '2026-05-04', days: 1 }, // no es vacacion
  ];
  const b = vacationBalance('2023-03-15', 1, abs, '2026-12-16');
  assert.equal(b.years, 3);
  assert.equal(b.periodStart, '2026-03-15');
  assert.equal(b.nextAnniversary, '2027-03-15');
  assert.equal(b.entitled, 16);
  assert.equal(b.nextDays, 18);
  assert.equal(b.used, 5);
  assert.equal(b.pending, 2);
  assert.equal(b.available, 12);
});

test('antes del primer año y sin fecha de ingreso', () => {
  const nuevo = vacationBalance('2026-06-01', 0, [], '2026-12-16');
  assert.equal(nuevo.years, 0);
  assert.equal(nuevo.entitled, 0);
  assert.equal(nuevo.nextAnniversary, '2027-06-01');
  assert.equal(nuevo.nextDays, 12);
  const sin = vacationBalance(null, 2, [], '2026-12-16');
  assert.equal(sin.hasHireDate, false);
  assert.equal(sin.available, 2);
});

test('el dia del aniversario empieza el periodo nuevo', () => {
  const b = vacationBalance('2025-12-16', 0, [], '2026-12-16');
  assert.equal(b.years, 1);
  assert.equal(b.entitled, 12);
});
