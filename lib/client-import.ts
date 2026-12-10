// Importar clientes desde Excel o CSV. Este archivo lo usan el navegador (leer y
// acomodar columnas) y el servidor (validar). No toca la base de datos.

import { COUNTRIES, DEFAULT_COUNTRY, formatPhone, parsePhone, phoneError } from './phone';

export const IMPORT_FIELDS = [
  { key: 'fullName', label: 'Nombre', required: true, hints: ['nombre', 'cliente', 'name', 'nombre completo'] },
  { key: 'phone', label: 'Teléfono', required: false, hints: ['telefono', 'celular', 'whatsapp', 'movil', 'tel', 'phone'] },
  { key: 'email', label: 'Correo', required: false, hints: ['correo', 'email', 'e-mail', 'mail'] },
  { key: 'birthDate', label: 'Nacimiento', required: false, hints: ['nacimiento', 'cumpleanos', 'fecha de nacimiento', 'birthday'] },
  { key: 'ine', label: 'INE', required: false, hints: ['ine', 'credencial', 'ife'] },
  { key: 'passport', label: 'Pasaporte', required: false, hints: ['pasaporte', 'passport'] },
  { key: 'passportExpiresAt', label: 'Vigencia pasaporte', required: false, hints: ['vigencia', 'vencimiento', 'vence'] },
  { key: 'curp', label: 'CURP', required: false, hints: ['curp'] },
] as const;

export type ImportFieldKey = (typeof IMPORT_FIELDS)[number]['key'];
export type ImportRow = Partial<Record<ImportFieldKey, string>>;

export const MAX_IMPORT_ROWS = 5000;
export const IMPORT_BATCH = 500;

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Adivina que columna es cada dato por el titulo. Devuelve indice de columna (o -1). */
export function guessMapping(headers: string[]): Record<ImportFieldKey, number> {
  const norm = headers.map((h) => normalize(String(h ?? '')));
  const used = new Set<number>();
  const out = {} as Record<ImportFieldKey, number>;
  // Primero coincidencias exactas, luego "contiene" (vigencia antes que pasaporte)
  const order: ImportFieldKey[] = ['passportExpiresAt', 'birthDate', 'fullName', 'phone', 'email', 'ine', 'passport', 'curp'];
  for (const key of order) {
    const field = IMPORT_FIELDS.find((f) => f.key === key)!;
    let idx = norm.findIndex((h, i) => !used.has(i) && field.hints.some((hint) => h === hint));
    if (idx < 0) idx = norm.findIndex((h, i) => !used.has(i) && field.hints.some((hint) => h.includes(hint)));
    out[key] = idx;
    if (idx >= 0) used.add(idx);
  }
  return out;
}

/** Fecha de una celda: Date de Excel, "15/03/1985", "15-03-1985" o "1985-03-15". Devuelve "yyyy-mm-dd" o "". */
export function dateCell(v: unknown): string {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  const s = String(v ?? '').trim();
  if (!s) return '';
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) {
    let year = +m[3];
    if (year < 100) year += year > 30 ? 1900 : 2000;
    return iso(year, +m[2], +m[1]); // dia/mes/año (formato de Mexico)
  }
  return '';
}

function iso(y: number, mo: number, d: number): string {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return '';
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCMonth() !== mo - 1) return '';
  return date.toISOString().slice(0, 10);
}

/** Telefono a "+52 9611234567". 10 digitos sin clave = Mexico. "" si no hay; null si no es valido. */
export function phoneCell(v: unknown): string | null {
  const raw = String(v ?? '').trim();
  if (!raw) return '';
  let value = raw;
  const digits = raw.replace(/\D/g, '');
  if (!raw.startsWith('+')) {
    if (digits.length === 10) value = `+52 ${digits}`;
    else if (digits.length === 12 && digits.startsWith('52')) value = `+52 ${digits.slice(2)}`;
    else if (digits.length === 13 && digits.startsWith('521')) value = `+52 ${digits.slice(3)}`;
    else if (digits.length > 10 && COUNTRIES.some((c) => c.dial !== '52' && digits.startsWith(c.dial))) value = `+${digits}`;
    else return null;
  }
  const { country, national } = parsePhone(value);
  const formatted = formatPhone(country ?? DEFAULT_COUNTRY, national);
  return phoneError(formatted) ? null : formatted;
}

export const phoneKey = (phone: string | null | undefined) => (phone ?? '').replace(/\D/g, '').slice(-10);
export const emailKey = (email: string | null | undefined) => (email ?? '').trim().toLowerCase();

/** CSV sencillo (comillas, comas o punto y coma). */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^﻿/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? '';
  const delim = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** Texto de un archivo CSV: UTF-8, o Windows-1252 si Excel lo guardo asi (acentos). */
export function decodeCsv(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

export const TEMPLATE_CSV =
  '﻿Nombre,Teléfono,Correo,Nacimiento,INE,Pasaporte,Vigencia pasaporte,CURP\r\n' +
  'Ana López Pérez,9611234567,ana@correo.com,15/03/1985,,G12345678,20/08/2030,\r\n';
