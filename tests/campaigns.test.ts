// Pruebas de campañas de WhatsApp: plantillas, variables, bajas, costo y embudo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateCostMxn, fillTemplate, funnel, inSendHours, isOptOut, resolveParams, templateShape, audienceSchema } from '../lib/campaigns-shared';

const promo = [
  { type: 'HEADER', format: 'IMAGE' },
  { type: 'BODY', text: 'Hola {{1}}, tenemos {{2}} para {{3}}. Te esperamos en {{1}}… no, en la agencia.' },
  { type: 'FOOTER', text: 'Responde BAJA para no recibir promociones' },
  { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'No recibir promociones' }] },
];

test('templateShape: variables en orden, sin repetir, imagen soportada', () => {
  const s = templateShape(promo);
  assert.deepEqual(s.variables, ['1', '2', '3']);
  assert.equal(s.named, false);
  assert.equal(s.header.format, 'IMAGE');
  assert.equal(s.supported, true);
  assert.equal(s.footer, 'Responde BAJA para no recibir promociones');
  assert.deepEqual(s.buttons, [{ type: 'QUICK_REPLY', text: 'No recibir promociones' }]);
});

test('templateShape: variables con nombre', () => {
  const s = templateShape([{ type: 'BODY', text: 'Hola {{nombre}}, viaja a {{destino}}' }]);
  assert.deepEqual(s.variables, ['nombre', 'destino']);
  assert.equal(s.named, true);
});

test('templateShape: lo que aun no se puede usar', () => {
  assert.equal(templateShape([{ type: 'HEADER', format: 'VIDEO' }, { type: 'BODY', text: 'x' }]).supported, false);
  assert.equal(templateShape([{ type: 'HEADER', format: 'TEXT', text: 'Hola {{1}}' }, { type: 'BODY', text: 'x' }]).supported, false);
  assert.equal(templateShape([{ type: 'BODY', text: 'x' }, { type: 'BUTTONS', buttons: [{ type: 'URL', url: 'https://a.com/{{1}}' }] }]).supported, false);
  assert.equal(templateShape([]).supported, false);
  assert.equal(templateShape(null).supported, false);
});

test('fillTemplate: pone cada valor en su lugar (y repetidos)', () => {
  assert.equal(fillTemplate('Hola {{1}}, {{2}} y {{1}}', ['1', '2'], ['Ana', 'promo']), 'Hola Ana, promo y Ana');
  assert.equal(fillTemplate('Hola {{ nombre }}', ['nombre'], ['Luis']), 'Hola Luis');
  assert.equal(fillTemplate('Hola {{9}}', ['1'], ['Ana']), 'Hola {{9}}');
});

test('resolveParams: datos de la persona, agencia y texto fijo; nunca vacio', () => {
  const v = resolveParams(
    [{ source: 'firstName' }, { source: 'fullName' }, { source: 'destination' }, { source: 'agency' }, { source: 'text', text: ' 20% ' }, { source: 'text', text: '' }],
    { fullName: '  María José López ', destination: null },
    'Viajes Sol'
  );
  assert.deepEqual(v, ['María', 'María José López', 'tu próximo destino', 'Viajes Sol', '20%', '-']);
});

test('isOptOut: palabras de baja y el boton; no frases normales', () => {
  for (const t of ['BAJA', 'baja', 'Baja.', 'STOP', 'No recibir promociones', 'darme de baja', ' alto! ']) assert.equal(isOptOut(t), true, t);
  for (const t of ['', null, 'quiero dar de baja mi reservación del hotel', 'hola', 'bajar precio?', 'Alto Cancún']) assert.equal(isOptOut(t), false, String(t));
});

test('estimateCostMxn: solo promociones', () => {
  assert.equal(estimateCostMxn(1000, 'MARKETING'), 730);
  assert.equal(estimateCostMxn(1000, 'UTILITY'), null);
});

test('funnel: leido cuenta como entregado y enviado', () => {
  const f = funnel({ PENDING: 5, SENT: 10, DELIVERED: 20, READ: 30, FAILED: 2, REPLIED: 7 });
  assert.deepEqual(f, { total: 67, sent: 60, delivered: 50, read: 30, failed: 2, pending: 5, replied: 7 });
  assert.equal(funnel(undefined).total, 0);
});

test('inSendHours: de 9 a 20 h en Mexico', () => {
  assert.equal(inSendHours(new Date('2026-12-16T15:00:00Z')), true); // 9:00
  assert.equal(inSendHours(new Date('2026-12-16T14:59:00Z')), false); // 8:59
  assert.equal(inSendHours(new Date('2026-12-17T01:59:00Z')), true); // 19:59
  assert.equal(inSendHours(new Date('2026-12-17T02:00:00Z')), false); // 20:00
});

test('audienceSchema: por defecto clientes y prospectos con descanso de 7 dias', () => {
  const a = audienceSchema.parse({});
  assert.equal(a.clients, true);
  assert.equal(a.leads, true);
  assert.equal(a.cooldown, true);
  assert.throws(() => audienceSchema.parse({ birthdayMonth: 13 }));
  assert.throws(() => audienceSchema.parse({ tripFrom: '16/12/2026' }));
});
