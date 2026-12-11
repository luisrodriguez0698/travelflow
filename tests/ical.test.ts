// Pruebas del calendario (.ics) que se suscribe en Google Calendar / iPhone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIcal, icalEscape, icalFold, mexicoDay } from '../lib/ical';

test('icalEscape escapa comas, punto y coma, diagonales y saltos', () => {
  assert.equal(icalEscape('a,b;c\\d\ne'), 'a\\,b\\;c\\\\d\\ne');
});

test('icalFold corta renglones de mas de 75 octetos sin romper acentos', () => {
  const line = `SUMMARY:${'ñ'.repeat(60)}`;
  const folded = icalFold(line);
  for (const part of folded.split('\r\n')) assert.ok(new TextEncoder().encode(part).length <= 75);
  assert.equal(folded.replace(/\r\n /g, ''), line);
});

test('mexicoDay usa el dia de Mexico (medianoche local guardada como 06:00 UTC)', () => {
  assert.equal(mexicoDay(new Date('2026-12-20T06:00:00Z')), '2026-12-20');
  assert.equal(mexicoDay(new Date('2026-12-20T03:00:00Z')), '2026-12-19');
});

test('buildIcal arma eventos de todo el dia con fin al dia siguiente', () => {
  const ics = buildIcal('NIIX · Prueba', [{ uid: 'dep-1', day: '2026-12-31', title: 'Sale Ana, Cancún' }], new Date('2026-12-10T00:00:00Z'));
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20261231'));
  assert.ok(ics.includes('DTEND;VALUE=DATE:20270101'));
  assert.ok(ics.includes('SUMMARY:Sale Ana\\, Cancún'));
  assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'));
});
