import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seasonFor, isSeasonId } from '../lib/seasonal';

// Mediodia en Ciudad de México (UTC-6) para no depender de la zona del servidor
const mx = (m: number, d: number, y = 2026) => new Date(Date.UTC(y, m - 1, d, 18, 0, 0));

test('temporadas por fecha (hora de México)', () => {
  assert.equal(seasonFor(mx(12, 1))?.id, 'navidad');
  assert.equal(seasonFor(mx(12, 24))?.id, 'navidad');
  assert.equal(seasonFor(mx(12, 31))?.id, 'anio-nuevo');
  assert.equal(seasonFor(mx(1, 1, 2027))?.id, 'anio-nuevo');
  assert.equal(seasonFor(mx(1, 5, 2027))?.id, 'navidad');
  assert.equal(seasonFor(mx(1, 7, 2027)), null);
  assert.equal(seasonFor(mx(2, 14))?.id, 'amor');
  assert.equal(seasonFor(mx(5, 10))?.id, 'madres');
  assert.equal(seasonFor(mx(9, 15))?.id, 'patrias');
  assert.equal(seasonFor(mx(11, 1))?.id, 'muertos');
  assert.equal(seasonFor(mx(11, 3)), null);
  assert.equal(seasonFor(mx(7, 20)), null);
});

test('usa la hora de México, no UTC', () => {
  // 30 nov 23:30 en México = 1 dic 05:30 UTC: todavia no es Navidad
  assert.equal(seasonFor(new Date(Date.UTC(2026, 11, 1, 5, 30))), null);
});

test('isSeasonId solo acepta temporadas conocidas', () => {
  assert.equal(isSeasonId('muertos'), true);
  assert.equal(isSeasonId('__proto__'), false);
  assert.equal(isSeasonId('toString'), false);
  assert.equal(isSeasonId(null), false);
});

import { SEASON_COPY, hasRecap, recapYearFor, seasonFortune, seasonMessage, seasonShort, seasonYear } from '../lib/seasonal-messages';

test('mensajes de temporada con el nombre de la agencia', () => {
  const msg = seasonMessage('navidad', 'team', 'agencia-1', 'ENTRE NUBES', 2026);
  assert.ok(msg.includes('ENTRE NUBES'));
  assert.ok(!msg.includes('{agencia}'));
  assert.equal(seasonShort('navidad', 'ENTRE NUBES'), '¡Felices fiestas, equipo de ENTRE NUBES! 🎄');
  // Fijo para la misma agencia y año
  assert.equal(seasonMessage('navidad', 'team', 'agencia-1', 'X', 2026), seasonMessage('navidad', 'team', 'agencia-1', 'X', 2026));
});

test('la postal para clientes nunca habla como Pilo ni NIIX', () => {
  for (const copy of Object.values(SEASON_COPY)) {
    for (const text of copy.clients) assert.ok(!/pilo|niix/i.test(text), text);
  }
});

test('año nuevo: el 31 de diciembre ya celebra el siguiente año', () => {
  assert.equal(seasonYear('anio-nuevo', new Date(Date.UTC(2026, 11, 31, 18))), 2027);
  assert.equal(seasonYear('anio-nuevo', new Date(Date.UTC(2027, 0, 1, 18))), 2027);
  assert.equal(seasonYear('navidad', new Date(Date.UTC(2026, 11, 24, 18))), 2026);
});

test('fin de año: resumen y deseo de galleta de la suerte', () => {
  assert.equal(recapYearFor('navidad', 2026), 2026);
  assert.equal(recapYearFor('anio-nuevo', 2027), 2026);
  assert.equal(hasRecap(null), false);
  assert.equal(hasRecap({ year: 2026, trips: 0, clients: 0, destinations: 0, topDestination: null }), false);
  assert.equal(hasRecap({ year: 2026, trips: 3, clients: 2, destinations: 1, topDestination: 'Cancún' }), true);
  const fortune = seasonFortune('agencia-1', 2027);
  assert.ok(fortune.startsWith('Para 2027, '));
  assert.equal(seasonFortune('agencia-1', 2027), fortune);
});
