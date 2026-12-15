// Limites y cobro de los extras del plan (Pilo IA). Correrlas a mano: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addonsPrice, aiLimit, aiPacksPrice, AI_PACK_SIZE, basePrice } from '../lib/plans';
import { cleanPiloIntake, cleanPiloStages, DEFAULT_PILO_INTAKE, DEFAULT_PILO_STAGES, PILO_STAGES_MAX } from '../lib/pilo-instructions';

const plan = { maxAiRequests: 300 };

test('Pilo IA: limite del plan + paquetes extra', () => {
  assert.equal(aiLimit({ plan, extraAiPacks: 0 }), 300);
  assert.equal(aiLimit({ plan, extraAiPacks: 2 }), 300 + 2 * AI_PACK_SIZE);
  assert.equal(aiLimit({ plan, extraAiPacks: -3 }), 300);
});

test('Pilo IA: plan sin tope sigue sin tope', () => {
  assert.equal(aiLimit({ plan: { maxAiRequests: null }, extraAiPacks: 5 }), null);
  assert.equal(aiLimit({ plan: null, extraAiPacks: 5 }), null);
});

test('Pilo IA: los paquetes se cobran al mes (x12 si es anual) y se suman al total', () => {
  assert.equal(aiPacksPrice({ interval: 'MONTHLY', extraAiPacks: 2, extraAiPackPrice: 99 }), 198);
  assert.equal(aiPacksPrice({ interval: 'YEARLY', extraAiPacks: 2, extraAiPackPrice: 99 }), 198 * 12);
  const sub = { interval: 'MONTHLY', extraUsers: 1, extraUserPrice: 300, extraStorageGb: 2, extraStoragePrice: 50, extraAiPacks: 1, extraAiPackPrice: 99 };
  assert.equal(addonsPrice(sub), 300 + 100 + 99);
  assert.equal(basePrice({ ...sub, priceOverride: null, plan: { priceMonthly: 1600, priceYearly: null } as never }), 1600 + 499);
});


test('Pilo: etapas de la agencia se limpian (vacias, repetidas, limite)', () => {
  const out = cleanPiloStages([
    { label: '  Nuevo  ', hint: 'Recién escribió' },
    { label: '', hint: 'sin nombre' },
    { label: 'nuevo', hint: 'repetida' },
    { label: 'Cotizado', hint: '' },
  ]);
  assert.deepEqual(out, [
    { label: 'Nuevo', hint: 'Recién escribió' },
    { label: 'Cotizado', hint: '' },
  ]);
  const many = Array.from({ length: 15 }, (_, i) => ({ label: `Etapa ${i}`, hint: '' }));
  assert.equal(cleanPiloStages(many).length, PILO_STAGES_MAX);
});

test('Pilo: sin etapas validas se usan las estandar', () => {
  assert.deepEqual(cleanPiloStages(null), DEFAULT_PILO_STAGES);
  assert.deepEqual(cleanPiloStages([{ label: 'Solo una', hint: '' }]), DEFAULT_PILO_STAGES);
});

test('Pilo: datos del primer contacto (sin signos, vacios ni repetidos)', () => {
  assert.deepEqual(cleanPiloIntake(['¿A dónde viajan?', '  ', 'a dónde viajan', 'Presupuesto']), ['A dónde viajan', 'Presupuesto']);
  assert.deepEqual(cleanPiloIntake(null), DEFAULT_PILO_INTAKE);
  assert.deepEqual(cleanPiloIntake([]), DEFAULT_PILO_INTAKE);
});
