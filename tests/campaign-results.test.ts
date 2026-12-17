// Pruebas del tablero de resultados de campañas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildInsights, campaignResults, estimatedCost, totalsOf, type CampaignResultInput } from '../lib/campaign-results';

const stats = (sent: number, delivered: number, read: number, replied: number) => ({ total: sent, sent, delivered, read, failed: 0, pending: 0, replied });

const row = (o: Partial<CampaignResultInput> & { id: string }): CampaignResultInput => ({
  name: o.id,
  month: '2026-12',
  startedAt: '2026-12-01T18:00:00Z',
  templateId: 't1',
  templateName: 'Promo',
  automationId: null,
  automationName: null,
  stats: stats(100, 100, 50, 10),
  optedOut: 0,
  salesCount: 0,
  salesAmount: 0,
  ...o,
});

test('totalsOf: costo, retorno, costo por venta y tasas', () => {
  const t = totalsOf([row({ id: 'a', salesCount: 2, salesAmount: 20000 }), row({ id: 'b', stats: stats(100, 90, 45, 5) })], 1);
  assert.equal(t.sent, 200);
  assert.equal(t.delivered, 190);
  assert.equal(t.cost, 190); // 1 por entregado
  assert.equal(t.roi, 105.3);
  assert.equal(t.costPerSale, 95);
  assert.equal(t.readRate, 50); // 95 / 190
  assert.equal(t.replyRate, 7.5); // 15 / 200
  assert.equal(t.conversion, 1);
});

test('totalsOf sin envios: sin division entre cero', () => {
  const t = totalsOf([], 0.73);
  assert.equal(t.roi, null);
  assert.equal(t.costPerSale, null);
  assert.equal(t.replyRate, 0);
  assert.equal(estimatedCost(1000), 730);
});

test('campaignResults: filtra manuales/automaticas y agrupa', () => {
  const rows = [
    row({ id: 'm1', salesCount: 1, salesAmount: 5000, month: '2026-11' }),
    row({ id: 'a1', automationId: 'au1', automationName: 'Cumpleaños', templateId: 't2', templateName: 'Feliz cumple', salesCount: 2, salesAmount: 8000 }),
    row({ id: 'a2', automationId: 'au1', automationName: 'Cumpleaños', templateId: 't2', templateName: 'Feliz cumple' }),
  ];
  const all = campaignResults(rows, '90', 'all', 1);
  assert.equal(all.totals.campaigns, 3);
  assert.equal(all.templates[0].name, 'Feliz cumple'); // mas vendido primero
  assert.equal(all.automations.length, 1);
  assert.equal(all.automations[0].campaigns, 2);
  assert.deepEqual(all.months.map((m) => m.month), ['2026-11', '2026-12']);
  assert.equal(all.funnel[0].pct, 100);
  assert.equal(all.funnel.find((f) => f.key === 'sales')!.value, 3);

  assert.equal(campaignResults(rows, '90', 'manual', 1).totals.campaigns, 1);
  assert.equal(campaignResults(rows, '90', 'auto', 1).totals.amount, 8000);
});

test('buildInsights: retorno, mejor plantilla (con envios suficientes) y bajas', () => {
  const rows = [
    row({ id: 'x', templateId: 'A', templateName: 'Plantilla A', stats: stats(500, 500, 250, 50), salesCount: 10, salesAmount: 50000 }),
    row({ id: 'y', templateId: 'B', templateName: 'Plantilla B', stats: stats(500, 500, 250, 20), salesCount: 1, salesAmount: 4000, optedOut: 30 }),
  ];
  const r = campaignResults(rows, '90', 'all', 1);
  assert.ok(r.insights.some((s) => s.includes('Por cada $1')));
  assert.ok(r.insights.some((s) => s.includes('«Plantilla A» convierte')));
  assert.ok(r.insights.some((s) => s.includes('pidió no recibir')));
  // Pocos envios: no compara plantillas
  const few = campaignResults([row({ id: 'p', templateId: 'A', stats: stats(10, 10, 5, 1), salesCount: 1, salesAmount: 100 }), row({ id: 'q', templateId: 'B', stats: stats(10, 10, 5, 1) })], '90', 'all', 1);
  assert.ok(!few.insights.some((s) => s.includes('convierte')));
  assert.deepEqual(buildInsights(totalsOf([]), [], []), []);
});
