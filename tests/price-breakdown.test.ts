import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allItemsPriced, normalizePriceDisplay, priceBreakdown, showsItems, showsTotal } from '../lib/price-breakdown';

// Mediodia en Mexico para no depender de la zona del servidor
const d = (m: number, day: number) => new Date(Date.UTC(2027, m - 1, day, 18));

test('modo de precio: solo valores conocidos, el resto es TOTAL', () => {
  assert.equal(normalizePriceDisplay('ITEMS'), 'ITEMS');
  assert.equal(normalizePriceDisplay('BOTH'), 'BOTH');
  assert.equal(normalizePriceDisplay('items'), 'TOTAL');
  assert.equal(normalizePriceDisplay(undefined), 'TOTAL');
  assert.equal(normalizePriceDisplay({ $ne: 1 }), 'TOTAL');
  assert.equal(showsTotal('ITEMS'), false);
  assert.equal(showsItems('TOTAL'), false);
  assert.equal(showsTotal('BOTH') && showsItems('BOTH'), true);
});

test('desglose: un renglon por servicio con precio, sin costos', () => {
  const lines = priceBreakdown([
    {
      type: 'HOTEL',
      salePrice: 4748,
      hotelName: 'Riu Palace',
      roomType: 'Doble',
      plan: 'Todo incluido',
      numNights: 3,
      numAdults: 2,
      checkIn: d(7, 4),
      checkOut: d(7, 7),
    },
    {
      type: 'FLIGHT',
      salePrice: '3200',
      origin: 'MEX',
      flightDestination: 'CUN',
      airline: 'Volaris',
      direction: 'IDA_Y_VUELTA',
      serviceDate: d(7, 4),
      returnServiceDate: d(7, 11),
    },
    { type: 'TOUR', salePrice: null, tourName: 'Xcaret' },
    { type: 'TRANSFER', salePrice: 0, origin: 'Aeropuerto', flightDestination: 'Hotel', direction: 'IDA' },
  ]);
  assert.equal(lines.length, 3);
  assert.deepEqual(lines[0], { kind: 'HOTEL', title: 'Riu Palace · Doble', detail: 'Todo incluido · 3 noches · 4 jul → 7 jul · 2 adultos', price: 4748 });
  assert.equal(lines[1].title, 'Vuelo MEX → CUN');
  assert.equal(lines[1].detail, 'Volaris · Ida y vuelta · 4 jul → 11 jul');
  assert.equal(lines[1].price, 3200);
  assert.equal(lines[2].kind, 'TRANSFER');
  assert.equal(lines[2].price, 0);
  assert.ok(lines.every((l) => !('cost' in l)));
});

test('todos con precio: requisito para mostrar precio por servicio', () => {
  assert.equal(allItemsPriced([{ salePrice: 10 }, { salePrice: 0 }]), true);
  assert.equal(allItemsPriced([{ salePrice: 10 }, { salePrice: null }]), false);
  assert.equal(allItemsPriced([]), false);
});

test('plantilla: guarda el modo de precio solo con valores validos', async () => {
  const { templateSchema } = await import('../lib/package-template');
  const base = { name: 'Cancún', items: [] };
  assert.equal(templateSchema.parse({ ...base, priceDisplay: 'BOTH' }).priceDisplay, 'BOTH');
  assert.equal(templateSchema.parse(base).priceDisplay, undefined);
  assert.equal(templateSchema.safeParse({ ...base, priceDisplay: 'GRATIS' }).success, false);
});
