import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  dayDate,
  dayRanges,
  isItineraryEmpty,
  itineraryToText,
  parseItineraryText,
  policyBlocks,
  rangeLabel,
  sanitizeItinerary,
  smartCase,
  totalDays,
} from '../lib/itinerary';

const sample = fs.readFileSync(new URL('./fixtures/itinerario-brasil.txt', import.meta.url), 'utf8');

test('pegar itinerario: separa titulo, dias, notas, incluye, no incluye y politicas', () => {
  const { itinerary: it, warnings } = parseItineraryText(sample);
  assert.equal(it.title, 'Paquete Internacional Brasil Esencial');
  // El texto salta del DÍA 03 al DÍA 07: se agrega "Días libres" (4 al 6) para que fechas y numeros cuadren
  assert.equal(it.days.length, 6);
  assert.equal(totalDays(it), 8);
  assert.equal(it.days[3].title, 'Días libres');
  assert.equal(it.days[3].span, 3);
  assert.equal(rangeLabel(dayRanges(it.days)[4]), 'Día 7');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /días 4 al 6/);
  assert.equal(it.days[0].title, 'México - Río de Janeiro');
  assert.equal(it.days[5].title, 'Río de Janeiro-Ciudad de México');
  // Lineas cortadas del PDF se unen en un solo parrafo
  assert.ok(it.days[1].description.includes('Recepción por parte su guía en habla hispana'));
  // "Nota importante" y "*Como minimo…" van a la nota del dia
  assert.ok(it.days[2].note?.startsWith('La visita a Corcovado'));
  assert.ok(it.days[4].note?.includes('Como mínimo se necesitan 2 personas'));
  assert.ok(!it.days[4].description.includes('Nota importante'));
  assert.ok(!it.days[4].description.includes('Como mínimo'));
  assert.equal(it.includes.length, 4);
  assert.ok(it.includes[2].endsWith('Visita a Cristo Redentor.'), 'continuacion de linea unida al punto anterior');
  assert.deepEqual(it.excludes.slice(0, 2), ['Seguro de viaje', 'Propinas']);
  const blocks = policyBlocks(it.policies);
  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].heading, 'Politicas de Reservación');
  assert.ok(blocks[0].lines.includes('ANTICIPOS NO SON REEMBOLSABLES'));
});

test('pegar itinerario sin "DÍA 1": no se pierde el texto y avisa', () => {
  const { itinerary, warnings } = parseItineraryText('Llegada a Cancún\nTraslado al hotel.\n\nDía libre en la playa.');
  assert.equal(warnings.length, 1);
  assert.equal(itinerary.days.length, 1);
});

test('smartCase respeta siglas y palabras cortas', () => {
  assert.equal(smartCase('MÉXICO - RÍO DE JANEIRO'), 'México - Río de Janeiro');
  assert.equal(smartCase('VUELO DESDE CDMX (GIG)'), 'Vuelo Desde CDMX (GIG)');
  assert.equal(smartCase('Ya Viene Bien'), 'Ya Viene Bien');
});

test('sanitizeItinerary: solo campos conocidos, texto con limite y null si esta vacio', () => {
  assert.equal(sanitizeItinerary(null), null);
  assert.equal(sanitizeItinerary({ days: [], includes: [''], excludes: [] }), null);
  const clean = sanitizeItinerary({
    title: '  Brasil  ',
    days: [
      { title: 'Día', description: 'x'.repeat(10_000), hack: 1 },
      { title: '', description: '' },
    ],
    includes: ['Vuelo', 5, null],
    excludes: 'no es lista',
    extra: '<script>',
  });
  assert.ok(clean);
  assert.equal(clean.title, 'Brasil');
  assert.equal(clean.days.length, 1);
  assert.equal(clean.days[0].description.length, 4000);
  assert.equal('hack' in clean.days[0], false);
  assert.deepEqual(clean.includes, ['Vuelo']);
  assert.deepEqual(clean.excludes, []);
  assert.equal('extra' in clean, false);
  assert.equal(isItineraryEmpty(clean), false);
});

test('dayDate: dia N = salida + N-1 sin brincar por zona horaria', () => {
  const d = dayDate('2027-05-15T00:00:00.000Z', 7);
  assert.equal(d?.toISOString().slice(0, 10), '2027-05-22');
  assert.equal(dayDate(null, 0), null);
});

const parse = (t: string) => parseItineraryText(t);

