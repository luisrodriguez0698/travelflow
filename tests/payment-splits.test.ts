// Pruebas del pago repartido entre varias cuentas (efectivo + tarjeta).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePaymentSplits, primaryShare, resolveSplits, splitsError } from '../lib/payment-splits';

test('la cuenta principal paga lo que falta del total', () => {
  assert.equal(primaryShare(5000, [{ accountId: 'tarjeta', amount: '2000' }]), 3000);
  assert.equal(primaryShare(100.1, [{ accountId: 'b', amount: '0.05' }, { accountId: 'c', amount: '' }]), 100.05);
  assert.deepEqual(resolveSplits('caja', 5000, [{ accountId: 'tarjeta', amount: '2000' }]), [
    { bankAccountId: 'caja', amount: 3000 },
    { bankAccountId: 'tarjeta', amount: 2000 },
  ]);
});

test('splitsError: cuentas repetidas, montos en cero y saldo', () => {
  assert.equal(splitsError([{ bankAccountId: 'a', amount: 10 }, { bankAccountId: 'b', amount: 5 }]), null);
  assert.match(splitsError([{ bankAccountId: 'a', amount: 10 }, { bankAccountId: 'a', amount: 5 }])!, /Repetiste/);
  assert.match(splitsError([{ bankAccountId: 'a', amount: 0 }, { bankAccountId: 'b', amount: 5 }])!, /más de \$0/);
  assert.match(splitsError([{ bankAccountId: '', amount: 5 }])!, /Elige/);
  assert.match(splitsError([{ bankAccountId: 'a', amount: 10 }], { a: 9 })!, /saldo/);
  assert.equal(splitsError([{ bankAccountId: 'a', amount: 10 }], { a: 10 }), null);
  const six = Array.from({ length: 6 }, (_, i) => ({ bankAccountId: `x${i}`, amount: 1 }));
  assert.match(splitsError(six)!, /Máximo/);
});

test('parsePaymentSplits valida lo que llega al servidor', () => {
  const ok = parsePaymentSplits([{ bankAccountId: 'caja', amount: 3000.005 }, { bankAccountId: 'tarjeta', amount: 2000 }]);
  assert.ok(!('error' in ok));
  if (!('error' in ok)) assert.equal(ok.total, 5000.01);
  assert.ok('error' in parsePaymentSplits([]));
  assert.ok('error' in parsePaymentSplits('x'));
  assert.ok('error' in parsePaymentSplits([{ bankAccountId: 'a', amount: '10' }]));
  assert.ok('error' in parsePaymentSplits([{ bankAccountId: 'a', amount: -1 }]));
  assert.ok('error' in parsePaymentSplits([{ bankAccountId: 'a', amount: Infinity }]));
});
