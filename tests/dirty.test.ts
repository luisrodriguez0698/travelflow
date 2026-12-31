import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beforeLabel, changedKeys, diffById, sameValue } from '../lib/dirty';

test('mismo valor para el usuario: vacios, espacios, numeros y fechas por dia', () => {
  assert.equal(sameValue(null, ''), true);
  assert.equal(sameValue(undefined, '   '), true);
  assert.equal(sameValue(' Cancún ', 'Cancún'), true);
  assert.equal(sameValue(5, '5'), true);
  assert.equal(sameValue(new Date(2027, 6, 4, 9), new Date(2027, 6, 4, 18)), true);
  assert.equal(sameValue(new Date(2027, 6, 4), new Date(2027, 6, 5)), false);
  assert.equal(sameValue(['a', 'b'], ['a', 'b']), true);
  assert.equal(sameValue(['a', 'b'], ['b', 'a']), false);
  assert.equal(sameValue('Plan Europeo', 'Todo incluido'), false);
});

test('campos cambiados: solo al editar (sin original no se marca nada)', () => {
  const original = { name: 'Riu', plan: 'EP', stars: 4, images: ['a.jpg'] };
  assert.deepEqual(changedKeys(original, { ...original, plan: 'Todo incluido', images: ['a.jpg', 'b.jpg'] }), ['plan', 'images']);
  assert.deepEqual(changedKeys(original, { ...original, name: 'Riu ' }), []);
  assert.deepEqual(changedKeys(null, { ...original, plan: 'X' }), []);
});

test('valor anterior legible', () => {
  assert.equal(beforeLabel(''), 'vacío');
  assert.equal(beforeLabel(true), 'Sí');
  assert.equal(beforeLabel(['a', 'b']), '2 elementos');
  assert.match(beforeLabel(new Date(2027, 6, 4)), /4.*jul.*2027/);
});

test('servicios: agregados, modificados y quitados', () => {
  type Row = { id?: string; type: string; [k: string]: unknown };
  const original: Row[] = [
    { id: 'h1', type: 'HOTEL', plan: 'EP', sortOrder: 0 },
    { id: 'f1', type: 'FLIGHT', origin: 'MEX', sortOrder: 1 },
    { id: 't1', type: 'TOUR', tourName: 'Xcaret', sortOrder: 2 },
  ];
  const current: Row[] = [
    { id: 'h1', type: 'HOTEL', plan: 'Todo incluido', sortOrder: 0, hotelName: 'Riu' },
    { id: 'f1', type: 'FLIGHT', origin: 'MEX', sortOrder: 5 },
    { type: 'TOUR', tourName: 'Chichén' },
  ];
  const diff = diffById(original, current, ['sortOrder', 'hotelName']);
  assert.deepEqual([...diff.modified], [0]);
  assert.deepEqual([...diff.added], [2]);
  assert.deepEqual(
    diff.removed.map((r) => r.id),
    ['t1'],
  );
  assert.equal(diff.count, 3);
  assert.equal(diffById(null, current).count, 0);
});

test('servicios: la hora se compara sin fecha (guardada vs re-capturada)', () => {
  const saved = [{ id: 'f1', departureTime: '1970-01-01T21:30:00.000Z' }]; // 15:30 en CDMX
  const sameTime = new Date('2027-03-10T21:30:00.000Z');
  assert.equal(diffById(saved, [{ id: 'f1', departureTime: sameTime.toISOString() }]).count, 0);
  assert.equal(diffById(saved, [{ id: 'f1', departureTime: '2027-03-10T22:00:00.000Z' }]).modified.size, 1);
});