test('pegar itinerario de WhatsApp: emojis, *negritas*, rangos, horarios e incluye en una linea', () => {
  const { itinerary: it, warnings } = parse(
    [
      '✈️ *Cancún Mágico 5D/4N*',
      '',
      '📍 *Día 1:* Llegada a Cancún',
      'Recepción en el aeropuerto y traslado al hotel.',
      '🏨 Hotel Riu Caribe',
      '',
      '📍 *Día 2 y 3:* Playa libre',
      'Disfruta del todo incluido en *Riu*.',
      '',
      '📍 *Día 4:* Xcaret',
      '08:00 Salida del hotel',
      '18:00 Show México Espectacular',
      '⚠️ Llevar bloqueador biodegradable',
      '',
      '📍 *Día 5:* Regreso',
      'Traslado al aeropuerto.',
      '',
      '✅ *Incluye:* vuelo redondo, 4 noches todo incluido, traslados y entrada a Xcaret',
      '❌ *No incluye:* propinas, impuesto ambiental',
    ].join('\n'),
  );
  assert.deepEqual(warnings, []);
  assert.equal(it.title, 'Cancún Mágico 5D/4N');
  assert.deepEqual(
    it.days.map((d) => d.title),
    ['Llegada a Cancún', 'Playa libre', 'Xcaret', 'Regreso'],
  );
  assert.equal(it.days[1].span, 2);
  assert.equal(totalDays(it), 5);
  assert.equal(it.days[1].description, 'Disfruta del todo incluido en Riu.');
  assert.ok(it.days[0].description.includes('\n\n🏨 Hotel Riu Caribe'));
  assert.equal(it.days[2].description, '08:00 Salida del hotel\n18:00 Show México Espectacular');
  assert.equal(it.days[2].note, 'Llevar bloqueador biodegradable');
  assert.equal(it.days[3].description, 'Traslado al aeropuerto.');
  assert.deepEqual(it.includes, ['Vuelo redondo', '4 noches todo incluido', 'Traslados', 'Entrada a Xcaret']);
  assert.deepEqual(it.excludes, ['Propinas', 'Impuesto ambiental']);
});

test('pegar itinerario con dias en palabras, ordinales y "Último día"', () => {
  const { itinerary: it } = parse(
    'ITINERARIO\nEuropa Express\n\nPrimer día: Madrid\nLlegada.\n\nSegundo día - Madrid\nVisita.\n\n3er día: Madrid – París\nTren.\n\nÚltimo día: Regreso\nVuelo.\n\nServicios incluidos:\nVuelo redondo\nHoteles 4*\nDesayunos diarios\n\nEl precio no incluye:\n- Propinas\n\nPolíticas de cancelación\nNo reembolsable.',
  );
  assert.equal(it.title, 'Europa Express');
  assert.deepEqual(
    it.days.map((d) => d.title),
    ['Madrid', 'Madrid', 'Madrid – París', 'Regreso'],
  );
  assert.deepEqual(it.includes, ['Vuelo redondo', 'Hoteles 4*', 'Desayunos diarios']);
  assert.deepEqual(it.excludes, ['Propinas']);
  assert.equal(it.policies, 'Políticas de cancelación\nNo reembolsable.');
  for (const [text, n] of [
    ['D1 - Lima\nx\nD2 - Cusco\ny', 2],
    ['Día uno: Lima\nx\nDía dos: Cusco\ny', 2],
    ['1° día: Lima\nx\n2° día: Cusco\ny', 2],
    ['DAY 1 | Lima\nx\nDAY 2 | Cusco\ny', 2],
    ['Décimo día: Lima\nx', 2], // del 1 al 9 quedan como "Días libres"
  ] as const) {
    assert.equal(parse(text).itinerary.days.length, n, text);
  }
  // "1 día libre" o "Día libre" a media descripcion no son encabezados
  assert.equal(parse('Día 1: Cancún\n1 día libre en la playa.\nDía libre para descansar.').itinerary.days.length, 1);
});

test('pegar itinerario con rangos: "Días 2 al 4" es una sola entrada y las politicas no crean dias', () => {
  const { itinerary: it } = parse(
    'DÍA 1. CDMX - CANCÚN\nVuelo.\n\nDÍAS 2 AL 4. CANCÚN\nPlaya.\n\nDÍA 5. CANCÚN - CDMX\nRegreso.\n\nINCLUYE\n• Vuelo\n\nPOLÍTICAS\nDías 30 a 15 antes de la salida: 50% de penalización.\nDía 6 sin reembolso.',
  );
  assert.equal(it.days.length, 3);
  assert.equal(it.days[1].span, 3);
  assert.deepEqual(dayRanges(it.days), [
    { from: 1, to: 1 },
    { from: 2, to: 4 },
    { from: 5, to: 5 },
  ]);
  assert.equal(rangeLabel({ from: 2, to: 4 }), 'Días 2 al 4');
  assert.equal(rangeLabel({ from: 2, to: 3 }), 'Días 2 y 3');
  assert.ok(it.policies?.includes('Día 6 sin reembolso.'));
  assert.equal(parse('Día 1: Llegada\nx\nDías 2, 3 y 4: Playa\nx').itinerary.days[1].span, 3);
  // "Día 1 - 12 de marzo" es una fecha, no un rango del 1 al 12
  assert.equal(parse('Día 1 - 12 de marzo: Llegada\nx').itinerary.days[0].span, undefined);
});

