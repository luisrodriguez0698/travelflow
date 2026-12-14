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

// ── Metricas: tiempo de primera respuesta ──
import { delta, durationLabel, median, responseSamples, type MetricMessage } from '../lib/inbox-metrics-core';

const msg = (conversationId: string, direction: string, sender: string, min: number, userId: string | null = null): MetricMessage => ({
  conversationId,
  direction,
  sender,
  userId,
  createdAt: new Date(Date.UTC(2026, 0, 1, 10, min)),
});

test('la primera respuesta se mide desde el primer mensaje sin contestar hasta que una persona responde', () => {
  const samples = responseSamples([
    msg('a', 'IN', 'CONTACT', 0),
    msg('a', 'IN', 'CONTACT', 2), // sigue esperando desde el minuto 0
    msg('a', 'OUT', 'AUTO', 3), // la respuesta automatica no cuenta
    msg('a', 'NOTE', 'USER', 4, 'u1'), // la nota interna tampoco
    msg('a', 'OUT', 'USER', 10, 'u1'),
    msg('a', 'OUT', 'USER', 11, 'u1'), // ya no esperaba
    msg('a', 'IN', 'CONTACT', 20),
    msg('a', 'OUT', 'USER', 25, 'u2'),
    msg('b', 'OUT', 'USER', 0, 'u1'), // empieza la agencia: no hay espera
    msg('b', 'IN', 'CONTACT', 5), // sin respuesta todavia
  ]);
  assert.deepEqual(
    samples.map((s) => [s.conversationId, s.userId, s.minutes]),
    [
      ['a', 'u1', 10],
      ['a', 'u2', 5],
    ]
  );
});

test('mediana, cambio entre periodos y duraciones legibles', () => {
  assert.equal(median([]), null);
  assert.equal(median([9, 1, 5]), 5);
  assert.equal(median([1, 2, 3, 10]), 2.5);
  assert.equal(delta(15, 10), 50);
  assert.equal(delta(5, 0), null);
  assert.equal(durationLabel(null), '—');
  assert.equal(durationLabel(0.4), '< 1 min');
  assert.equal(durationLabel(8), '8 min');
  assert.equal(durationLabel(80), '1 h 20 min');
  assert.equal(durationLabel(120), '2 h');
  assert.equal(durationLabel(3 * 24 * 60), '3 d');
});

// ── Horario de atencion y reparto ──
import { awayMessage, businessMinutes, isOpen, nextInTurn, nextOpeningLabel, parseHours } from '../lib/inbox-hours';

const HOURS = parseHours([
  { day: 1, open: '09:00', close: '19:00', closed: false },
  { day: 6, open: '10:00', close: '14:00', closed: false },
  { day: 0, open: '10:00', close: '14:00', closed: true },
]);
// 2026-01-05 es lunes. Ciudad de Mexico = UTC-6 todo el año
const mx = (day: number, hh: number, mm = 0) => new Date(Date.UTC(2026, 0, 4 + day, hh + 6, mm));

test('abierto o cerrado segun el horario y la zona de la agencia', () => {
  assert.equal(isOpen(HOURS, 'America/Mexico_City', mx(1, 9)), true, 'lunes 9:00 abre');
  assert.equal(isOpen(HOURS, 'America/Mexico_City', mx(1, 18, 59)), true);
  assert.equal(isOpen(HOURS, 'America/Mexico_City', mx(1, 19)), false, 'a las 19:00 ya cerro');
  assert.equal(isOpen(HOURS, 'America/Mexico_City', mx(1, 8, 59)), false);
  assert.equal(isOpen(HOURS, 'America/Mexico_City', mx(0, 11)), false, 'domingo cerrado');
  // Mismo instante en Tijuana (2 h antes): lunes 7:00, aun cerrado
  assert.equal(isOpen(HOURS, 'America/Tijuana', mx(1, 9)), false);
});

