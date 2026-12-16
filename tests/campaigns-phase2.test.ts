// Pruebas de campañas fase 2: paquetes por mes, ventas atribuidas y plantillas creadas en NIIX.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  attributeSales,
  buildTemplateComponents,
  defaultParams,
  draftExample,
  draftVariables,
  monthKeyMx,
  templateBodyError,
  templateDraftSchema,
  templateNameFrom,
  templateShape,
} from '../lib/campaigns-shared';

const D = (iso: string) => new Date(iso);

test('monthKeyMx: el mes en hora de Mexico', () => {
  assert.equal(monthKeyMx(D('2026-12-16T15:00:00Z')), '2026-12');
  // 1 de enero 03:00 UTC = 31 de diciembre 21:00 en CDMX
  assert.equal(monthKeyMx(D('2027-01-01T03:00:00Z')), '2026-12');
  assert.equal(monthKeyMx(D('2027-01-01T07:00:00Z')), '2027-01');
});

test('attributeSales: dentro de 30 dias, por cliente o prospecto, cada venta una vez', () => {
  const recipients = [
    { id: 'r1', clientId: 'c1', leadId: null, sentAt: D('2026-12-01T10:00:00Z') },
    { id: 'r2', clientId: null, leadId: 'l2', sentAt: D('2026-12-01T10:00:00Z') },
    { id: 'r3', clientId: 'c3', leadId: 'l3', sentAt: D('2026-12-01T10:00:00Z') },
  ];
  const sales = [
    { id: 's1', clientId: 'c1', leadId: null, totalPrice: 10_000, createdAt: D('2026-12-05T10:00:00Z') }, // cuenta
    { id: 's2', clientId: 'cX', leadId: 'l2', totalPrice: 5_000.5, createdAt: D('2026-12-20T10:00:00Z') }, // cuenta (por prospecto)
    { id: 's3', clientId: 'c1', leadId: null, totalPrice: 7_000, createdAt: D('2027-01-15T10:00:00Z') }, // fuera de los 30 dias
    { id: 's4', clientId: 'c3', leadId: null, totalPrice: 1_000, createdAt: D('2026-11-30T10:00:00Z') }, // antes de recibirla
    { id: 's5', clientId: 'c3', leadId: 'l3', totalPrice: 2_000, createdAt: D('2026-12-02T10:00:00Z') }, // cuenta una sola vez
  ];
  const r = attributeSales(recipients, sales);
  assert.equal(r.count, 3);
  assert.equal(r.amount, 17_000.5);
  assert.deepEqual(Array.from(r.soldAt.keys()).sort(), ['r1', 'r2', 'r3']);
  assert.equal(attributeSales([], sales).count, 0);
});

test('templateBodyError: reglas de Meta', () => {
  assert.equal(templateBodyError('¡Hola {{nombre}}! Tenemos una promo para {{destino}} esta semana.'), null);
  assert.match(templateBodyError('{{nombre}}, tenemos promo')!, /empezar/);
  assert.match(templateBodyError('Hola, tenemos promo para {{destino}}')!, /terminar/);
  assert.match(templateBodyError('Hola {{nombre}} {{destino}} viaja ya mismo con nosotros')!, /pegadas/);
  assert.match(templateBodyError('Hola {{Nombre}}, mira esto que te va a gustar')!, /minúsculas/);
  assert.match(templateBodyError('Hola {{1}}, mira esto que te va a gustar')!, /minúsculas/);
  assert.match(templateBodyError('Hi {{a}} y {{b}} z')!, /muchas variables/);
});

test('draftVariables y templateShape leen variables con nombre', () => {
  const body = 'Hola {{nombre}}, viaja a {{destino}} con {{agencia}}. Usa {{codigo}} y {{nombre}} ya.';
  assert.deepEqual(draftVariables(body), ['nombre', 'destino', 'agencia', 'codigo']);
  const shape = templateShape([{ type: 'BODY', text: body }]);
  assert.equal(shape.named, true);
  assert.deepEqual(defaultParams(shape), [{ source: 'firstName' }, { source: 'destination' }, { source: 'agency' }, { source: 'text', text: '' }]);
  // Lo guardado al crearla manda
  assert.deepEqual(defaultParams(shape, [{ source: 'fullName' }, { source: 'text', text: 'x' }, { source: 'agency' }, { source: 'text', text: 'PROMO' }])[0], { source: 'fullName' });
});

test('templateNameFrom: nombre valido para Meta', () => {
  assert.equal(templateNameFrom('Preventa Cancún ¡Semana Santa!', 'Ab12Z9'), 'preventa_cancun_semana_santa_ab12z9');
  assert.equal(templateNameFrom('!!!', 'xyz'), 'promo_xyz');
  assert.match(templateNameFrom('a'.repeat(100), 'q1w2e3'), /^a{40}_q1w2e3$/);
});

test('buildTemplateComponents: imagen, cuerpo con ejemplos, pie y botones', () => {
  const draft = templateDraftSchema.parse({
    connectionId: 'c1',
    title: 'Promo',
    category: 'MARKETING',
    headerType: 'IMAGE',
    body: 'Hola {{nombre}}, usa el código {{codigo}} para tu viaje a {{destino}} hoy.',
    footer: 'Responde BAJA si no quieres recibir promociones',
    interestButton: true,
    optOutButton: true,
    link: { text: 'Ver', url: 'https://agencia.mx/promo' },
    examples: { codigo: 'VERANO10' },
  });
  const c = buildTemplateComponents(draft, 'Viajes Sol', 'HANDLE123');
  assert.deepEqual(c[0], { type: 'HEADER', format: 'IMAGE', example: { header_handle: ['HANDLE123'] } });
  assert.deepEqual((c[1] as { example: unknown }).example, {
    body_text_named_params: [
      { param_name: 'nombre', example: 'María' },
      { param_name: 'codigo', example: 'VERANO10' },
      { param_name: 'destino', example: 'Cancún' },
    ],
  });
  assert.equal((c[2] as { type: string }).type, 'FOOTER');
  assert.deepEqual((c[3] as { buttons: unknown[] }).buttons, [
    { type: 'QUICK_REPLY', text: 'Me interesa' },
    { type: 'QUICK_REPLY', text: 'No recibir promociones' },
    { type: 'URL', text: 'Ver', url: 'https://agencia.mx/promo' },
  ]);
  assert.equal(draftExample('agencia', 'Viajes Sol'), 'Viajes Sol');
});

test('templateDraftSchema: links solo https', () => {
  const base = { connectionId: 'c', title: 'Promo', category: 'MARKETING', headerType: 'NONE', body: 'Hola {{nombre}}, tenemos algo para ti.', interestButton: false, optOutButton: false };
  assert.throws(() => templateDraftSchema.parse({ ...base, link: { text: 'Ver', url: 'http://x.com' } }));
  assert.throws(() => templateDraftSchema.parse({ ...base, link: { text: 'Ver', url: 'javascript:alert(1)' } }));
  assert.doesNotThrow(() => templateDraftSchema.parse({ ...base, link: null }));
});
