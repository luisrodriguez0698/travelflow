// Limites y cobro de los extras del plan (Pilo IA). Correrlas a mano: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addonsPrice, aiLimit, aiPacksPrice, AI_PACK_SIZE, basePrice } from '../lib/plans';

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
