'use client';

import { InfoHint } from '@/components/info-hint';

// Ayudas ⓘ de los formularios de venta y cotizacion (nueva y editar).
// Un solo lugar para el texto: los 4 formularios usan <FormHint k="..." />.

const HINTS = {
  client: {
    title: 'Cliente',
    body: (
      <>
        <p>A quién le vendes. Búscalo por nombre o teléfono.</p>
        <p>
          Si es nuevo, créalo con <b>+</b>: solo hace falta el nombre. Si venía de <b>Prospectos</b>, ya queda ligado.
        </p>
      </>
    ),
  },
  dates: {
    title: 'Fechas del viaje',
    body: (
      <p>
        Salida y regreso del cliente. Con ellas el viaje aparece en el <b>Calendario</b> y en «Quién viaja pronto» de la Torre de control.
      </p>
    ),
  },
  price: {
    title: 'Precio de venta',
    body: (
      <>
        <p>
          Lo que <b>el cliente te paga</b> en total.
        </p>
        <p>
          Si los servicios tienen su propio precio de venta, aquí se suma solo. No puede ser menor al <b>costo neto</b> (lo que pagas a
          proveedores).
        </p>
      </>
    ),
  },
  profit: {
    title: 'Ganancia',
    body: (
      <>
        <p>
          <b>Precio de venta − costo neto</b>. Es lo que le queda a la agencia antes de comisiones y gastos fijos.
        </p>
        <p>
          El <b>margen</b> es la ganancia en porcentaje <b>sobre el costo</b> (costo $10,000 y ganancia $2,000 = 20%).
        </p>
      </>
    ),
  },
  paymentType: {
    title: 'Tipo de pago',
    body: (
      <>
        <p>
          <b>Contado</b>: el cliente paga todo ahora.
        </p>
        <p>
          <b>Crédito</b>: deja un anticipo (o nada) y el resto en pagos. Te avisamos cuando se acerque o se pase cada fecha.
        </p>
      </>
    ),
  },
  downPayment: {
    title: 'Anticipo',
    body: <p>Lo que el cliente paga hoy para apartar. El resto se divide en el plan de pagos. Puede ser 0.</p>,
  },
  numberOfPayments: {
    title: 'Número de pagos',
    body: <p>En cuántos pagos se divide lo que falta después del anticipo. Abajo ves el plan y puedes cambiar el monto de cada uno.</p>,
  },
  frequency: {
    title: 'Frecuencia',
    body: (
      <>
        <p>
          <b>Quincenal</b>: días 15 y fin de mes. <b>Mensual</b>: una vez al mes.
        </p>
        <p>
          <b>Personalizado</b>: tú eliges la fecha de cada pago (útil si el cliente cobra en fechas raras).
        </p>
      </>
    ),
  },
  firstPayment: {
    title: 'Primer pago',
    body: <p>Desde cuándo empieza a pagar. Procura que el último pago quede antes de la fecha de salida.</p>,
  },
  expiration: {
    title: 'Vigencia',
    body: <p>Hasta qué día respetas este precio. Después, la cotización aparece como vencida y el cliente ya no puede apartar desde su link.</p>,
  },
  services: {
    title: 'Servicios del paquete',
    body: (
      <>
        <p>Cada cosa que incluye el viaje: hotel, vuelo, tour, traslado…</p>
        <p>
          En cada servicio pon su <b>costo</b> (lo que pagas) y su <b>proveedor</b>: así sabemos cuánto le debes y la ganancia sale sola.
        </p>
      </>
    ),
  },
  netCost: {
    title: 'Costo neto',
    body: <p>La suma de lo que pagas a proveedores por todos los servicios. El cliente nunca lo ve.</p>,
  },
  supplier: {
    title: 'Proveedor',
    body: (
      <>
        <p>A quién le pagas este servicio (hotel, aerolínea, mayorista).</p>
        <p>
          Al guardar la venta, su costo queda como deuda en <b>Proveedores › Lo que debo</b>.
        </p>
      </>
    ),
  },
  supplierDeadline: {
    title: 'Fecha límite del proveedor',
    body: <p>Hasta cuándo tienes para pagarle. Desde 3 días antes aparece en tu <b>Inicio › Qué hago hoy</b> y en el semáforo de deudas.</p>,
  },
  account: {
    title: 'Cuenta donde entra el dinero',
    body: (
      <>
        <p>La cuenta de banco donde recibes este pago. Si te pagaron en <b>efectivo</b>, elige tu caja (💵): el dinero queda a tu nombre hasta que lo entregues desde <b>Efectivo</b>.</p>
        <p>Así tus cuentas cuadran con lo que realmente tienes.</p>
      </>
    ),
  },
} as const;

export type FormHintKey = keyof typeof HINTS;

export function FormHint({ k, side, align }: { k: FormHintKey; side?: 'top' | 'bottom' | 'left' | 'right'; align?: 'start' | 'center' | 'end' }) {
  const h = HINTS[k];
  return (
    <InfoHint title={h.title} side={side} align={align}>
      {h.body}
    </InfoHint>
  );
}
