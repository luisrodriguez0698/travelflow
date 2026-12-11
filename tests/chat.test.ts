// Pruebas del chat: horario de soporte y conversaciones directas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { directKey, supportOpenNow, chatTime } from '../lib/chat-shared';

test('la conversacion directa es la misma sin importar quien escribe primero', () => {
  assert.equal(directKey('b', 'a'), directKey('a', 'b'));
  assert.equal(directKey('a', 'b'), 'dm:a:b');
});

test('horario de soporte: lunes a viernes de 9 a 6 (centro de Mexico)', () => {
  // Jueves 10 dic 2026
  assert.equal(supportOpenNow(new Date('2026-12-10T15:00:00Z')), true); // 9:00 a.m.
  assert.equal(supportOpenNow(new Date('2026-12-10T14:59:00Z')), false); // 8:59 a.m.
  assert.equal(supportOpenNow(new Date('2026-12-11T00:00:00Z')), false); // 6:00 p.m.
  // Sabado 12 dic 2026, mediodia
  assert.equal(supportOpenNow(new Date('2026-12-12T18:00:00Z')), false);
});

test('hora del mensaje: hoy con hora, ayer, o fecha', () => {
  const now = new Date('2026-12-10T20:00:00Z'); // 2 p.m. Mexico
  assert.match(chatTime('2026-12-10T16:30:00Z', now), /10:30/);
  assert.equal(chatTime('2026-12-09T16:30:00Z', now), 'ayer');
  assert.match(chatTime('2026-12-01T16:30:00Z', now), /dic/);
});
