// Pruebas del diseño propio de invitaciones (validacion de lo que guarda la agencia).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DESIGN_PRESETS, cloneBlock, defaultDesign, designSchema, newBlock, parseDesign, setInlineText } from '../lib/event-design';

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

test('editor: el texto escrito sobre la vista previa se limpia y respeta limites', () => {
  const cover = newBlock('cover');
  const t = setInlineText(cover, 'title', 'Mis\n  XV años\u00a0 ');
  assert.equal((t as { title: string }).title, 'Mis XV años');
  assert.equal((setInlineText(cover, 'title', 'x'.repeat(500)) as { title: string }).title.length, 120);
  // Campos no permitidos no se tocan
  assert.deepEqual(setInlineText(cover, 'image', 'https://evil'), cover);
  const text = setInlineText(newBlock('text'), 'text', 'Linea 1\nLinea 2');
  assert.equal((text as { text: string }).text, 'Linea 1\nLinea 2');
});

test('editor: estilo por bloque opcional (los diseños guardados antes siguen validos)', () => {
  const old = { theme: defaultDesign().theme, blocks: [{ id: 'r1', type: 'rsvp', title: 'Hola' }] };
  assert.ok(parseDesign(old));
  const styled = { ...old, blocks: [{ id: 'r1', type: 'rsvp', title: 'Hola', style: { bg: '#ffffff', pad: 'lg' } }] };
  assert.ok(parseDesign(styled));
  assert.equal(parseDesign({ ...old, blocks: [{ id: 'r1', type: 'rsvp', title: 'x', style: { bg: 'red;background:url(x)' } }] }), null);
  const copy = cloneBlock(newBlock('schedule'));
  assert.notEqual(copy.id, '');
  assert.equal(copy.type, 'schedule');
});
