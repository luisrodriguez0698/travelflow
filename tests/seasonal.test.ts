import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anniversaryYears, seasonFor, isSeasonId } from '../lib/seasonal';
import { seasonTitle } from '../lib/seasonal-messages';

// Mediodia en Ciudad de México (UTC-6) para no depender de la zona del servidor
const mx = (m: number, d: number, y = 2026) => new Date(Date.UTC(y, m - 1, d, 18, 0, 0));

test('temporadas por fecha (hora de México)', () => {
  assert.equal(seasonFor(mx(12, 1))?.id, 'navidad');
  assert.equal(seasonFor(mx(12, 24))?.id, 'navidad');
  assert.equal(seasonFor(mx(12, 31))?.id, 'anio-nuevo');
  assert.equal(seasonFor(mx(1, 1, 2027))?.id, 'anio-nuevo');
  assert.equal(seasonFor(mx(1, 5, 2027))?.id, 'navidad');
  assert.equal(seasonFor(mx(1, 7, 2027)), null);
  assert.equal(seasonFor(mx(2, 1))?.id, 'amor');
  assert.equal(seasonFor(mx(2, 14))?.id, 'amor');
  assert.equal(seasonFor(mx(2, 15)), null);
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

import { SEASON_COPY, hasRecap, recapHighlight, recapYearFor, seasonFortune, seasonMessage, seasonShort, seasonYear } from '../lib/seasonal-messages';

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
  // Logro en una linea: nunca muestra ceros
  assert.equal(recapHighlight({ year: 2026, trips: 19, clients: 17, destinations: 0, topDestination: null }), '19 viajes y 17 clientes felices en 2026');
  assert.equal(recapHighlight({ year: 2026, trips: 1, clients: 1, destinations: 1, topDestination: null }), '1 viaje y 1 cliente feliz en 2026');
  assert.equal(recapHighlight({ year: 2026, trips: 4, clients: 0, destinations: 0, topDestination: null }), '4 viajes hechos realidad en 2026');
  assert.equal(recapHighlight({ year: 2026, trips: 1200, clients: 0, destinations: 0, topDestination: null }), '1,200 viajes hechos realidad en 2026');
  const fortune = seasonFortune('agencia-1', 2027);
  assert.ok(fortune.startsWith('Para 2027, '));
  assert.equal(seasonFortune('agencia-1', 2027), fortune);
});

test('aniversario de cada agencia (su propia fecha, 3 dias)', () => {
  // Agencia fundada el 15 de marzo de 2020
  assert.equal(anniversaryYears('2020-03-15', mx(3, 15)), 6);
  assert.equal(anniversaryYears('2020-03-15', mx(3, 17)), 6);
  assert.equal(anniversaryYears('2020-03-15', mx(3, 18)), null);
  assert.equal(anniversaryYears('2020-03-15', mx(3, 14)), null);
  // Otra agencia, otra fecha: el mismo dia no le toca
  assert.equal(anniversaryYears('2019-08-02', mx(3, 15)), null);
  assert.equal(anniversaryYears('2019-08-02', mx(8, 2)), 7);
  // Sin fecha guardada, o el año en que se fundo: nada
  assert.equal(anniversaryYears(null, mx(3, 15)), null);
  assert.equal(anniversaryYears('', mx(3, 15)), null);
  assert.equal(anniversaryYears('2026-03-15', mx(3, 15)), null);
  // 31 de diciembre: la ventana cruza al año siguiente
  assert.equal(anniversaryYears('2021-12-31', mx(1, 2, 2027)), 5);
  // 29 de febrero: en años no bisiestos se celebra el 28
  assert.equal(anniversaryYears('2020-02-29', mx(2, 28, 2026)), 6);
  assert.equal(anniversaryYears('2020-02-29', mx(2, 29, 2028)), 8);
});

test('textos del aniversario con los años de la agencia', () => {
  assert.equal(seasonTitle('aniversario', 2026, 1), '¡Feliz primer aniversario!');
  assert.equal(seasonTitle('aniversario', 2026, 5), '¡Felices 5 años!');
  assert.equal(seasonShort('aniversario', 'Entre Nubes', 1), '¡Felicidades por 1 año, Entre Nubes! 🎉');
  const msg = seasonMessage('aniversario', 'clients', 'a1', 'Entre Nubes', 2026, 3);
  assert.match(msg, /3 años/);
  assert.doesNotMatch(msg, /\{|Pilo|NIIX/);
});
