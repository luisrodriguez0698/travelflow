import { z } from 'zod';

// Catalogos del SAT para facturar (CFDI 4.0). Solo los que usa una agencia de viajes.

export const TAX_REGIMES: { code: string; label: string }[] = [
  { code: '601', label: '601 · General de Ley Personas Morales' },
  { code: '603', label: '603 · Personas Morales con Fines no Lucrativos' },
  { code: '605', label: '605 · Sueldos y Salarios' },
  { code: '606', label: '606 · Arrendamiento' },
  { code: '612', label: '612 · Personas Físicas con Actividades Empresariales y Profesionales' },
  { code: '616', label: '616 · Sin obligaciones fiscales' },
  { code: '621', label: '621 · Incorporación Fiscal' },
  { code: '625', label: '625 · Actividades Empresariales con ingresos a través de Plataformas Tecnológicas' },
  { code: '626', label: '626 · Régimen Simplificado de Confianza (RESICO)' },
];

export const CFDI_USES: { code: string; label: string }[] = [
  { code: 'G03', label: 'G03 · Gastos en general' },
  { code: 'G01', label: 'G01 · Adquisición de mercancías' },
  { code: 'I04', label: 'I04 · Equipo de cómputo y accesorios' },
  { code: 'S01', label: 'S01 · Sin efectos fiscales' },
  { code: 'CP01', label: 'CP01 · Pagos' },
];

export const satLabel = (list: { code: string; label: string }[], code: string) => list.find((x) => x.code === code)?.label ?? code;

// RFC: 3 letras (moral) o 4 (fisica) + fecha AAMMDD + homoclave de 3
export const RFC_REGEX = /^[A-ZÑ&]{3,4}\d{6}[A-Z\d]{3}$/;

export const fiscalProfileSchema = z.object({
  rfc: z
    .string()
    .trim()
    .toUpperCase()
    .regex(RFC_REGEX, 'El RFC no es válido (revisa letras, fecha y homoclave)'),
  legalName: z.string().trim().min(2, 'Escribe la razón social').max(250).transform((s) => s.toUpperCase()),
  taxRegime: z.enum(TAX_REGIMES.map((r) => r.code) as [string, ...string[]], { errorMap: () => ({ message: 'Elige el régimen fiscal' }) }),
  zipCode: z.string().trim().regex(/^\d{5}$/, 'El código postal debe tener 5 dígitos'),
  cfdiUse: z.enum(CFDI_USES.map((r) => r.code) as [string, ...string[]], { errorMap: () => ({ message: 'Elige el uso del CFDI' }) }),
  email: z.string().trim().toLowerCase().email('Correo inválido').max(120),
});
export type FiscalProfileInput = z.infer<typeof fiscalProfileSchema>;
