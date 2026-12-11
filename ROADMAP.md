# NIIX: ideas para después

Funciones que ya decidimos hacer más adelante, con lo que hay que resolver antes de empezar.

---

## 1. Pago en línea desde el link del cliente

**Idea:** en «Mi viaje» (`/v/…`) el cliente ve un botón **Pagar con tarjeta**. El abono se registra solo en la venta y en el banco de la agencia.

**Por qué esperar:** la pasarela le cobra una comisión a la agencia (alrededor de 3.6 % + IVA por cobro con tarjeta en México) y hoy el sistema no la contempla.

**Qué hay que decidir y construir:**

- **Pasarela:**
  - **Stripe Connect:** cada agencia conecta su propia cuenta; el dinero no pasa por NIIX.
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

**Idea:** una bandeja dentro de NIIX con las conversaciones de WhatsApp de la agencia, ligadas a sus prospectos y clientes.

**Lo que existe hoy:** el sistema arma mensajes con plantillas y abre WhatsApp (Web o la app) con el texto listo. No lee ni envía mensajes por su cuenta.

**Qué hay que resolver:**

- **API oficial:** WhatsApp Business Platform (Cloud API de Meta). Cada agencia necesita:
  - un número que no esté usando en la app normal de WhatsApp,
  - su cuenta de Meta Business verificada.
- **Costos:** Meta cobra por conversación iniciada por la empresa (marketing, utilidad, autenticación). Las respuestas dentro de 24 h a un mensaje del cliente son gratis. Hay que decidir si el costo se le pasa a la agencia o se incluye en el plan.
- **Plantillas aprobadas:** los mensajes que inicia la agencia (recordatorio de pago, cotización) deben ser plantillas aprobadas por Meta. Las de NIIX (`/templates`) tendrían que registrarse.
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
- **Reseñas propias:** hoy al regreso del viaje se pide la reseña con el link de Google o Facebook de la agencia. Se podría agregar un formulario de NIIX cuyas respuestas, una vez aprobadas, salgan en la web de la agencia.
- **Verificación en dos pasos obligatoria:** hoy es opcional para todos. Se podría exigir a quien administra cada agencia.

---

## 4. Dominio propio de NIIX (cuando se compre)

El nombre visible ya es NIIX. Lo técnico sigue apuntando a `travelflow.up.railway.app` y todo funciona así. Estos pasos van **cuando compres el dominio**. Abajo se usa `niix.mx` como ejemplo.

> **Regla de oro:** no quites el dominio viejo de Railway. Siguen apuntando a él:
> - los links ya enviados (portal del cliente, cotizaciones, calendarios suscritos, invitaciones),
> - los dominios propios de las agencias.

### 4.1 Railway (servidor)
1. En el servicio, **Settings › Networking › Custom Domain**, agrega `niix.mx` y `www.niix.mx`. Railway te da los registros DNS (CNAME); ponlos donde compraste el dominio.
2. Opcional, para las páginas de agencias tipo `agencia.niix.mx`: agrega también `*.niix.mx`. El comodín depende del plan de Railway.
3. Espera a que el certificado SSL aparezca como activo.
4. En **Variables**, cambia (ninguna es secreta):
   - `NEXTAUTH_URL=https://niix.mx`
   - `NEXT_PUBLIC_APP_HOSTNAME=niix.mx`
   - `VAPID_SUBJECT=mailto:soporte@niix.mx`
5. Redeploy.

**Al hacer el cambio:**
- Las sesiones abiertas son del dominio viejo, así que todos tendrán que **volver a iniciar sesión**.
- Quien instaló la app (PWA) debe instalarla de nuevo desde el dominio nuevo.
- Quien tenía notificaciones push activas debe activarlas otra vez.

### 4.2 Correo de soporte
1. Crea el buzón `soporte@niix.mx`. Opciones:
   - **Cloudflare Email Routing** (gratis, reenvía a tu Gmail),
   - **Zoho Mail** (gratis),
   - **Google Workspace** (de paga).
2. Avísame para cambiar `soporte@travelflow.app` en el código: ayuda, pie de la landing, términos y privacidad base, y el valor por defecto del push.
3. Si editaste términos o privacidad en **/admin/ajustes**, cambia ahí el correo a mano, porque ese texto está guardado en la base de datos.

### 4.3 Brevo (correos que envía el sistema)
1. En Brevo ve a **Senders, Domains & Dedicated IPs › Domains › Add a domain** y agrega `niix.mx`.
2. Copia en tu DNS los registros que te da: código de Brevo (TXT), **DKIM** y **DMARC**. Sin esto, los correos llegan a spam.
3. Espera a que salga "Authenticated" y crea el remitente, por ejemplo `hola@niix.mx`.
4. En Railway cambia `BREVO_SENDER_EMAIL=hola@niix.mx`. El nombre del remitente ya dice NIIX.

### 4.4 Stripe
1. Ve a **Developers › Webhooks**, abre el endpoint actual y **edita la URL** a `https://niix.mx/api/billing/webhook`.
   - Si editas el mismo endpoint, el secreto `whsec_…` **no cambia**.
   - Si creas uno nuevo, copia su secreto nuevo a `STRIPE_WEBHOOK_SECRET`. Solo en Railway, nunca en el chat ni en el código.
2. En **Settings › Business › Public details** cambia el nombre público a NIIX, el sitio web y el correo de soporte. Esto es lo que ve el cliente en el cobro y en sus recibos.
3. Opcional: en **Settings › Branding** sube el logo y los colores cuando estén listos.
4. Las páginas de pago y regreso ya usan `NEXTAUTH_URL`, así que no hay que tocar nada más. Los productos ya se llaman "NIIX …": se actualizan solos al sincronizar un plan.

### 4.5 Cloudflare R2 (archivos)
1. Ve a **R2 › tu bucket › Settings › CORS policy** y agrega `https://niix.mx` (y `https://www.niix.mx`) en `AllowedOrigins`. **Deja también el dominio de Railway.** Sin esto, subir logos, avatares y archivos desde el navegador falla.
2. Opcional: en **Custom Domains** conecta `archivos.niix.mx` y cambia `R2_PUBLIC_URL` a esa dirección. Los archivos ya subidos siguen funcionando con la URL vieja.
3. El nombre del bucket (`AWS_S3_BUCKET_NAME`) **no se cambia**.

### 4.6 Cambios de código que hago yo (avísame)
- `soporte@travelflow.app` pasa a `soporte@niix.mx` en ayuda, pie de la landing, legales base y push.
- El usuario de la demo `demo@travelflow.app` pasa a `demo@niix.mx`. Hay que migrarlo en la base con cuidado: no es solo cambiar el texto.
- La dirección de respaldo de `lib/portal-branding.ts` y las notas de `LANDINGS_GUIDE.md` cambian al dominio nuevo.
- **Agencias con dominio propio:** sus registros DNS apuntan al dominio de Railway. Pueden dejarse así; si algún día cambian, se les avisa con los registros nuevos.

### 4.7 Lo que NO se cambia nunca (aunque diga travelflow)
- Identificadores internos: `PING_SIGNATURE`, `UID …@travelflow` de los calendarios, la clase `travelflow-tour` y las claves internas del servidor.
  - Si cambian, los calendarios ya suscritos duplican eventos o se rompe la verificación de dominios.
- La carpeta del repositorio, el nombre del paquete, la base de datos y el bucket.

### 4.8 Logo
Cuando esté listo:
- favicon e íconos de la app en `public/` (`manifest.json`),
- logo del sidebar, del login, de la landing, de los correos y de los PDF,
- branding de Stripe.
