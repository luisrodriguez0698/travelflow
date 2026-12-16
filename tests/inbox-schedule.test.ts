// Pruebas de mensajes programados: solo dentro de las 24 h de Meta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scheduleError } from '../lib/inbox-shared';

const H = 3600_000;
const now = Date.parse('2026-12-16T15:00:00Z');

test('dentro de la ventana se puede', () => {
  const lastIn = new Date(now - 2 * H); // escribio hace 2 h: hay 22 h
  assert.equal(scheduleError(new Date(now + 3 * H), lastIn, now), null);
  assert.equal(scheduleError(new Date(now + 22 * H - 60_000), lastIn, now), null);
});

test('despues de que cierra la ventana no se puede', () => {
  const lastIn = new Date(now - 2 * H);
  assert.match(scheduleError(new Date(now + 23 * H), lastIn, now) ?? '', /Meta solo deja escribirle hasta/);
});

test('ventana ya cerrada o sin mensajes del cliente', () => {
  assert.match(scheduleError(new Date(now + H), new Date(now - 25 * H), now) ?? '', /Ya pasaron 24 h/);
  assert.match(scheduleError(new Date(now + H), null, now) ?? '', /Ya pasaron 24 h/);
});

test('hora en el pasado, muy pronto o fecha invalida', () => {
  const lastIn = new Date(now - H);
  assert.match(scheduleError(new Date(now - 1000), lastIn, now) ?? '', /futuro/);
  assert.match(scheduleError(new Date(now + 30_000), lastIn, now) ?? '', /futuro/);
  assert.match(scheduleError(new Date('x'), lastIn, now) ?? '', /futuro/);
});
