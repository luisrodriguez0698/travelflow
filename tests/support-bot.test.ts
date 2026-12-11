// Pruebas de Pilo, el asistente de Soporte NIIX.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HUMAN_TOPIC, SUPPORT_TOPICS, isUnsureReply, matchTopic, supportBotReply, wantsHuman } from '../lib/support-bot';

const base = { text: '', hasFile: false, firstName: 'Ana', first: false, lastWasUnsure: false, open: true };

test('detecta cuando piden una persona', () => {
  assert.equal(wantsHuman(HUMAN_TOPIC), true);
  assert.equal(wantsHuman('quiero hablar con un ASESOR'), true);
  assert.equal(wantsHuman('como registro una venta'), false);
});

test('cada boton de tema encuentra su respuesta', () => {
  for (const t of SUPPORT_TOPICS) assert.equal(matchTopic(t.label)?.id, t.id);
});

test('una falla tiene prioridad sobre el tema que menciona', () => {
  assert.equal(matchTopic('no me cargan mis clientes')?.id, 'falla');
});

test('contesta un tema sin pasar a una persona y saluda la primera vez', () => {
  const r = supportBotReply({ ...base, text: 'como registro una venta', first: true });
  assert.equal(r.handoff, false);
  assert.match(r.text, /Hola Ana/);
});

test('pedir asesor o mandar solo un archivo pasa a una persona', () => {
  assert.equal(supportBotReply({ ...base, text: HUMAN_TOPIC }).handoff, true);
  assert.equal(supportBotReply({ ...base, hasFile: true }).handoff, true);
});

test('si no entiende dos veces, pasa a una persona', () => {
  const first = supportBotReply({ ...base, text: 'asdf qwerty' });
  assert.equal(first.handoff, false);
  assert.equal(isUnsureReply(first.text), true);
  assert.equal(supportBotReply({ ...base, text: 'zxcv', lastWasUnsure: true }).handoff, true);
});

test('fuera de horario lo avisa', () => {
  assert.match(supportBotReply({ ...base, text: HUMAN_TOPIC, open: false }).text, /fuera de horario/);
});