test('cuándo abren, para el mensaje automatico', () => {
  assert.equal(nextOpeningLabel(HOURS, 'America/Mexico_City', mx(1, 7)), 'hoy a las 9:00');
  assert.equal(nextOpeningLabel(HOURS, 'America/Mexico_City', mx(1, 20)), 'mañana a las 9:00');
  assert.equal(nextOpeningLabel(HOURS, 'America/Mexico_City', mx(6, 15)), 'el lunes a las 9:00', 'sabado tarde -> domingo cerrado -> lunes');
  assert.equal(awayMessage('Te respondemos {abre}.', HOURS, 'America/Mexico_City', mx(1, 20)), 'Te respondemos mañana a las 9:00.');
  const closedAll = parseHours(HOURS.map((h) => ({ ...h, closed: true })));
  assert.equal(awayMessage('Volvemos {abre}', closedAll, 'America/Mexico_City', mx(1, 20)), 'Volvemos en cuanto volvamos');
});

test('horas invalidas toman el horario de fabrica y el reparto va por turnos', () => {
  const h = parseHours([{ day: 2, open: '25:00', close: 'x', closed: false }, { day: 3, open: '18:00', close: '09:00', closed: false }]);
  assert.equal(h.find((d) => d.day === 2)?.open, '09:00');
  assert.equal(h.find((d) => d.day === 3)?.closed, true, 'cierre antes de abrir = cerrado');
  assert.equal(nextInTurn(['a', 'b', 'c'], null), 'a');
  assert.equal(nextInTurn(['a', 'b', 'c'], 'a'), 'b');
  assert.equal(nextInTurn(['a', 'b', 'c'], 'c'), 'a');
  assert.equal(nextInTurn(['a', 'b'], 'z'), 'a', 'el ultimo ya no esta: empieza de nuevo');
  assert.equal(nextInTurn([], 'a'), null);
});

test('tiempo habil: solo cuenta lo que cae dentro del horario', () => {
  const b = (from: Date, to: Date) => businessMinutes(HOURS, 'America/Mexico_City', from, to);
  assert.equal(b(mx(1, 10), mx(1, 10, 20)), 20, 'dentro del horario cuenta igual');
  assert.equal(b(mx(1, 7), mx(1, 9, 5)), 5, 'antes de abrir solo cuentan los 5 min despues de las 9');
  assert.equal(b(mx(1, 18, 50), mx(2, 9, 10)), 10 + 10, 'lunes 18:50 -> martes 9:10 = 10 + 10');
  assert.equal(b(mx(6, 13, 30), mx(8, 9, 15)), 30 + 15, 'sabado 13:30 -> lunes 9:15 (domingo cerrado)');
  assert.equal(b(mx(0, 11), mx(0, 12)), 0, 'domingo cerrado');
  assert.equal(b(mx(1, 12), mx(1, 11)), 0);
});

test('mergeCards: actualiza, agrega y quita chats sin bajar toda la lista', async () => {
  const { mergeCards } = await import('../lib/inbox-cache');
  const list = [
    { id: 'aaaaa', v: 1 },
    { id: 'bbbbb', v: 1 },
    { id: 'ccccc', v: 1 },
  ];
  // bbbbb cambio, ddddd es nuevo, ccccc ya no aplica al filtro (archivado)
  const r = mergeCards(list, [{ id: 'bbbbb', v: 2 }, { id: 'ddddd', v: 1 }], ['bbbbb', 'ddddd', 'ccccc']);
  assert.deepEqual(r.cards.map((c) => `${c.id}:${c.v}`), ['ddddd:1', 'aaaaa:1', 'bbbbb:2']);
  assert.equal(r.added, true);
  assert.equal(r.removed, true);
  // Solo un cambio de contenido: no es estructural
  const s = mergeCards(list, [{ id: 'aaaaa', v: 3 }], ['aaaaa']);
  assert.equal(s.added || s.removed, false);
  assert.equal(s.cards[0].v, 3);
});
