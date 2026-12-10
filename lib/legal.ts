import { prisma } from './prisma';

// Terminos y aviso de privacidad de TravelFlow. Se editan en /admin/ajustes; si estan
// vacios se usa este texto base (revisarlo con un abogado antes de cobrar).
// Formato: lineas que empiezan con "## " son subtitulos; lo demas, parrafos.

export type LegalKind = 'terms' | 'privacy';

export const LEGAL_TITLES: Record<LegalKind, string> = {
  terms: 'Términos y condiciones',
  privacy: 'Aviso de privacidad',
};

export const DEFAULT_TERMS = `Estos términos regulan el uso de TravelFlow, plataforma en línea para administrar agencias de viajes (la «Plataforma»). Al registrar una agencia aceptas estos términos.

## 1. El servicio
TravelFlow ofrece herramientas para registrar clientes, cotizaciones, ventas, pagos, proveedores y otros módulos según el plan contratado. Las funciones de cada plan se describen en la página de precios y pueden mejorarse con el tiempo.

## 2. Cuenta y usuarios
Quien registra la agencia es responsable de su cuenta, de los usuarios que invita y de lo que se haga con ellos. Las contraseñas son personales; avísanos de inmediato si sospechas de un acceso no autorizado.

## 3. Planes, pagos y tolerancia
Los planes se pagan por adelantado, de forma mensual o anual, con tarjeta o transferencia. Si un pago no se recibe en la fecha, la cuenta conserva acceso durante los días de tolerancia indicados en «Mi plan»; después se pausa hasta que se regularice el pago. Tus datos no se borran por una pausa. Los descuentos promocionales aplican por el tiempo indicado en la promoción.

## 4. Cancelación
Puedes cancelar cuando quieras; el servicio sigue activo hasta el final del periodo pagado y no se hacen reembolsos de periodos ya iniciados. Antes de cancelar puedes descargar tus datos desde Configuración.

## 5. Tus datos y los de tus clientes
La información que capturas es tuya. Tú eres responsable de contar con el consentimiento de tus clientes para tratar sus datos personales; TravelFlow los trata únicamente para prestarte el servicio, conforme al Aviso de privacidad.

## 6. Uso permitido
No está permitido usar la Plataforma para actividades ilícitas, enviar mensajes no solicitados de forma masiva, intentar acceder a datos de otras agencias o afectar el funcionamiento del servicio. Podemos suspender cuentas que incumplan estas reglas.

## 7. Disponibilidad y responsabilidad
Trabajamos para que el servicio esté disponible siempre, pero puede haber interrupciones por mantenimiento o causas fuera de nuestro control. TravelFlow no es responsable de las operaciones comerciales entre tu agencia, tus clientes y tus proveedores.

## 8. Cambios
Podemos actualizar estos términos; te avisaremos dentro de la Plataforma. Si sigues usándola después del aviso, se entiende que aceptas los cambios.

## 9. Contacto y ley aplicable
Dudas: soporte@travelflow.app. Estos términos se rigen por las leyes de los Estados Unidos Mexicanos.`;

export const DEFAULT_PRIVACY = `TravelFlow (el «Responsable») informa cómo trata los datos personales, conforme a la Ley Federal de Protección de Datos Personales en Posesión de los Particulares.

## Datos que recabamos
De las agencias y sus usuarios: nombre, correo, teléfono, dirección, datos de facturación (RFC, razón social, régimen y código postal) e información de pago. La información de tarjetas la procesa directamente nuestro proveedor de pagos; TravelFlow no la guarda.
De los clientes de cada agencia: los datos que la agencia captura (por ejemplo nombre, teléfono, correo, identificación y datos de su viaje). En ese caso la agencia es la responsable y TravelFlow actúa como encargado que los trata por cuenta de ella.

## Para qué los usamos
Finalidades necesarias: crear y administrar tu cuenta, prestar el servicio, cobrar tu plan, emitir facturas, enviarte avisos sobre tu cuenta y darte soporte.
Finalidades adicionales: enviarte novedades y consejos de uso. Puedes pedir que dejemos de hacerlo en cualquier momento.

## Con quién los compartimos
Con proveedores que nos ayudan a operar (alojamiento, almacenamiento de archivos, envío de correos y procesamiento de pagos), obligados a protegerlos, y con autoridades cuando la ley lo exija. No vendemos datos personales.

## Tus derechos (ARCO)
Puedes acceder, rectificar, cancelar u oponerte al tratamiento de tus datos, o revocar tu consentimiento, escribiendo a soporte@travelflow.app con tu nombre, el derecho que quieres ejercer y una identificación. Responderemos en un máximo de 20 días hábiles.

## Seguridad
Usamos conexiones cifradas, contraseñas protegidas y separación de la información de cada agencia.

## Cookies
Usamos cookies necesarias para mantener tu sesión iniciada.

## Cambios a este aviso
Publicaremos cualquier cambio en esta página y te avisaremos dentro de la Plataforma.`;

/** Texto vigente (el editado en el panel o el base). */
export async function getLegalText(kind: LegalKind): Promise<{ text: string; isDefault: boolean; updatedAt: Date | null }> {
  try {
    const row = await prisma.platformSetting.findUnique({ where: { id: 'default' }, select: { termsText: true, privacyText: true, updatedAt: true } });
    const custom = kind === 'terms' ? row?.termsText : row?.privacyText;
    if (custom?.trim()) return { text: custom, isDefault: false, updatedAt: row?.updatedAt ?? null };
  } catch (error) {
    console.error('Legal text read failed:', error);
  }
  return { text: kind === 'terms' ? DEFAULT_TERMS : DEFAULT_PRIVACY, isDefault: true, updatedAt: null };
}
