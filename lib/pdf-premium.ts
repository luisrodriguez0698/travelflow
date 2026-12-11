import type jsPDF from 'jspdf';

// Piezas de diseño "premium" compartidas por los PDFs para el cliente (estado de
// cuenta de la venta y cotizacion). Misma paleta que los comprobantes de pago:
// azul marino, azul rey y azul cielo. Solo dibujo: no decide que informacion va.

type RGB = readonly [number, number, number];

export const P = {
  NAVY: [11, 27, 63] as RGB,
  BLUE: [30, 58, 138] as RGB,
  ROYAL: [29, 78, 216] as RGB,
  SKY: [14, 165, 233] as RGB,
  INK: [15, 23, 42] as RGB,
  SLATE: [51, 65, 85] as RGB,
  MUTED: [100, 116, 139] as RGB,
  LIGHT: [148, 163, 184] as RGB,
  LINE: [226, 232, 240] as RGB,
  SOFT: [241, 245, 251] as RGB,
  ZEBRA: [248, 250, 252] as RGB,
  WHITE: [255, 255, 255] as RGB,
  GREEN: [5, 150, 105] as RGB,
  ORANGE: [234, 88, 12] as RGB,
  RED: [220, 38, 38] as RGB,
  PURPLE: [124, 58, 237] as RGB,
  GOLD: [217, 119, 6] as RGB,
};

/** Espacio que se reserva abajo de cada pagina para el pie */
export const FOOTER_SPACE = 20;
const HEADER_H = 44;

const mix = (a: RGB, b: RGB, t: number): [number, number, number] => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
];

/** Degradado horizontal (en franjas finas) entre varios colores */
export function gradientRect(doc: jsPDF, x: number, y: number, w: number, h: number, stops: RGB[], steps = 90) {
  const slice = w / steps;
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    const seg = Math.min(stops.length - 2, Math.floor(t * (stops.length - 1)));
    const local = t * (stops.length - 1) - seg;
    doc.setFillColor(...mix(stops[seg], stops[seg + 1], local));
    // + 0.3 evita lineas blancas entre franjas
    doc.rect(x + i * slice, y, slice + 0.3, h, 'F');
  }
}

function withOpacity(doc: jsPDF, opacity: number, draw: () => void) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const GState = (doc as any).GState;
  if (!GState) return;
  doc.saveGraphicsState();
  doc.setGState(new GState({ opacity }));
  draw();
  doc.restoreGraphicsState();
}

/** Salto de pagina respetando el espacio del pie */
export function checkPageBreak(doc: jsPDF, y: number, needed: number, margin: number): number {
  const pageHeight = doc.internal.pageSize.getHeight();
  if (y + needed > pageHeight - FOOTER_SPACE - 4) {
    doc.addPage();
    return margin + 8;
  }
  return y;
}

/** Margenes para autoTable: deja libre el pie y la franja superior de las paginas siguientes */
export const tableMargin = (margin: number) => ({ left: margin, right: margin, top: margin + 6, bottom: FOOTER_SPACE + 4 });

/** Estilo de tablas: encabezado azul marino, filas alternas suaves */
export const TABLE = {
  styles: { fontSize: 8, cellPadding: 2.8, textColor: [...P.INK] as [number, number, number], lineColor: [...P.LINE] as [number, number, number], lineWidth: 0 },
  headStyles: { fillColor: [...P.NAVY] as [number, number, number], textColor: [255, 255, 255] as [number, number, number], fontStyle: 'bold' as const, fontSize: 7.5, lineWidth: 0 },
  bodyStyles: { lineWidth: 0 },
  alternateRowStyles: { fillColor: [...P.ZEBRA] as [number, number, number] },
};

/**
 * Encabezado: franja en degradado con el logo en recuadro blanco, nombre y
 * contacto de la agencia a la izquierda y el tipo de documento a la derecha.
 * Devuelve la "y" donde empieza el contenido.
 */
