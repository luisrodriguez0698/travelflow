import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSaveLabel } from '../lib/save-words';
import { listMounted, recordOwnChange, takeOwnChanges } from '../lib/own-changes';
import { describeService, servicesSummary } from '../lib/service-describe';

test('palomita: solo botones de guardar (o submit con texto)', () => {
  assert.equal(isSaveLabel('Guardar cambios'), true);
  assert.equal(isSaveLabel('  Crear Cliente '), true);
  assert.equal(isSaveLabel('Registrar abono'), true);
  assert.equal(isSaveLabel('Cancelar'), false);
  assert.equal(isSaveLabel('Copiar link'), false);
  assert.equal(isSaveLabel('Listo', 'submit'), true);
  assert.equal(isSaveLabel('', 'submit'), false);
});

test('fila iluminada: el cambio propio se entrega una vez a su lista', () => {
  const t0 = 1_000_000;
  recordOwnChange('sales', 'v1', t0);
  recordOwnChange('clients', 'c1', t0);
  assert.deepEqual(takeOwnChanges(['quotations'], t0 + 1000), []);
  assert.deepEqual(takeOwnChanges(['sales'], t0 + 1000), ['v1']);
  assert.deepEqual(takeOwnChanges(['sales'], t0 + 2000), [], 'ya se entrego');
  assert.deepEqual(takeOwnChanges(['clients'], t0 + 1000), ['c1']);
});

test('fila iluminada: lo de hace mas de 2 minutos se olvida', () => {
  const t0 = 2_000_000;
  recordOwnChange('suppliers', 's1', t0);
  assert.deepEqual(takeOwnChanges(['suppliers'], t0 + 3 * 60_000), []);
});

test('fila iluminada: con la lista abierta no se guarda (ella lo ilumina al momento)', () => {
  const t0 = 3_000_000;
  const close = listMounted(['sales']);
  recordOwnChange('sales', 'v2', t0);
  close();
  assert.deepEqual(takeOwnChanges(['sales'], t0 + 1000), []);
  recordOwnChange('sales', 'v3', t0);
  assert.deepEqual(takeOwnChanges(['sales'], t0 + 1000), ['v3']);
});

test('servicios: detalle de hotel, vuelo y traslado', () => {
  const hotel = describeService({
    type: 'HOTEL',
    hotel: { name: 'Riu Palace' },
    roomType: 'Doble',
    plan: 'Todo incluido',
    numAdults: 2,
    numChildren: 1,
    checkIn: new Date(2027, 1, 13),
    checkOut: new Date(2027, 1, 18),
  });
  assert.equal(hotel.title, 'Riu Palace');
  assert.equal(hotel.lines[0], 'Habitación Doble · Todo incluido');
  assert.match(hotel.lines[1], /5 noches$/);
  assert.equal(hotel.lines[2], '2 adultos, 1 menor');

  const flight = describeService({
    type: 'FLIGHT',
    airline: 'Aeroméxico',
    flightNumber: 'AM 512',
    origin: 'GDL',
    flightDestination: 'CUN',
    direction: 'IDA_Y_VUELTA',
    flightClass: 'BUSINESS',
  });
  assert.equal(flight.title, 'Aeroméxico AM 512');
  assert.deepEqual(flight.lines.slice(0, 2), ['GDL → CUN', 'Ida y vuelta · Business']);

  assert.equal(describeService({ type: 'TRANSFER', transportType: 'SPRINTER' }).title, 'Traslado en sprinter');
  assert.equal(describeService({ type: 'OTHER' }).title, 'Otro servicio');
});

test('servicios: resumen corto para el celular', () => {
  assert.equal(servicesSummary([{ type: 'HOTEL' }, { type: 'FLIGHT' }, { type: 'TRANSFER' }, { type: 'TRANSFER' }]), 'Hotel · Vuelo · 2 traslados');
  assert.equal(servicesSummary([]), '');
});
