// Pruebas del corte de caja: saldo inicial/final, periodo y Excel seguro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movementKind, mxDayStart, reportRangeError, summarizeCashPeriod, type CashReport } from '../lib/cash-shared';
import { cashReportCsv, csvCell } from '../lib/cash-report-export';

test('summarizeCashPeriod: saldo inicial, acumulado y lo que pasa despues del periodo', () => {
  // Hoy la caja tiene 1,700. Desde el 1 de dic: +1000, -500 (entrega), +300 ... y +900 despues del periodo
  const movs = [
    { type: 'INCOME', amount: 1000, date: '2026-12-02T18:00:00Z' },
    { type: 'TRANSFER', amount: 500, date: '2026-12-05T18:00:00Z' },
    { type: 'INCOME', amount: 300, date: '2026-12-08T18:00:00Z' },
    { type: 'INCOME', amount: 900, date: '2026-12-20T18:00:00Z' },
  ];
  const r = summarizeCashPeriod(movs, 1700, mxDayStart('2026-12-11'));
  assert.equal(r.opening, 0); // 1700 - (1000 - 500 + 300 + 900)
  assert.equal(r.rows.length, 3);
  assert.deepEqual(r.rows.map((x) => x.balance), [1000, 500, 800]);
  assert.equal(r.totalIn, 1300);
  assert.equal(r.totalOut, 500);
  assert.equal(r.closing, 800);
});

test('summarizeCashPeriod sin movimientos: inicial = final = saldo actual', () => {
  const r = summarizeCashPeriod([], 250, mxDayStart('2026-12-11'));
  assert.equal(r.opening, 250);
  assert.equal(r.closing, 250);
  assert.equal(r.rows.length, 0);
});

test('reportRangeError valida el periodo', () => {
  assert.equal(reportRangeError('2026-12-01', '2026-12-16'), null);
  assert.match(reportRangeError('2026-12-16', '2026-12-01')!, /antes/);
  assert.match(reportRangeError('2024-01-01', '2026-01-01')!, /un año/);
  assert.match(reportRangeError('16/12/2026', '2026-12-16')!, /fechas/);
  assert.equal(mxDayStart('2026-12-16').toISOString(), '2026-12-16T06:00:00.000Z');
});

test('movementKind clasifica los movimientos', () => {
  assert.equal(movementKind({ type: 'INCOME', bookingId: 'b1' }), 'COBRO');
  assert.equal(movementKind({ type: 'INCOME' }), 'INGRESO');
  assert.equal(movementKind({ type: 'TRANSFER' }), 'ENTREGA');
  assert.equal(movementKind({ type: 'EXPENSE', supplierPayment: true }), 'PAGO_PROVEEDOR');
  assert.equal(movementKind({ type: 'EXPENSE' }), 'EGRESO');
});

test('csvCell: comillas y sin formulas de Excel', () => {
  assert.equal(csvCell('Hola, "mundo"'), '"Hola, ""mundo"""');
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell('+52 55'), `"'+52 55"`);
  assert.equal(csvCell(1500.555), '1500.56');
  assert.equal(csvCell(null), '');
});

test('cashReportCsv arma encabezado, filas y entregas en camino', () => {
  const report: CashReport = {
    box: { id: 'b', name: 'Caja de Ana', ownerName: 'Ana López' },
    agency: { name: 'Agencia', phone: null, email: null },
    from: '2026-12-01',
    to: '2026-12-16',
    generatedAt: '2026-12-16T18:00:00Z',
    opening: 0,
    totalIn: 1000,
    totalOut: 0,
    closing: 1000,
    pending: [{ amount: 500, toName: 'BBVA', createdAt: '2026-12-15T18:00:00Z' }],
    rows: [{ id: '1', date: '2026-12-02T18:00:00Z', kind: 'COBRO', description: 'Abono', reference: null, client: 'Juan', folio: 'ABC12345', method: 'CASH', by: 'Ana', amountIn: 1000, amountOut: 0, balance: 1000 }],
  };
  const csv = cashReportCsv(report);
  assert.ok(csv.startsWith('﻿'));
  assert.match(csv, /"Caja de Ana"/);
  assert.match(csv, /"Cobro","Abono","Juan","ABC12345","Efectivo"/);
  assert.match(csv, /Entregas en camino/);
});
