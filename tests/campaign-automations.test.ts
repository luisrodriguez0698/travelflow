// Pruebas de campañas automaticas: dias en Mexico, cumpleaños, preventas y cuando les toca.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { automationDue, automationInputSchema, dayKeyMx, isBirthdayOn, nextRunDay, seasonDue, shiftDay } from '../lib/automations-shared';

const D = (iso: string) => new Date(iso);

test('dayKeyMx y shiftDay', () => {
  assert.equal(dayKeyMx(D('2026-12-17T05:59:00Z')), '2026-12-16'); // 23:59 en CDMX
  assert.equal(dayKeyMx(D('2026-12-17T06:00:00Z')), '2026-12-17');
  assert.equal(shiftDay('2026-03-01', -1), '2026-02-28');
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01');
});

test('isBirthdayOn: mes y dia (y 29 de febrero)', () => {
  const b = D('1990-12-16T12:00:00Z');
  assert.equal(isBirthdayOn(b, '2026-12-16'), true);
  assert.equal(isBirthdayOn(b, '2026-12-17'), false);
  const leap = D('2000-02-29T12:00:00Z');
  assert.equal(isBirthdayOn(leap, '2027-02-28'), true);
  assert.equal(isBirthdayOn(leap, '2028-02-28'), false);
  assert.equal(isBirthdayOn(leap, '2028-02-29'), true);
});

test('seasonDue: dia exacto o cada año', () => {
  assert.equal(seasonDue({ sendDay: '2027-01-15', yearly: false }, '2027-01-15'), true);
  assert.equal(seasonDue({ sendDay: '2027-01-15', yearly: false }, '2028-01-15'), false);
  assert.equal(seasonDue({ sendDay: '2027-01-15', yearly: true }, '2031-01-15'), true);
});

test('automationDue: una vez al dia, desde su hora y antes de las 8 pm', () => {
  const a = { kind: 'BIRTHDAY', sendHour: 10, lastRunDay: null, config: {} };
  assert.equal(automationDue(a, D('2026-12-16T15:59:00Z')), false); // 9:59
  assert.equal(automationDue(a, D('2026-12-16T16:00:00Z')), true); // 10:00
  assert.equal(automationDue({ ...a, lastRunDay: '2026-12-16' }, D('2026-12-16T18:00:00Z')), false);
  assert.equal(automationDue(a, D('2026-12-17T02:30:00Z')), false); // 20:30
  const s = { kind: 'SEASON', sendHour: 9, lastRunDay: null, config: { seasonId: 's', sendDay: '2026-12-16', yearly: false, includeLeads: true } };
  assert.equal(automationDue(s, D('2026-12-16T16:00:00Z')), true);
  assert.equal(automationDue({ ...s, config: { ...s.config, sendDay: '2026-12-20' } }, D('2026-12-16T16:00:00Z')), false);
});

test('nextRunDay', () => {
  const now = D('2026-12-16T16:00:00Z'); // 10 am
  assert.equal(nextRunDay({ kind: 'BIRTHDAY', sendHour: 10, lastRunDay: null, config: {} }, now), '2026-12-16');
  assert.equal(nextRunDay({ kind: 'BIRTHDAY', sendHour: 10, lastRunDay: '2026-12-16', config: {} }, now), '2026-12-17');
  const s = { kind: 'SEASON', sendHour: 10, lastRunDay: null, config: { seasonId: 's', sendDay: '2026-03-01', yearly: true, includeLeads: false } };
  assert.equal(nextRunDay(s, now), '2027-03-01');
  assert.equal(nextRunDay({ ...s, config: { ...s.config, yearly: false } }, now), null);
});

test('automationInputSchema: valida la configuracion de cada tipo', () => {
  const base = { name: 'Regreso', enabled: true, connectionId: 'c', templateId: 't', params: [], headerImage: null, sendHour: 10 };
  assert.doesNotThrow(() => automationInputSchema.parse({ ...base, kind: 'POST_TRIP', config: { daysAfter: 30 } }));
  assert.throws(() => automationInputSchema.parse({ ...base, kind: 'POST_TRIP', config: { daysAfter: 0 } }));
  assert.throws(() => automationInputSchema.parse({ ...base, kind: 'SEASON', config: { sendDay: '2027-01-15', yearly: true, includeLeads: true } }));
  assert.throws(() => automationInputSchema.parse({ ...base, kind: 'BIRTHDAY', sendHour: 21, config: {} }));
});
