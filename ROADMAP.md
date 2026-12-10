# TravelFlow: ideas para después

Funciones que ya decidimos hacer más adelante, con lo que hay que resolver antes de empezar.

---

## 1. Pago en línea desde el link del cliente

**Idea:** en «Mi viaje» (`/v/…`) el cliente ve un botón **Pagar con tarjeta**. El abono se registra solo en la venta y en el banco de la agencia.

**Por qué esperar:** la pasarela le cobra una comisión a la agencia (alrededor de 3.6 % + IVA por cobro con tarjeta en México) y hoy el sistema no la contempla.

**Qué hay que decidir y construir:**

- **Pasarela:**
  - **Stripe Connect:** cada agencia conecta su propia cuenta; el dinero no pasa por TravelFlow.
  - **Mercado Pago:** muy usado en México; acepta OXXO y meses sin intereses.
- **Quién absorbe la comisión:**
  - la agencia (el abono entra completo, la comisión va como gasto),
  - o el cliente (se suma un cargo por pago con tarjeta).

  Que lo elija cada agencia en Configuración.
- **Registro automático:**
  - El webhook de la pasarela marca el abono como pagado y crea el ingreso en el banco.
  - La comisión se registra como egreso aparte, en una categoría nueva, para que los márgenes sean reales.
- **Conciliación:** lo que deposita la pasarela llega días después y sin la comisión. Hace falta una cuenta "Pasarela" con su transferencia al banco.
- **Meses sin intereses:** la pasarela cobra más. Que la agencia decida si los ofrece.
- **Plan:** probablemente solo en Pro.
- **Seguridad:** el link del cliente es público con token y PIN. El cobro debe crearse del lado del servidor, con el monto pendiente real, nunca con un monto que mande el navegador.

---

## 2. CRM para WhatsApp

**Idea:** una bandeja dentro de TravelFlow con las conversaciones de WhatsApp de la agencia, ligadas a sus prospectos y clientes.

**Lo que existe hoy:** el sistema arma mensajes con plantillas y abre WhatsApp (Web o la app) con el texto listo. No lee ni envía mensajes por su cuenta.

**Qué hay que resolver:**

- **API oficial:** WhatsApp Business Platform (Cloud API de Meta). Cada agencia necesita:
  - un número que no esté usando en la app normal de WhatsApp,
  - su cuenta de Meta Business verificada.
- **Costos:** Meta cobra por conversación iniciada por la empresa (marketing, utilidad, autenticación). Las respuestas dentro de 24 h a un mensaje del cliente son gratis. Hay que decidir si el costo se le pasa a la agencia o se incluye en el plan.
- **Plantillas aprobadas:** los mensajes que inicia la agencia (recordatorio de pago, cotización) deben ser plantillas aprobadas por Meta. Las de TravelFlow (`/templates`) tendrían que registrarse.
- **Construir:**
  - **Bandeja compartida:** conversaciones por agente, sin leer, asignar a alguien del equipo.
  - **Liga automática:** un número nuevo crea un prospecto; un número conocido abre su cliente o venta.
  - **Envíos automáticos:** recordatorios de abono y aviso de "tu cotización está lista", respetando las plantillas.
  - **Webhook de Meta:** recibe los mensajes y los estados (entregado, leído).
- **Alternativa más barata:** proveedores como Twilio o 360dialog simplifican el alta, pero suman su propio costo.
- **Plan:** probablemente solo en Pro o como complemento de pago.

---

## 3. Otras mejoras que salieron en el camino

- **Tipo de cambio, segunda parte:** hoy el pago a proveedor en dólares guarda los pesos reales, pero no puede pasar del costo neto de la venta. Mejora: si por el tipo de cambio se paga más, que ofrezca ajustar el costo neto en el mismo paso.
- **Reseñas propias:** hoy al regreso del viaje se pide la reseña con el link de Google o Facebook de la agencia. Se podría agregar un formulario de TravelFlow cuyas respuestas, una vez aprobadas, salgan en la web de la agencia.
- **Verificación en dos pasos obligatoria:** hoy es opcional para todos. Se podría exigir a quien administra cada agencia.