export function drawHeader(
  doc: jsPDF,
  opts: {
    agency: string;
    contact: (string | null | undefined)[];
    logo: string | null;
    logoDims?: { width: number; height: number } | null;
    title: string;
    lines: string[];
    badge?: { text: string; color: RGB } | null;
    margin: number;
  }
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const { margin } = opts;
  gradientRect(doc, 0, 0, pageWidth, HEADER_H, [P.NAVY, P.BLUE, P.SKY]);
  withOpacity(doc, 0.08, () => {
    doc.setFillColor(255, 255, 255);
    doc.circle(pageWidth - 18, 4, 26, 'F');
    doc.circle(pageWidth - 48, HEADER_H + 6, 16, 'F');
  });

  // Logo (o iniciales) en recuadro blanco
  const box = 26;
  const boxY = (HEADER_H - box) / 2;
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin, boxY, box, box, 4, 4, 'F');
  if (opts.logo && opts.logoDims) {
    try {
      const inner = box - 5;
      const scale = Math.min(inner / opts.logoDims.width, inner / opts.logoDims.height, 1);
      const w = opts.logoDims.width * scale;
      const h = opts.logoDims.height * scale;
      doc.addImage(opts.logo, 'AUTO', margin + (box - w) / 2, boxY + (box - h) / 2, w, h);
    } catch {
      // sin logo
    }
  } else {
    const initials = opts.agency
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(...P.BLUE);
    doc.text(initials, margin + box / 2, boxY + box / 2 + 1.6, { align: 'center' });
  }

  // Agencia
  const textX = margin + box + 6;
  const maxTextW = pageWidth / 2 - textX + 8;
  // Nombre completo: se achica hasta 11 pt para que quepa; si aun no cabe, se corta con "…"
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  let size = 15;
  doc.setFontSize(size);
  while (size > 11 && doc.getTextWidth(opts.agency) > maxTextW) doc.setFontSize((size -= 0.5));
  let name = opts.agency;
  while (name.length > 3 && doc.getTextWidth(name) > maxTextW) name = name.slice(0, -2);
  doc.text(name === opts.agency ? name : `${name.trimEnd()}…`, textX, boxY + 7);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(203, 213, 225);
  let cy = boxY + 12.5;
  for (const line of opts.contact.filter(Boolean) as string[]) {
    doc.text((doc.splitTextToSize(line, maxTextW) as string[])[0], textX, cy);
    cy += 3.8;
  }

  // Tipo de documento
  const right = pageWidth - margin;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text(opts.title.toUpperCase(), right, boxY + 7, { align: 'right', charSpace: 0.5 });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(224, 242, 254);
  let ry = boxY + 12.5;
  for (const line of opts.lines) {
    doc.text(line, right, ry, { align: 'right' });
    ry += 3.9;
  }
  if (opts.badge) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    const bw = doc.getTextWidth(opts.badge.text) + 7;
    doc.setFillColor(...opts.badge.color);
    doc.roundedRect(right - bw, ry - 2.6, bw, 5, 2.5, 2.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.text(opts.badge.text, right - bw / 2, ry + 0.8, { align: 'center' });
  }
  return HEADER_H + 10;
}

/** Titulo de seccion: barra de acento + texto en mayusculas espaciadas */
export function sectionTitle(doc: jsPDF, text: string, y: number, margin: number, pageWidth: number, note?: string): number {
  doc.setFillColor(...P.ROYAL);
  doc.roundedRect(margin, y - 4, 1.4, 5.2, 0.7, 0.7, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...P.NAVY);
  doc.text(text.toUpperCase(), margin + 4, y, { charSpace: 0.35 });
  if (note) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...P.MUTED);
    doc.text(note, pageWidth - margin, y, { align: 'right' });
  }
  doc.setDrawColor(...P.LINE);
  doc.setLineWidth(0.25);
  doc.line(margin, y + 2.8, pageWidth - margin, y + 2.8);
  return y + 8;
}

/** Dos tarjetas suaves lado a lado (cliente / viaje) con etiqueta y valor */
export function infoCards(
  doc: jsPDF,
  y: number,
  margin: number,
  pageWidth: number,
  left: { title: string; fields: [string, string][] },
  right: { title: string; fields: [string, string][] }
): number {
  const gap = 6;
  const w = (pageWidth - margin * 2 - gap) / 2;
  const rows = Math.max(left.fields.length, right.fields.length);
  const h = 11 + rows * 9.5;
  const draw = (x: number, card: { title: string; fields: [string, string][] }) => {
    doc.setFillColor(...P.SOFT);
    doc.roundedRect(x, y, w, h, 3, 3, 'F');
    doc.setFillColor(...P.ROYAL);
    doc.roundedRect(x, y, 1.6, h, 0.8, 0.8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...P.ROYAL);
    doc.text(card.title.toUpperCase(), x + 6, y + 6.5, { charSpace: 0.35 });
    let fy = y + 13;
    for (const [label, value] of card.fields) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(...P.MUTED);
      doc.text(label.toUpperCase(), x + 6, fy, { charSpace: 0.2 });
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.2);
      doc.setTextColor(...P.INK);
      doc.text((doc.splitTextToSize(value || '-', w - 10) as string[])[0], x + 6, fy + 4.2);
      fy += 9.5;
    }
  };
  draw(margin, left);
  draw(margin + w + gap, right);
  return y + h + 9;
}

type Tone = 'navy' | 'green' | 'blue' | 'orange' | 'purple';
const TONE: Record<Exclude<Tone, 'navy'>, RGB> = { green: P.GREEN, blue: P.ROYAL, orange: P.ORANGE, purple: P.PURPLE };

