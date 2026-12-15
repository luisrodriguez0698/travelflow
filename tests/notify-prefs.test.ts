// Preferencias de avisos por usuario (que le suena en el celular/PC). Correrlas: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_NOTIFY_PREFS, inQuietHours, readNotifyPrefs, wantsPush } from '../lib/notify-prefs';

// 12:00 UTC = 06:00 en Mexico; 04:00 UTC = 22:00 en Mexico
const at = (utcHour: number) => new Date(Date.UTC(2026, 11, 15, utcHour, 0));

test('lo guardado se completa con los de fabrica y descarta basura', () => {
  assert.deepEqual(readNotifyPrefs(null), DEFAULT_NOTIFY_PREFS);
  const p = readNotifyPrefs({ inbox: 'hack', topics: { sales: false, x: true }, quiet: { on: true, from: '25:00', to: '07:30' } });
  assert.equal(p.inbox, 'mine');
  assert.equal(p.topics.sales, false);
  assert.equal(p.topics.chat, true);
  assert.equal('x' in p.topics, false);
  assert.deepEqual(p.quiet, { on: true, from: '22:00', to: '07:30' });
});

test('no molestar cruza la medianoche', () => {
  const quiet = { on: true, from: '22:00', to: '08:00' };
  assert.equal(inQuietHours(quiet, at(12)), true); // 06:00
  assert.equal(inQuietHours(quiet, at(4)), true); // 22:00
  assert.equal(inQuietHours(quiet, at(18)), false); // 12:00
  assert.equal(inQuietHours({ ...quiet, on: false }, at(12)), false);
});

test('bandeja: todos / mis chats / ninguno', () => {
  const noon = at(18);
  const p = { ...DEFAULT_NOTIFY_PREFS };
  assert.equal(wantsPush({ ...p, inbox: 'mine' }, 'inbox', noon, { mine: true }), true);
  assert.equal(wantsPush({ ...p, inbox: 'mine' }, 'inbox', noon, { mine: false }), false);
  assert.equal(wantsPush({ ...p, inbox: 'all' }, 'inbox', noon, { mine: false }), true);
  assert.equal(wantsPush({ ...p, inbox: 'off' }, 'inbox', noon, { mine: true }), false);
  assert.equal(wantsPush({ ...p, topics: { ...p.topics, sales: false } }, 'sales', noon), false);
});
