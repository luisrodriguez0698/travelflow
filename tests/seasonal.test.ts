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
