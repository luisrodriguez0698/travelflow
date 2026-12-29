import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstItemDateProblem, hotelNights, itemDateProblems, itemDbDates, nightsBetween } from '../lib/item-dates';

// Mediodia local para no depender de la zona del servidor
const d = (m: number, day: number, y = 2027) => new Date(y, m - 1, day, 12);
const trip = { start: d(7, 1), end: d(7, 10) };

test('noches entre entrada y salida', () => {
  assert.equal(nightsBetween(d(7, 1), d(7, 4)), 3);
  assert.equal(nightsBetween(d(7, 1).toISOString(), d(7, 2).toISOString()), 1);
  assert.equal(nightsBetween(null, d(7, 2)), null);
  assert.equal(hotelNights({ type: 'HOTEL', checkIn: d(7, 2), checkOut: d(7, 5) }), 3);
  assert.equal(hotelNights({ type: 'TOUR', checkIn: d(7, 2), checkOut: d(7, 5) }), null);
});

test('habitacion: fechas obligatorias si el viaje tiene salida', () => {
  assert.deepEqual(itemDateProblems({ type: 'HOTEL', checkIn: d(7, 1), checkOut: d(7, 4) }, trip), []);
  assert.match(itemDateProblems({ type: 'HOTEL' }, trip)[0], /Faltan las fechas/);
  // Sin fechas de viaje no se exigen
  assert.deepEqual(itemDateProblems({ type: 'HOTEL' }, {}), []);
});

test('habitacion: dentro del viaje y salida despues de la entrada', () => {
  assert.match(itemDateProblems({ type: 'HOTEL', checkIn: d(6, 30), checkOut: d(7, 3) }, trip)[0], /antes de la salida del viaje/);
  assert.match(itemDateProblems({ type: 'HOTEL', checkIn: d(7, 8), checkOut: d(7, 11) }, trip)[0], /después del regreso/);
  assert.match(itemDateProblems({ type: 'HOTEL', checkIn: d(7, 5), checkOut: d(7, 5) }, trip)[0], /al menos un día/);
  // Ultimo dia del viaje como salida: valido
  assert.deepEqual(itemDateProblems({ type: 'HOTEL', checkIn: d(7, 7), checkOut: d(7, 10) }, trip), []);
});

test('tour, vuelo y transporte dentro del viaje', () => {
  assert.deepEqual(itemDateProblems({ type: 'TOUR', tourDate: d(7, 5) }, trip), []);
  assert.deepEqual(itemDateProblems({ type: 'TOUR' }, trip), []);
  assert.match(itemDateProblems({ type: 'TOUR', tourDate: d(7, 12) }, trip)[0], /tour/);
  assert.match(itemDateProblems({ type: 'FLIGHT', serviceDate: d(6, 29) }, trip)[0], /ida/);
  assert.match(
    itemDateProblems({ type: 'TRANSFER', direction: 'IDA_Y_VUELTA', serviceDate: d(7, 5), returnServiceDate: d(7, 3) }, trip)[0],
    /regreso es antes/,
  );
});

test('primer problema con el nombre del servicio', () => {
  const msg = firstItemDateProblem(
    [
      { type: 'TOUR', tourDate: d(7, 2) },
      { type: 'HOTEL', roomType: 'Doble' },
    ],
    trip,
  );
  assert.match(msg ?? '', /^Habitación Doble: Faltan/);
  assert.equal(firstItemDateProblem([], trip), null);
});

test('solo se guardan las fechas que aplican al tipo', () => {
  const tour = itemDbDates({ type: 'TOUR', checkIn: d(7, 1), serviceDate: d(7, 2) });
  assert.deepEqual(tour, { checkIn: null, checkOut: null, serviceDate: null, returnServiceDate: null });
  const oneWay = itemDbDates({ type: 'FLIGHT', direction: 'IDA', serviceDate: d(7, 1), returnServiceDate: d(7, 9) });
  assert.equal(oneWay.returnServiceDate, null);
  assert.ok(oneWay.serviceDate instanceof Date);
  assert.equal(itemDbDates({ type: 'HOTEL', checkIn: 'no-es-fecha' }).checkIn, null);
});