/** Fila de tarjetas de cifras. Una 'navy' va rellena (la cifra principal). */
export function statCards(doc: jsPDF, y: number, margin: number, pageWidth: number, cards: { label: string; value: string; tone: Tone }[]): number {
  const gap = 4;
  const w = (pageWidth - margin * 2 - gap * (cards.length - 1)) / cards.length;
  const h = 23;
  cards.forEach((c, i) => {
    const x = margin + i * (w + gap);
    if (c.tone === 'navy') {
      doc.setFillColor(...P.NAVY);
      doc.roundedRect(x, y, w, h, 3, 3, 'F');
      doc.setFillColor(...P.SKY);
      doc.roundedRect(x + 4, y + 4.2, 6, 1.2, 0.6, 0.6, 'F');
      doc.setTextColor(186, 230, 253);
    } else {
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...P.LINE);
      doc.setLineWidth(0.3);
      doc.roundedRect(x, y, w, h, 3, 3, 'FD');
      doc.setFillColor(...TONE[c.tone]);
      doc.roundedRect(x + 4, y + 4.2, 6, 1.2, 0.6, 0.6, 'F');
      doc.setTextColor(...P.MUTED);
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.text(c.label.toUpperCase(), x + 4, y + 10, { charSpace: 0.3 });
    doc.setFontSize(c.value.length > 13 ? 12 : 14);
    if (c.tone === 'navy') doc.setTextColor(255, 255, 255);
    else doc.setTextColor(...TONE[c.tone]);
    doc.text(c.value, x + 4, y + 18);
  });
  return y + h + 6;
}

/** Barra de avance con texto */
export function progressBar(doc: jsPDF, y: number, margin: number, pageWidth: number, pct: number, label: string): number {
  const w = pageWidth - margin * 2;
  const p = Math.max(0, Math.min(100, pct));
  doc.setFillColor(...P.LINE);
  doc.roundedRect(margin, y, w, 3.2, 1.6, 1.6, 'F');
  if (p > 0) {
    const fw = Math.max(3.2, (w * p) / 100);
    gradientRect(doc, margin, y, fw, 3.2, [P.ROYAL, P.SKY], 40);
    // esquinas redondas sobre el degradado
    doc.setFillColor(...P.ROYAL);
    doc.circle(margin + 1.6, y + 1.6, 1.6, 'F');
    doc.setFillColor(...P.SKY);
    doc.circle(margin + fw - 1.6, y + 1.6, 1.6, 'F');
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...P.SLATE);
  doc.text(label, pageWidth - margin, y + 8, { align: 'right' });
  return y + 13;
}

/** Recuadro de aviso suave con barra de color */
export function noticeBox(doc: jsPDF, y: number, margin: number, pageWidth: number, lines: string[], color: RGB, bg: RGB): number {
  const w = pageWidth - margin * 2;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const wrapped = lines.flatMap((l) => doc.splitTextToSize(l, w - 12) as string[]);
  const h = 7 + wrapped.length * 4;
  doc.setFillColor(...bg);
  doc.roundedRect(margin, y, w, h, 2.5, 2.5, 'F');
  doc.setFillColor(...color);
  doc.roundedRect(margin, y, 1.6, h, 0.8, 0.8, 'F');
  doc.setTextColor(...color);
  doc.text(wrapped, margin + 6, y + 5.5);
  return y + h + 6;
}

/**
 * Pie en todas las paginas (agencia, contacto, nota y "Pagina x de n") y una
 * franja delgada de color arriba de las paginas 2 en adelante.
 */
export function drawFooters(doc: jsPDF, opts: { agency: string; contact: string; note: string; margin: number }) {
  const total = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const { margin } = opts;
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    if (i > 1) gradientRect(doc, 0, 0, pageWidth, 3, [P.NAVY, P.BLUE, P.SKY], 60);
    const fy = pageHeight - 13;
    doc.setDrawColor(...P.LINE);
    doc.setLineWidth(0.3);
    doc.line(margin, fy, pageWidth - margin, fy);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...P.NAVY);
    doc.text(opts.agency, margin, fy + 4.5);
    const aw = doc.getTextWidth(opts.agency);
    if (opts.contact) {
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...P.MUTED);
      doc.text(`  ·  ${opts.contact}`, margin + aw, fy + 4.5);
    }
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...P.ROYAL);
    doc.text(`Página ${i} de ${total}`, pageWidth - margin, fy + 4.5, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...P.LIGHT);
    doc.text(opts.note, margin, fy + 8.5);
  }
}

/**
 * Para didParseCell de autoTable: el titulo (y el pie) de cada columna toma la
 * misma alineacion que sus valores (p. ej. "Monto" a la derecha).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function alignHeadToColumn(data: any) {
  if (data.section !== 'head' && data.section !== 'foot') return;
  const styles = data.table?.styles?.columnStyles ?? {};
  const halign = styles[data.column?.dataKey]?.halign ?? styles[data.column?.index]?.halign;
  if (halign) data.cell.styles.halign = halign;
}
