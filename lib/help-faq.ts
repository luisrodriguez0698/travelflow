// Preguntas frecuentes del Centro de ayuda (/ayuda). Respuestas cortas, con el
// camino exacto dentro del sistema. Texto fijo (nunca datos de usuarios).

export interface Faq {
  q: string;
  a: string;
  /** Pantalla a donde lleva el boton "Ir" */
  href?: string;
  /** Palabras extra para la busqueda */
  tags?: string;
}

export const FAQ_GROUPS: { title: string; items: Faq[] }[] = [
  {
    title: 'Empezar',
    items: [
      {
        q: '¿Cómo paso mis clientes de Excel al sistema?',
        a: 'En Clientes toca «Importar» y sube tu archivo de Excel (.xlsx) o CSV. El sistema reconoce las columnas (Nombre, Teléfono, Correo…) y te deja revisarlas antes de importar. Los que ya existen (mismo teléfono o correo) no se duplican. Puedes bajar una plantilla desde la misma ventana.',
        href: '/clients',
        tags: 'importar excel csv lista subir migrar',
      },
      {
        q: '¿Cómo invito a alguien de mi equipo?',
        a: 'En Equipo agrega a la persona con su correo y elige su rol. El rol decide qué apartados ve y qué puede hacer. El número de usuarios depende de tu plan.',
        href: '/users',
        tags: 'usuario vendedor agregar rol permisos',
      },
      {
        q: '¿Dónde pongo el logo y los datos de mi agencia?',
        a: 'En Configuración. Lo que pongas ahí sale en tus PDF, en los links para clientes y en tu página web.',
        href: '/settings',
        tags: 'logo nombre telefono direccion politicas',
      },
    ],
  },
  {
    title: 'Vender y cobrar',
    items: [
      {
        q: '¿Cómo le mando al cliente su estado de cuenta?',
        a: 'Dentro de la venta, activa el «Link para el cliente» y mándalo por WhatsApp. Ahí ve su viaje, lo que ha pagado, lo que falta y las cuentas para depositar. Si quieres, pide un PIN (los últimos dígitos de su teléfono).',
        href: '/sales',
        tags: 'link portal saldo abonos pin mi viaje',
      },
      {
        q: '¿Qué hago con una cotización que el cliente aceptó?',
        a: 'Ábrela y conviértela en venta: no tienes que volver a capturar nada. Si el cliente tocó «Quiero apartar» en su link, te avisamos en tu Inicio.',
        href: '/quotations',
        tags: 'cotizacion convertir venta apartar',
      },
      {
        q: '¿Puedo cambiar los mensajes de WhatsApp?',
        a: 'Sí. En Plantillas editas los mensajes de cobro, seguimiento y viaje. Usan datos como {nombre} o {destino} que se llenan solos.',
        href: '/templates',
        tags: 'mensaje whatsapp plantilla recordatorio',
      },
      {
        q: '¿Me avisan si el pasaporte de un cliente vence?',
        a: 'Sí, si capturas la vigencia del pasaporte en el cliente. En tu Inicio, «Qué hago hoy» te avisa cuando vence antes del viaje o le quedan menos de 6 meses al regresar, con el mensaje de WhatsApp listo.',
        href: '/clients',
        tags: 'pasaporte vigencia vence documento',
      },
    ],
  },
  {
    title: 'Proveedores y dinero',
    items: [
      {
        q: '¿Cómo registro un pago a proveedor en dólares?',
        a: 'Al pagar a un proveedor (desde la venta o en Deudas), activa «Lo pagué en otra moneda», escribe el monto en dólares y el tipo de cambio. El sistema guarda los pesos que salieron de tu cuenta, así tus márgenes son reales.',
        href: '/suppliers/debts',
        tags: 'dolares usd euros tipo de cambio proveedor pago',
      },
      {
        q: '¿Por qué no me deja pagar más de lo que debo al proveedor?',
        a: 'El pago no puede pasar del costo neto de la venta. Si el costo real cambió (por ejemplo, subió el tipo de cambio), primero ajusta el costo neto de la venta y luego registra el pago.',
        href: '/suppliers/debts',
        tags: 'excede deuda costo neto',
      },
    ],
  },
  {
    title: 'Cuenta y seguridad',
    items: [
      {
        q: '¿Cómo descargo un respaldo de mi información?',
        a: 'En Configuración › Respaldo de datos toca «Descargar respaldo»: te llega un .zip con clientes, ventas, abonos, proveedores, bancos, prospectos y gastos fijos, en archivos que abre Excel. Te recomendamos hacerlo una vez al mes.',
        href: '/settings?s=datos',
        tags: 'respaldo backup exportar descargar zip excel',
      },
      {
        q: '¿Qué es la verificación en dos pasos?',
        a: 'Una protección extra: además de tu contraseña, al entrar se pide un código de 6 dígitos de una app en tu celular (Google Authenticator, por ejemplo). Se activa en Mi perfil y es gratis. Guarda tus códigos de respaldo por si pierdes el celular.',
        href: '/profile',
        tags: '2fa seguridad codigo autenticador google authenticator',
      },
      {
        q: 'Olvidé mi contraseña',
        a: 'En la pantalla de entrar toca «¿Olvidaste tu contraseña?» y te mandamos un correo para crear una nueva.',
        tags: 'contraseña recuperar olvide',
      },
      {
        q: '¿Dónde veo mi plan y mis facturas?',
        a: 'En Mi plan ves tu plan, lo que usas, tus pagos y tus facturas. Ahí también capturas tus datos fiscales para que te facturemos.',
        href: '/cuenta',
        tags: 'plan pago factura cfdi rfc suscripcion',
      },
    ],
  },
];
