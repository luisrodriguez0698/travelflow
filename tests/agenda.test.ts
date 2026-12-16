// Pruebas de la Agenda: feriados de Mexico y cumpleaños/aniversarios por año.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { easterSunday, holidaysBetween, mexicanHolidays } from '../lib/holidays-mx';
import { dayInput, yearlyOccurrences } from '../lib/agenda';

test('Domingo de Pascua', () => {
  assert.deepEqual(easterSunday(2025), { month: 4, day: 20 });
  assert.deepEqual(easterSunday(2026), { month: 4, day: 5 });
  assert.deepEqual(easterSunday(2027), { month: 3, day: 28 });
});

test('feriados oficiales con lunes movibles', () => {
  const days = (y: number) => mexicanHolidays(y).filter((h) => h.official).map((h) => h.day);
  assert.deepEqual(days(2026), ['2026-01-01', '2026-02-02', '2026-03-16', '2026-05-01', '2026-09-16', '2026-11-16', '2026-12-25']);
  assert.ok(days(2025).includes('2025-02-03'));
  assert.ok(days(2025).includes('2025-03-17'));
  assert.ok(days(2025).includes('2025-11-17'));
});

test('transmision del Poder Ejecutivo solo cada 6 años', () => {
  assert.ok(mexicanHolidays(2030).some((h) => h.day === '2030-10-01' && h.official));
  assert.ok(!mexicanHolidays(2026).some((h) => h.day === '2026-10-01'));
});

test('semana santa y feriados de un rango', () => {
  const april = holidaysBetween('2026-04-01', '2026-04-30').map((h) => h.day);
  assert.deepEqual(april, ['2026-04-02', '2026-04-03']);
  const span = holidaysBetween('2026-12-20', '2027-01-02').map((h) => h.day);
  assert.deepEqual(span, ['2026-12-24', '2026-12-25', '2026-12-31', '2027-01-01']);
});

test('cumpleaños en el rango con años cumplidos', () => {
  const born = new Date('1990-06-15T12:00:00Z');
  assert.deepEqual(yearlyOccurrences(born, '2026-06-01', '2026-06-30'), [{ day: '2026-06-15', years: 36 }]);
  assert.deepEqual(yearlyOccurrences(born, '2026-07-01', '2026-07-31'), []);
  // Un rango que cruza el año
  const jan = new Date('2000-01-02T12:00:00Z');
  assert.deepEqual(yearlyOccurrences(jan, '2026-12-28', '2027-01-07'), [{ day: '2027-01-02', years: 27 }]);
});

test('29 de febrero se celebra el 28 en años no bisiestos', () => {
  const leap = new Date('2000-02-29T12:00:00Z');
  assert.deepEqual(yearlyOccurrences(leap, '2027-02-01', '2027-02-28'), [{ day: '2027-02-28', years: 27 }]);
  assert.deepEqual(yearlyOccurrences(leap, '2028-02-01', '2028-02-29'), [{ day: '2028-02-29', years: 28 }]);
});

test('no sale antes de la fecha original', () => {
  const opened = new Date('2026-09-10T12:00:00Z');
  assert.deepEqual(yearlyOccurrences(opened, '2025-09-01', '2025-09-30'), []);
});

test('fecha de formulario', () => {
  assert.equal(dayInput(undefined), undefined);
  assert.equal(dayInput(''), null);
  assert.equal(dayInput('15/06/1990'), null);
  assert.equal(dayInput('1990-06-15')?.toISOString(), '1990-06-15T12:00:00.000Z');
});
