import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixWebmDuration, isWebm, readWebmDuration } from '../lib/webm-duration';

// WebM minimo como lo graba Chrome: encabezado EBML, Segment de tamaño
// desconocido, Info sin Duration y un Cluster.
function chromeLikeWebm() {
  return Uint8Array.from([
    // EBML header (4 bytes de datos)
    0x1a, 0x45, 0xdf, 0xa3, 0x84, 0x42, 0x86, 0x81, 0x01,
    // Segment, tamaño desconocido
    0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    // Info (7 bytes): TimecodeScale = 1,000,000
    0x15, 0x49, 0xa9, 0x66, 0x87, 0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40,
    // Cluster, tamaño desconocido, con algo de datos
    0x1f, 0x43, 0xb6, 0x75, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xe7, 0x81, 0x00,
  ]);
}

test('reconoce un WebM', () => {
  assert.equal(isWebm(chromeLikeWebm()), true);
  assert.equal(isWebm(Uint8Array.from([0, 0, 0, 0, 0])), false);
});

test('escribe la duracion que Chrome no guarda', () => {
  const input = chromeLikeWebm();
  assert.equal(readWebmDuration(input), null);
  const fixed = fixWebmDuration(input, 12.5);
  assert.ok(fixed);
  assert.equal(fixed!.length, input.length + 11);
  assert.ok(Math.abs((readWebmDuration(fixed!) ?? 0) - 12.5) < 0.001);
  // El resto del archivo queda igual (el Cluster sigue al final)
  assert.deepEqual(Array.from(fixed!.slice(-15)), Array.from(input.slice(-15)));
});

test('no toca un archivo que ya trae duracion ni algo que no es WebM', () => {
  const fixed = fixWebmDuration(chromeLikeWebm(), 3)!;
  assert.equal(fixWebmDuration(fixed, 9), null);
  assert.equal(fixWebmDuration(Uint8Array.from([1, 2, 3, 4, 5]), 3), null);
  assert.equal(fixWebmDuration(chromeLikeWebm(), 0), null);
});
