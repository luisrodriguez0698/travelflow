// Descargas del corte de caja: Excel (CSV que Excel abre directo) y PDF.
// Se generan en el navegador; jsPDF se carga solo al pedir el PDF.
import { CASH_MOVEMENT_LABEL, type CashReport } from './cash-shared';
import { paymentMethodLabel } from './payment-methods';

const money = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('es-MX', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Mexico_City' });

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase()
    .slice(0, 40) || 'caja';

export const cashReportFileName = (r: CashReport, ext: 'csv' | 'pdf') => `corte-${slug(r.box.name)}-${r.from}_${r.to}.${ext}`;

/** Celda segura para CSV: comillas y sin formulas (=, +, -, @ al inicio se toman como texto). */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(Math.round(value * 100) / 100);
  let s = String(value).replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function cashReportCsv(r: CashReport): string {
  const lines: (string | number | null)[][] = [
    ['Corte de caja', r.box.name],
    ['Responsable', r.box.ownerName ?? 'Oficina'],
    ['Periodo', `${day(r.from)} al ${day(r.to)}`],
    ['Saldo inicial', r.opening],
    ['Entradas', r.totalIn],
    ['Salidas', r.totalOut],
    ['Saldo final', r.closing],
    [],
    ['Fecha', 'Tipo', 'Descripción', 'Cliente', 'Folio venta', 'Forma de pago', 'Referencia', 'Registró', 'Entrada', 'Salida', 'Saldo'],
    ...r.rows.map((m) => [
      dateTime(m.date),
      CASH_MOVEMENT_LABEL[m.kind],
      m.description,
      m.client,
      m.folio,
      m.method ? paymentMethodLabel(m.method) : null,
      m.reference,
      m.by,
      m.amountIn || null,
      m.amountOut || null,
      m.balance,
    ]),
  ];
  if (r.pending.length) {
    lines.push([], ['Entregas en camino (sin confirmar)']);
    for (const p of r.pending) lines.push([dateTime(p.createdAt), p.toName, p.amount]);
  }
  // BOM: Excel reconoce los acentos
  return '﻿' + lines.map((row) => row.map(csvCell).join(',')).join('\r\n');
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function downloadCashCsv(r: CashReport) {
  save(new Blob([cashReportCsv(r)], { type: 'text/csv;charset=utf-8' }), cashReportFileName(r, 'csv'));
}

export async function downloadCashPdf(r: CashReport) {
  const [{ default: jsPDF }, { default: autoTable }, pdf] = await Promise.all([import('jspdf'), import('jspdf-autotable'), import('./pdf-premium')]);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' });
  const margin = 12;
  const pageWidth = doc.internal.pageSize.getWidth();
  const contact = [r.agency.phone ? `Tel. ${r.agency.phone}` : null, r.agency.email];

  let y = pdf.drawHeader(doc, {
    agency: r.agency.name,
    contact,
    logo: null,
    title: 'Corte de caja',
    lines: [`${r.box.name}${r.box.ownerName ? ` · ${r.box.ownerName}` : ''}`, `Del ${day(r.from)} al ${day(r.to)}`],
    margin,
  });
  y = pdf.statCards(doc, y, margin, pageWidth, [
    { label: 'Saldo inicial', value: money(r.opening), tone: 'blue' },
    { label: 'Entradas', value: money(r.totalIn), tone: 'green' },
    { label: 'Salidas', value: money(r.totalOut), tone: 'orange' },
    { label: 'Saldo final', value: money(r.closing), tone: 'navy' },
  ]);
  y = pdf.sectionTitle(doc, 'Movimientos', y, margin, pageWidth, `${r.rows.length} en el periodo`);

  autoTable(doc, {
    startY: y,
    head: [['Fecha', 'Tipo', 'Descripción', 'Cliente / folio', 'Forma', 'Registró', 'Entrada', 'Salida', 'Saldo']],
    body: r.rows.length
      ? r.rows.map((m) => [
          dateTime(m.date),
          CASH_MOVEMENT_LABEL[m.kind],
          [m.description, m.reference].filter(Boolean).join(' · '),
          [m.client, m.folio].filter(Boolean).join(' · '),
          m.method ? paymentMethodLabel(m.method) : '',
          m.by ?? '',
          m.amountIn ? money(m.amountIn) : '',
          m.amountOut ? money(m.amountOut) : '',
          money(m.balance),
        ])
      : [[{ content: 'Sin movimientos en el periodo', colSpan: 9, styles: { halign: 'center' } }]],
    foot: [['', '', '', '', '', 'Totales', money(r.totalIn), money(r.totalOut), money(r.closing)]],
    showFoot: 'lastPage',
    margin: pdf.tableMargin(margin),
    styles: pdf.TABLE.styles,
    headStyles: pdf.TABLE.headStyles,
    alternateRowStyles: pdf.TABLE.alternateRowStyles,
    footStyles: { fillColor: [...pdf.P.SOFT] as [number, number, number], textColor: [...pdf.P.INK] as [number, number, number], fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 30 }, 2: { cellWidth: 62 }, 6: { halign: 'right' }, 7: { halign: 'right' }, 8: { halign: 'right' } },
    didParseCell: pdf.alignHeadToColumn,
  });

  if (r.pending.length) {
    const last = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y;
    const py = pdf.checkPageBreak(doc, last + 6, 20, margin);
    pdf.noticeBox(
      doc,
      py,
      margin,
      pageWidth,
      ['Entregas en camino (todavía sin confirmar):', ...r.pending.map((p) => `${dateTime(p.createdAt)} · ${money(p.amount)} a ${p.toName}`)],
      pdf.P.GOLD,
      [255, 251, 235]
    );
  }

  pdf.drawFooters(doc, {
    agency: r.agency.name,
    contact: contact.filter(Boolean).join('  ·  '),
    note: `Corte de caja generado el ${dateTime(r.generatedAt)}.`,
    margin,
  });
  save(doc.output('blob'), cashReportFileName(r, 'pdf'));
}
