// Pruebas de cajas de efectivo: disponible, desde cuando, quien usa cada caja y entregas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  availableCash,
  canUseAccount,
  cashBoxName,
  cashHeldSince,
  cashSettingsSchema,
  handoverInputSchema,
  heldDays,
  isCashOverdue,
  isHandoverDestination,
} from '../lib/cash-shared';

test('availableCash descuenta lo que va en camino y nunca es negativo', () => {
  assert.equal(availableCash(1500, 500), 1000);
  assert.equal(availableCash(1000.1, 0.05), 1000.05);
  assert.equal(availableCash(300, 500), 0);
});

test('cashBoxName usa el primer nombre', () => {
  assert.equal(cashBoxName('Ana María López'), 'Caja de Ana');
  assert.equal(cashBoxName('  '), 'Mi caja de efectivo');
  assert.equal(cashBoxName(null), 'Mi caja de efectivo');
});

test('heldDays e isCashOverdue', () => {
  const now = new Date('2026-12-16T12:00:00Z');
  assert.equal(heldDays(null, now), 0);
  assert.equal(heldDays('2026-12-13T11:00:00Z', now), 3);
  assert.equal(heldDays('2026-12-17T00:00:00Z', now), 0);
  assert.equal(isCashOverdue(100, 3, 3), true);
  assert.equal(isCashOverdue(100, 2, 3), false);
  assert.equal(isCashOverdue(0, 10, 3), false);
});

test('cashHeldSince: primer ingreso que sigue en la caja', () => {
  const mov = [
    { type: 'INCOME', amount: 1000, date: '2026-12-01T10:00:00Z' },
    { type: 'TRANSFER', amount: 1000, date: '2026-12-05T10:00:00Z' }, // se vacio
    { type: 'INCOME', amount: 500, date: '2026-12-10T10:00:00Z' },
    { type: 'INCOME', amount: 300, date: '2026-12-12T10:00:00Z' },
  ];
  assert.equal(cashHeldSince(mov, 800)?.toISOString(), '2026-12-10T10:00:00.000Z');
  // Si solo queda el ultimo ingreso, cuenta desde ese
  assert.equal(cashHeldSince(mov, 300)?.toISOString(), '2026-12-12T10:00:00.000Z');
  assert.equal(cashHeldSince(mov, 0), null);
  // Entrega parcial: 800 - 500 entregados = 300 → sigue contando desde el 10
  const partial = [...mov, { type: 'TRANSFER', amount: 500, date: '2026-12-14T10:00:00Z' }];
  assert.equal(cashHeldSince(partial, 300)?.toISOString(), '2026-12-10T10:00:00.000Z');
});

test('canUseAccount: la caja personal solo la usa su dueño o quien administra', () => {
  const bank = { kind: 'BANK', ownerUserId: null };
  const office = { kind: 'CASH', ownerUserId: null };
  const ana = { kind: 'CASH', ownerUserId: 'ana' };
  assert.equal(canUseAccount(bank, { userId: 'luis', manager: false }), true);
  assert.equal(canUseAccount(office, { userId: 'luis', manager: false }), true);
  assert.equal(canUseAccount(ana, { userId: 'ana', manager: false }), true);
  assert.equal(canUseAccount(ana, { userId: 'luis', manager: false }), false);
  assert.equal(canUseAccount(ana, { userId: 'luis', manager: true }), true);
});

test('isHandoverDestination: banco o caja de la oficina, no la caja de otra persona', () => {
  assert.equal(isHandoverDestination({ kind: 'BANK', ownerUserId: null }), true);
  assert.equal(isHandoverDestination({ kind: 'CASH', ownerUserId: null }), true);
  assert.equal(isHandoverDestination({ kind: 'CASH', ownerUserId: 'ana' }), false);
});

test('handoverInputSchema valida y redondea', () => {
  const ok = handoverInputSchema.parse({ fromAccountId: 'a', toAccountId: 'b', amount: '1500.555', note: '  folio 123 ' });
  assert.equal(ok.amount, 1500.56);
  assert.equal(ok.note, 'folio 123');
  assert.equal(handoverInputSchema.parse({ fromAccountId: 'a', toAccountId: 'b', amount: 10, note: '' }).note, null);
  assert.equal(handoverInputSchema.safeParse({ fromAccountId: 'a', toAccountId: 'b', amount: 0 }).success, false);
  assert.equal(handoverInputSchema.safeParse({ fromAccountId: '', toAccountId: 'b', amount: 5 }).success, false);
  assert.equal(handoverInputSchema.safeParse({ fromAccountId: 'a', toAccountId: 'b', amount: 'abc' }).success, false);
});

test('cashSettingsSchema: de 1 a 60 dias', () => {
  assert.equal(cashSettingsSchema.safeParse({ alertDays: '3' }).success, true);
  assert.equal(cashSettingsSchema.safeParse({ alertDays: 0 }).success, false);
  assert.equal(cashSettingsSchema.safeParse({ alertDays: 61 }).success, false);
});