test('pegar itinerario por fechas: dias por fecha, huecos como dia libre y sin precios', () => {
  const { itinerary: it, warnings } = parse(
    'Viaje a Chiapas\n\nLunes 12 de marzo: Llegada a Tuxtla\nTraslado.\n\nMartes 13 de marzo - Cañón del Sumidero\nPaseo en lancha por la tarde\nlunes de mercado.\n\nJueves 15 de marzo: Regreso\nVuelo.\n\nPRECIO POR PERSONA\nDoble $12,500\n\nNo incluido: propinas.',
  );
  assert.equal(it.title, 'Viaje a Chiapas');
  assert.deepEqual(
    it.days.map((d) => d.title),
    ['Llegada a Tuxtla', 'Cañón del Sumidero', 'Día libre', 'Regreso'],
  );
  assert.ok(it.days[1].description.includes('lunes de mercado'));
  assert.deepEqual(it.excludes, ['Propinas']);
  assert.ok(!JSON.stringify(it).includes('12,500'));
  assert.equal(warnings.length, 3);
});

test('pegar itinerario como lista numerada y con hoteles previstos', () => {
  const lista = parse(
    'Riviera Maya\nItinerario:\n1. Llegada a Cancún\n2. Tour a Tulum\n3. Día libre\n4. Regreso\n\nIncluye: hotel, traslados, tour\nNo incluye: vuelos',
  ).itinerary;
  assert.equal(lista.title, 'Riviera Maya');
  assert.deepEqual(
    lista.days.map((d) => d.title),
    ['Llegada a Cancún', 'Tour a Tulum', 'Día libre', 'Regreso'],
  );
  assert.deepEqual(lista.includes, ['Hotel', 'Traslados', 'Tour']);
  assert.deepEqual(lista.excludes, ['Vuelos']);

  const peru = parse('D1 - Lima\nLlegada.\nD2 - Cusco\nVuelo.\nHOTELES PREVISTOS\nLima: Casa Andina\nCusco: Tierra Viva').itinerary;
  assert.deepEqual(peru.includes, ['Hotel en Lima: Casa Andina', 'Hotel en Cusco: Tierra Viva']);
});

test('pegar itinerario: titulo largo se parte e "Incluye" de un dia se queda en ese dia', () => {
  const { itinerary: it } = parse(
    'Día 1: Llegada a Cancún. Traslado al hotel y tarde libre para disfrutar de la playa y las instalaciones.\nDía 2: Tour a Isla Mujeres\nIncluye: comida buffet y snorkel\nDía 3: Regreso\nIncluye: vuelo redondo, hotel y traslados',
  );
  assert.equal(it.days[0].title, 'Llegada a Cancún');
  assert.ok(it.days[0].description.startsWith('Traslado al hotel'));
  assert.equal(it.days[1].description, 'Incluye: comida buffet y snorkel');
  assert.deepEqual(it.includes, ['Vuelo redondo', 'Hotel', 'Traslados']);
});

test('el texto copiado para WhatsApp se puede volver a pegar igual', () => {
  const { itinerary } = parse(sample);
  const again = parse(itineraryToText(itinerary)).itinerary;
  assert.deepEqual(
    again.days.map((d) => [d.title, d.span, d.note]),
    itinerary.days.map((d) => [d.title, d.span, d.note]),
  );
  assert.deepEqual(again.includes, itinerary.includes);
  assert.deepEqual(again.excludes, itinerary.excludes);
});

test('sanitizeItinerary: span entero entre 2 y 30', () => {
  const it = sanitizeItinerary({
    days: [
      { title: 'a', span: 3.7 },
      { title: 'b', span: 1 },
      { title: 'c', span: '999' },
      { title: 'd', span: 'x' },
    ],
  });
  assert.deepEqual(
    it?.days.map((d) => d.span),
    [3, undefined, 30, undefined],
  );
});
