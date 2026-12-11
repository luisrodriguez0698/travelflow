// Pruebas del chat: horario de soporte y conversaciones directas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { directKey, supportOpenNow, chatTime, canChangeMessage, splitRefs, refToken, hasCardNumber, maskCardNumbers } from '../lib/chat-shared';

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

test('un mensaje propio se puede editar o eliminar solo en los primeros 15 minutos', () => {
  const sent = new Date('2026-12-10T20:00:00Z');
  assert.equal(canChangeMessage(sent, sent.getTime() + 14 * 60 * 1000), true);
  assert.equal(canChangeMessage(sent, sent.getTime() + 15 * 60 * 1000), false);
});

test('al editar, el texto y las ventas etiquetadas se separan', () => {
  const token = refToken('sale', 'abc12345xyz', 'Fatima Torres · V-102');
  const { text, tokens } = splitRefs(`Revisa esta venta\n${token}`);
  assert.equal(text, 'Revisa esta venta');
  assert.equal(tokens, token);
});

test('detecta numeros de tarjeta y deja solo los ultimos 4 digitos', () => {
  assert.equal(hasCardNumber('su tarjeta es 4111 1111 1111 1111 gracias'), true);
  assert.equal(hasCardNumber('amex 378282246310005'), true);
  assert.equal(maskCardNumbers('tarjeta 4111-1111-1111-1111'), 'tarjeta •••• •••• •••• 1111');
});

test('no confunde telefonos, CLABE ni folios con tarjetas', () => {
  assert.equal(hasCardNumber('llamame al 55 1234 5678'), false);
  assert.equal(hasCardNumber('CLABE 002180700112345678'), false);
  assert.equal(hasCardNumber('folio 1234567890123456'), false); // no pasa el verificador
  assert.equal(maskCardNumbers('reserva 1234567890123456'), 'reserva 1234567890123456');
});
