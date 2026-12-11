// Pruebas del diseño propio de invitaciones (validacion de lo que guarda la agencia).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DESIGN_PRESETS, designSchema, newBlock, parseDesign } from '../lib/event-design';

test('todas las plantillas son validas', () => {
  for (const p of DESIGN_PRESETS) assert.ok(designSchema.safeParse(p.design).success, p.key);
});

test('exige exactamente un bloque de confirmacion', () => {
  const base = DESIGN_PRESETS[0].design;
  assert.equal(designSchema.safeParse({ ...base, blocks: base.blocks.filter((b) => b.type !== 'rsvp') }).success, false);
  assert.equal(designSchema.safeParse({ ...base, blocks: [...base.blocks, newBlock('rsvp')] }).success, false);
});

test('rechaza links e imagenes que no son https', () => {
  const base = DESIGN_PRESETS[0].design;
  const withButton = (url: string) => ({ ...base, blocks: [...base.blocks, { ...newBlock('button'), url }] });
  assert.equal(designSchema.safeParse(withButton('javascript:alert(1)')).success, false);
  assert.equal(designSchema.safeParse(withButton('https://ok.com/x')).success, true);
  const badBg = { ...base, theme: { ...base.theme, bgImage: 'https://x.com/a.jpg") ; background:url("evil' } };
  assert.equal(designSchema.safeParse(badBg).success, false);
});

test('parseDesign regresa null con datos rotos', () => {
  assert.equal(parseDesign({ foo: 1 }), null);
  assert.equal(parseDesign(null), null);
});
