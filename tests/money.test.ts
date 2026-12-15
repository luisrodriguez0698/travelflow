// Pruebas de los calculos de dinero. Corren antes de cada publicacion (npm run build):
// si alguna falla, Railway no publica. Correrlas a mano: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestedAmounts, rebalance, planError, parsePaymentAmounts, planUpdateError, nextQuincenalDate, nextMonthlyDate } from '../lib/payment-plan';
import { initialPaymentAmount } from '../lib/initial-payment';
import { discounted, addMonths } from '../lib/offer-math';
import { activeDiscount, basePrice, effectivePrice, monthlyValue } from '../lib/plans';
import { marginPercent } from '../lib/booking-pricing';
import { monthlyEquivalent, advanceDueDate, estimateAmount } from '../lib/fixed-expense-rules';
import { salePaid, saleBalance, cancellationError, cancellationSummary } from '../lib/sale-money';

const sum = (a: number[]) => Math.round(a.reduce((s, x) => s + x, 0) * 100) / 100;

test('plan de pagos: el reparto siempre suma el saldo', () => {
  for (const [remaining, count] of [[10000, 3], [9999.99, 4], [1, 3], [38500.5, 7], [100, 1]] as const) {
    const amounts = suggestedAmounts(remaining, count);
    assert.equal(amounts.length, count);
    assert.equal(sum(amounts), remaining);
  }
  assert.deepEqual(suggestedAmounts(10000, 3), [3333, 3333, 3334]);
  assert.deepEqual(suggestedAmounts(500, 0), []);
});

test('plan de pagos: rebalance respeta los montos editados a mano', () => {
  const next = rebalance([3000, 3000, 3000], new Set([0]), 10000);
  assert.equal(next[0], 3000);
  assert.equal(sum(next), 10000);
});

test('plan de pagos: valida que cuadre con el saldo', () => {
  assert.equal(planError([5000, 5000], 10000), null);
  assert.match(planError([6000, 5000], 10000) ?? '', /se pasan/);
  assert.match(planError([4000, 5000], 10000) ?? '', /Faltan/);
  assert.match(planError([10000, 0], 10000) ?? '', /mayor a \$0/);
  assert.deepEqual(parsePaymentAmounts(null, 2, 1000), { amounts: [500, 500] });
  assert.ok('error' in parsePaymentAmounts([1, 2, 3], 2, 1000));
});

test('plan de pagos: no se puede bajar un pago de lo ya abonado', () => {
  const paid = [{ paymentNumber: 1, paidAmount: 2000 }, { paymentNumber: 2, paidAmount: 0 }];
  assert.equal(planUpdateError(paid, [2000, 3000]), null);
  assert.match(planUpdateError(paid, [1500, 3500]) ?? '', /ya tiene abonados/);
});

test('fechas del plan: quincenal (15 y fin de mes) y mensual (fin de mes)', () => {
  const start = new Date(2026, 0, 10); // 10 de enero
  assert.equal(nextQuincenalDate(start, 1).getDate(), 15);
  assert.equal(nextQuincenalDate(start, 2).getDate(), 31);
  const third = nextQuincenalDate(start, 3);
  assert.equal(third.getMonth(), 1);
  assert.equal(third.getDate(), 15);
  const feb = nextMonthlyDate(new Date(2026, 0, 31), 1);
  assert.equal(feb.getMonth(), 1);
  assert.equal(feb.getDate(), 28);
});

test('pago inicial: contado = total, credito = anticipo', () => {
  assert.equal(initialPaymentAmount({ paymentType: 'CASH', totalPrice: 15000, downPayment: 3000 }), 15000);
  assert.equal(initialPaymentAmount({ paymentType: 'CREDIT', totalPrice: 15000, downPayment: 3000 }), 3000);
  assert.equal(initialPaymentAmount({ paymentType: 'CREDIT', totalPrice: 15000, downPayment: 0 }), 0);
});

test('lo pagado y el saldo de una venta', () => {
  assert.equal(salePaid({ paymentType: 'CASH', totalPrice: 20000, downPayment: 0 }, []), 20000);
  const paid = salePaid({ paymentType: 'CREDIT', totalPrice: 20000, downPayment: 5000 }, [{ paidAmount: 2500 }, { paidAmount: 2500.5 }, { paidAmount: null }]);
  assert.equal(paid, 10000.5);
  assert.equal(saleBalance(20000, paid), 9999.5);
  assert.equal(saleBalance(20000, 25000), 0);
});

test('cancelacion: lo que se queda la agencia y lo que pierde', () => {
  const c = { paid: 10000, refund: 7000, supplierPaid: 6000, supplierRecovered: 4000 };
  assert.equal(cancellationError(c), null);
  assert.deepEqual(cancellationSummary(c), { retained: 3000, supplierLoss: 2000, result: 1000 });
  assert.match(cancellationError({ ...c, refund: 12000 }) ?? '', /devolver más/);
  assert.match(cancellationError({ ...c, supplierRecovered: 7000 }) ?? '', /regresar más/);
  assert.ok(cancellationError({ ...c, refund: -1 }));
});

