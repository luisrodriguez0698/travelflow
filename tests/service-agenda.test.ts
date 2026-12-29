import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildItineraryFromServices, eventsForRange, serviceAgenda } from '../lib/service-agenda';

// Mediodia local para no depender de la zona del servidor
const d = (m: number, day: number) => new Date(2027, m - 1, day, 12);
// Hora guardada sin fecha (como el formulario): 10:30 en Mexico = 16:30 UTC
const t = (h: number, min = 0) => new Date(Date.UTC(1970, 0, 1, h + 6, min));

const items = [
  { type: 'HOTEL', hotelName: 'Riu Palace', checkIn: d(7, 4), checkOut: d(7, 7) },
  { type: 'HOTEL', hotel: { name: 'Hotel Xcaret' }, checkIn: d(7, 7), checkOut: d(7, 10) },
  {
    type: 'FLIGHT',
    origin: 'MEX',
    flightDestination: 'CUN',
    airline: 'Volaris',
    flightNumber: 'Y4 1',
    direction: 'IDA_Y_VUELTA',
    serviceDate: d(7, 4),
    departureTime: t(10, 30),
    returnServiceDate: d(7, 10),
    returnDepartureTime: t(18),
  },
  { type: 'TOUR', tourName: 'Chichén Itzá', tourDate: d(7, 5) },
  { type: 'TRANSFER', origin: 'Aeropuerto', flightDestination: 'Hotel', direction: 'IDA', serviceDate: d(7, 4) },
  { type: 'TOUR', tourName: 'Sin fecha' },
];

test('agenda: eventos por dia, ordenados por hora', () => {
  const events = serviceAgenda(items, d(7, 4));
  const day0 = events.filter((e) => e.day === 0).map((e) => [e.time, e.text]);
  assert.deepEqual(day0, [
    ['10:30', 'Vuelo MEX → CUN (Volaris Y4 1)'],
    [null, 'Traslado Aeropuerto → Hotel'],
    [null, 'Check-in en Riu Palace'],
  ]);
  assert.deepEqual(
    events.filter((e) => e.day === 3).map((e) => e.text),
    ['Check-out de Riu Palace', 'Check-in en Hotel Xcaret'],
  );
  const last = events.filter((e) => e.day === 6);
  assert.equal(last[0].text, 'Check-out de Hotel Xcaret');
  assert.equal(last[1].text, 'Vuelo de regreso CUN → MEX (Volaris)');
  assert.equal(last[1].time, '18:00');
  assert.ok(!events.some((e) => e.text === 'Sin fecha'));
  assert.deepEqual(serviceAgenda(items, null), []);
  assert.equal(eventsForRange(events, 2, 2)[0].text, 'Chichén Itzá');
});

test('armar desde los servicios: llena hasta el regreso', () => {
  const { itinerary, added, filled } = buildItineraryFromServices(null, { items, departure: d(7, 4), returnDate: d(7, 10), destination: 'Cancún' });
  assert.equal(added, 7);
  assert.equal(filled, 0);
  assert.deepEqual(
    itinerary.days.map((x) => x.title),
    ['Llegada a Cancún', 'Chichén Itzá', 'Día libre', 'Cambio a Hotel Xcaret', 'Día libre', 'Día libre', 'Regreso a casa'],
  );
  assert.equal(itinerary.days[0].description, 'Llegada al destino y registro en Riu Palace.');
});

test('armar desde los servicios: nunca pisa lo escrito', () => {
  const current = {
    title: 'Mi paquete',
    days: [
      { title: 'Llegada VIP', description: 'Recepción con champaña' },
      { title: '', description: '' },
      { title: 'Playa', description: '', span: 2 },
    ],
    includes: ['Vuelo'],
    excludes: [],
  };
  const { itinerary, added, filled } = buildItineraryFromServices(current, { items, departure: d(7, 4), returnDate: d(7, 10) });
  assert.equal(filled, 1);
  assert.equal(added, 3);
  assert.equal(itinerary.days[0].title, 'Llegada VIP');
  assert.equal(itinerary.days[1].title, 'Chichén Itzá');
  assert.deepEqual(itinerary.days[2], { title: 'Playa', description: '', span: 2 });
  assert.equal(itinerary.days[3].title, 'Día libre');
  assert.equal(itinerary.days[5].title, 'Regreso a casa');
  assert.deepEqual(itinerary.includes, ['Vuelo']);
  assert.equal(itinerary.title, 'Mi paquete');
  // Ya completo: no hay nada que armar
  const again = buildItineraryFromServices(itinerary, { items, departure: d(7, 4), returnDate: d(7, 10) });
  assert.equal(again.added + again.filled, 0);
});
