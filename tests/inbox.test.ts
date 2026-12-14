// Pruebas de la bandeja omnicanal: firma del webhook, ventana de 24 h y numeros.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { validSignature } from '../lib/meta';
import { monthStartMx, previewOf, waNumber, waRecipient, windowHoursLeft, windowOpen } from '../lib/inbox-shared';

const SECRET = 'app-secret-de-prueba';
const sign = (body: string) => 'sha256=' + crypto.createHmac('sha256', SECRET).update(body).digest('hex');

test('el webhook solo acepta la firma correcta de Meta', () => {
  const body = '{"object":"whatsapp_business_account","entry":[]}';
  assert.equal(validSignature(body, sign(body), SECRET), true);
  assert.equal(validSignature(body + ' ', sign(body), SECRET), false, 'cuerpo alterado');
  assert.equal(validSignature(body, sign(body), 'otro-secreto'), false, 'otro secreto');
  assert.equal(validSignature(body, null, SECRET), false, 'sin firma');
  assert.equal(validSignature(body, 'sha256=zz', SECRET), false, 'firma basura');
  assert.equal(validSignature(body, sign(body), ''), false, 'sin secreto configurado');
  assert.equal(validSignature(body, sign(body), `otra-app, ${SECRET}`), true, 'varias apps separadas por coma');
});

test('ventana de 24 h para responder libre', () => {
  const now = Date.UTC(2026, 11, 13, 12);
  assert.equal(windowOpen(new Date(now - 23 * 3_600_000), now), true);
  assert.equal(windowOpen(new Date(now - 25 * 3_600_000), now), false);
  assert.equal(windowOpen(null, now), false);
  assert.equal(windowHoursLeft(new Date(now - 20 * 3_600_000), now), 4);
  assert.equal(windowHoursLeft(new Date(now - 30 * 3_600_000), now), 0);
});

test('numeros de WhatsApp: 10 digitos se asumen de Mexico', () => {
  assert.equal(waNumber('33 1234 5678'), '523312345678');
  assert.equal(waNumber('+52 1 33 1234 5678'), '5213312345678');
  assert.equal(waNumber('+1 (555) 010-9999'), '15550109999');
  assert.equal(waNumber('123'), null);
  assert.equal(waNumber(null), null);
});

test('vista previa de los mensajes', () => {
  assert.equal(previewOf('AUDIO', null), '🎤 Audio');
  assert.equal(previewOf('IMAGE', 'Mi pago'), '📷 Mi pago');
  assert.equal(previewOf('DOCUMENT', null, 'comprobante.pdf'), '📎 comprobante.pdf');
  assert.equal(previewOf('TEXT', '  hola\n  mundo '), 'hola mundo');
});

test('el limite mensual empieza el dia 1 a las 00:00 de Mexico', () => {
  // 1 dic 2026, 03:00 UTC = 30 nov 21:00 en Mexico -> sigue contando noviembre
  assert.equal(monthStartMx(new Date(Date.UTC(2026, 11, 1, 3))).toISOString(), '2026-11-01T06:00:00.000Z');
  assert.equal(monthStartMx(new Date(Date.UTC(2026, 11, 13, 18))).toISOString(), '2026-12-01T06:00:00.000Z');
});

test('waRecipient: quita el 1 de Mexico y el 9 de Argentina al responder', () => {
  assert.equal(waRecipient('5219612385401'), '529612385401');
  assert.equal(waRecipient('5491123456789'), '541123456789');
  assert.equal(waRecipient('529612385401'), '529612385401');
  assert.equal(waRecipient('15556463801'), '15556463801');
});
