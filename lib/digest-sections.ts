// Apartados del resumen por correo (sin dependencias de servidor: los usa la pantalla).

export const DIGEST_SECTIONS = [
  { key: 'ventas', label: 'Ventas cerradas', hint: 'Cuántas ventas y por cuánto', module: 'ventas' },
  { key: 'cobros', label: 'Cobros recibidos', hint: 'Anticipos y abonos que entraron', module: 'ventas' },
  { key: 'por_cobrar', label: 'Pagos vencidos', hint: 'Lo que los clientes deben y ya se pasó', module: 'ventas' },
  { key: 'salidas', label: 'Próximas salidas', hint: 'Viajes de los siguientes 14 días', module: 'ventas' },
  { key: 'proveedores', label: 'Fechas límite con proveedores', hint: 'Pagos a proveedores de los siguientes 14 días', module: 'proveedores' },
  { key: 'cotizaciones', label: 'Cotizaciones', hint: 'Enviadas y aceptadas', module: 'cotizaciones' },
  { key: 'prospectos', label: 'Prospectos nuevos', hint: 'Personas interesadas que llegaron', module: 'prospectos' },
  { key: 'bancos', label: 'Saldo en cuentas', hint: 'Total disponible en bancos', module: 'bancos' },
] as const;

export type DigestSectionKey = (typeof DIGEST_SECTIONS)[number]['key'];
export const DIGEST_SECTION_KEYS = DIGEST_SECTIONS.map((s) => s.key) as DigestSectionKey[];
export const DEFAULT_DIGEST_SECTIONS: DigestSectionKey[] = ['ventas', 'cobros', 'por_cobrar', 'salidas', 'proveedores'];
export const DIGEST_AUDIENCES = ['ADMINS', 'ALL', 'CUSTOM'] as const;
export type DigestAudience = (typeof DIGEST_AUDIENCES)[number];