test('descuentos: porcentaje, monto fijo y nunca negativo', () => {
  assert.equal(discounted(2300, { discountType: 'PERCENT', discountValue: 10 }), 2070);
  assert.equal(discounted(2300, { discountType: 'AMOUNT', discountValue: 300 }), 2000);
  assert.equal(discounted(200, { discountType: 'AMOUNT', discountValue: 300 }), 0);
  assert.equal(discounted(1000, { discountType: 'PERCENT', discountValue: 150 }), 0);
});

test('precio del plan: especial, anual y descuento que vence', () => {
  const plan = { priceMonthly: 2300, priceYearly: 23000 } as never;
  const now = new Date('2026-12-10T12:00:00Z');
  const base = { priceOverride: null, interval: 'MONTHLY', plan, discountType: null, discountValue: null, discountEndsAt: null } as never;
  assert.equal(basePrice(base), 2300);
  assert.equal(basePrice({ ...(base as object), interval: 'YEARLY' } as never), 23000);
  assert.equal(basePrice({ ...(base as object), priceOverride: 1500 } as never), 1500);
  const withDiscount = { ...(base as object), discountType: 'PERCENT', discountValue: 50, discountEndsAt: new Date('2027-01-01') } as never;
  assert.equal(effectivePrice(withDiscount, now), 1150);
  assert.equal(effectivePrice(withDiscount, new Date('2027-02-01')), 2300);
  assert.equal(activeDiscount({ discountType: 'PERCENT', discountValue: 0 } as never, now), null);
  assert.equal(monthlyValue({ ...(base as object), interval: 'YEARLY', billingMode: 'STRIPE' } as never), 23000 / 12);
  assert.equal(monthlyValue({ ...(base as object), billingMode: 'NONE' } as never), 0);
});

test('descuento por meses: fin del periodo', () => {
  const end = addMonths(new Date('2026-01-31T12:00:00Z'), 1);
  assert.ok(end > new Date('2026-02-27T00:00:00Z'));
  assert.ok(end < new Date('2026-03-04T00:00:00Z'));
});

test('margen y gastos fijos', () => {
  assert.equal(marginPercent(1600, 10000), 16);
  assert.equal(marginPercent(500, 0), null);
  assert.equal(monthlyEquivalent(1200, 'MONTHLY'), 1200);
  const next = advanceDueDate(new Date(Date.UTC(2026, 0, 31, 12)), 'MONTHLY', 31);
  assert.equal(next.getUTCMonth(), 1);
  assert.equal(next.getUTCDate(), 28);
});

test('gasto variable: el aproximado es el promedio de los ultimos 3 pagos', () => {
  assert.equal(estimateAmount([]), null);
  assert.equal(estimateAmount([850]), 850);
  assert.equal(estimateAmount([900, 800, 700, 5000]), 800);
  assert.equal(estimateAmount([100, 100.01, 100.02]), 100.01);
  assert.equal(estimateAmount([0, -5, 300]), 300);
});

test('suggestedPayment: guia al cliente sin fechas pasadas', async () => {
  const { suggestedPayment } = await import('../lib/payment-allocation');
  const now = new Date('2026-12-10T12:00:00Z');
  const plan = [
    { paymentNumber: 1, dueDate: '2026-11-15T12:00:00Z', amount: 1000, paidAmount: 1000 },
    { paymentNumber: 2, dueDate: '2026-11-30T12:00:00Z', amount: 1000, paidAmount: 850 },
    { paymentNumber: 3, dueDate: '2026-12-15T12:00:00Z', amount: 1000, paidAmount: 0 },
    { paymentNumber: 4, dueDate: '2026-12-31T12:00:00Z', amount: 1000, paidAmount: 0 },
  ];
  // Lo vencido ($150) se suma en silencio a la siguiente fecha
  assert.deepEqual(suggestedPayment(plan, now), { amount: 1150, dueDate: '2026-12-15T12:00:00Z' });
  // Al corriente: solo la siguiente cuota
  const current = plan.map((p) => (p.paymentNumber === 2 ? { ...p, paidAmount: 1000 } : p));
  assert.deepEqual(suggestedPayment(current, now), { amount: 1000, dueDate: '2026-12-15T12:00:00Z' });
  // Sin fechas por delante: el saldo, sin fecha
  assert.deepEqual(suggestedPayment(plan, new Date('2027-02-01T12:00:00Z')), { amount: 2150, dueDate: null });
  // Liquidado
  assert.equal(suggestedPayment(plan.map((p) => ({ ...p, paidAmount: p.amount })), now), null);
});
