// Pruebas de cuando sale el resumen por correo (hora del centro de Mexico, UTC-6).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { digestDue, nextDigestSend, formatHour } from '../lib/digest-sections';

// Jueves 10 dic 2026, 9:00 a.m. en Mexico = 15:00 UTC
const THU_9AM = new Date('2026-12-10T15:00:00Z');

test('semanal: solo el dia elegido y desde la hora elegida', () => {
  const s = { weekDay: 4, monthDay: 1, sendHour: 8 }; // jueves 8 a.m.
  assert.equal(digestDue('weekly', s, THU_9AM), true);
  assert.equal(digestDue('weekly', { ...s, sendHour: 10 }, THU_9AM), false); // aun no es la hora
  assert.equal(digestDue('weekly', { ...s, weekDay: 1 }, THU_9AM), false); // hoy no es lunes (es jueves)
});

test('mensual: el dia del mes elegido', () => {
  assert.equal(digestDue('monthly', { weekDay: 1, monthDay: 10, sendHour: 9 }, THU_9AM), true);
  assert.equal(digestDue('monthly', { weekDay: 1, monthDay: 1, sendHour: 9 }, THU_9AM), false);
});

test('proximo envio semanal', () => {
  // Lunes 8 a.m. -> lunes 14 dic 2026, 8 a.m. Mexico = 14:00 UTC
  assert.equal(nextDigestSend('weekly', { weekDay: 1, monthDay: 1, sendHour: 8 }, THU_9AM).toISOString(), '2026-12-14T14:00:00.000Z');
  // Hoy mas tarde (jueves 6 p.m.) -> hoy mismo
  assert.equal(nextDigestSend('weekly', { weekDay: 4, monthDay: 1, sendHour: 18 }, THU_9AM).toISOString(), '2026-12-11T00:00:00.000Z');
  // Hoy pero la hora ya paso -> la proxima semana
  assert.equal(nextDigestSend('weekly', { weekDay: 4, monthDay: 1, sendHour: 8 }, THU_9AM).toISOString(), '2026-12-17T14:00:00.000Z');
});

test('proximo envio mensual', () => {
  // Dia 1, 8 a.m. -> 1 ene 2027
  assert.equal(nextDigestSend('monthly', { weekDay: 1, monthDay: 1, sendHour: 8 }, THU_9AM).toISOString(), '2027-01-01T14:00:00.000Z');
  // Dia 28 -> este mismo mes
  assert.equal(nextDigestSend('monthly', { weekDay: 1, monthDay: 28, sendHour: 8 }, THU_9AM).toISOString(), '2026-12-28T14:00:00.000Z');
});

test('hora legible', () => {
  assert.equal(formatHour(0), '12:00 a.m.');
  assert.equal(formatHour(8), '8:00 a.m.');
  assert.equal(formatHour(12), '12:00 p.m.');
  assert.equal(formatHour(18), '6:00 p.m.');
});
