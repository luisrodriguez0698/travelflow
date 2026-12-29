import jsPDF from 'jspdf';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { FOOTER_SPACE, P, drawFooters, drawHeader, gradientRect, infoCards, sectionTitle } from './pdf-premium';
import { getScaledLogoDimensions, loadImageAsBase64 } from './generate-receipt-pdf';
import { dayDate, dayRanges, isShoutLine, policyBlocks, rangeLabel, rangeNumber, totalDays, type Itinerary } from './itinerary';
import { eventsForRange, type AgendaEvent } from './service-agenda';

// PDF del itinerario para el cliente: portada, viajeros, linea de tiempo dia por
// dia, incluye / no incluye y politicas. Mismo estilo que el estado de cuenta.

export interface ItineraryPdfData {
  id: string;
  itinerary: Itinerary;
  clientName: string;
  destination?: string | null;
  departureDate?: string | null;
  returnDate?: string | null;
  passengers?: { name: string; type: string; isHolder?: boolean }[];
  /** Agenda de los servicios por dia (vuelos, hotel, tours). */
  agenda?: AgendaEvent[];
  tenant?: { name?: string; phone?: string | null; email?: string | null; address?: string | null; logo?: string | null; policies?: string | null } | null;
}

type RGB = readonly [number, number, number];
const AMBER_BG: RGB = [255, 251, 235];
const AMBER_INK: RGB = [146, 64, 14];
const AMBER_BAR: RGB = [245, 158, 11];
const GREEN_BG: RGB = [236, 253, 245];
const ROSE: RGB = [225, 29, 72];
const ROSE_BG: RGB = [255, 241, 242];

/** Solo caracteres que la fuente del PDF sabe dibujar (sin emojis ni simbolos raros). */
function pdfText(s: string | null | undefined): string {
  return (s ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[\u2022\u25CF\u25AA\u00B7]/g, '-')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\u00A0-\u00FF]/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

const longDate = (d: Date) => format(d, "d 'de' MMMM 'de' yyyy", { locale: es });

export async function generateItineraryPdf(data: ItineraryPdfData, opts: { download?: boolean } = {}): Promise<{ blob: Blob; fileName: string }> {
  const doc = new jsPDF('p', 'mm', 'a4');
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  const bottom = pageHeight - FOOTER_SPACE - 4;
  const it = data.itinerary;
  const agency = pdfText(data.tenant?.name) || 'NIIX';

  let logo: string | null = null;
  if (data.tenant?.logo) logo = await loadImageAsBase64(`/api/files/${encodeURIComponent(data.tenant.logo)}`);
  const logoDims = logo ? await getScaledLogoDimensions(logo, 100, 100) : null;

  const start = data.departureDate ? dayDate(data.departureDate, 0) : null;
  const end = data.returnDate ? dayDate(data.returnDate, 0) : null;

  let y = drawHeader(doc, {
    agency,
    contact: [data.tenant?.phone ? `Tel. ${data.tenant.phone}` : null, data.tenant?.email, data.tenant?.address].map((v) => (v ? pdfText(v) : v)),
    logo,
    logoDims,
    title: 'Itinerario',
    lines: [`Folio ${data.id.slice(-8).toUpperCase()}`, start ? `Salida ${longDate(start)}` : `Emitido el ${longDate(new Date())}`],
    margin,
  });

  const newPage = () => {
    doc.addPage();
    return margin + 6;
  };
  const ensure = (needed: number) => {
    if (y + needed > bottom) y = newPage();
  };

  // ─── Portada: nombre del paquete y duracion ───
  const title = pdfText(it.title || data.destination || 'Tu viaje');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(...P.NAVY);
  const titleLines = doc.splitTextToSize(title, pageWidth - margin * 2) as string[];
  doc.text(titleLines, margin, y + 2);
  y += 2 + titleLines.length * 8;
  const total = totalDays(it);
  const nights = total > 1 ? total - 1 : 0;
  const facts = [
    total ? `${total} ${total === 1 ? 'día' : 'días'}${nights ? ` / ${nights} ${nights === 1 ? 'noche' : 'noches'}` : ''}` : null,
    start ? `${format(start, "d 'de' MMMM", { locale: es })}${end ? ` al ${longDate(end)}` : ''}` : null,
    data.destination && it.title ? pdfText(data.destination) : null,
  ].filter(Boolean) as string[];
  if (facts.length) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(...P.MUTED);
    doc.text(facts.join('   ·   '), margin, y);
    y += 4;
  }
  gradientRect(doc, margin, y, 40, 1.2, [P.ROYAL, P.SKY], 30);
  y += 9;

  // ─── Viajeros y viaje ───
  const pax = data.passengers ?? [];
  const adults = pax.filter((p) => p.type !== 'MINOR').length;
  const minors = pax.filter((p) => p.type === 'MINOR').length;
  const holder = pax.find((p) => p.isHolder)?.name || data.clientName;
  const others = pax.filter((p) => p.name && p.name !== holder).map((p) => pdfText(p.name));
  y = infoCards(
    doc,
    y,
    margin,
    pageWidth,
    {
      title: 'Viajeros',
      fields: [
        ['Titular', pdfText(holder) || '-'],
        ['Acompañantes', others.length ? others.slice(0, 3).join(', ') + (others.length > 3 ? ` y ${others.length - 3} más` : '') : '-'],
        [
          'Pasajeros',
          pax.length ? `${adults} ${adults === 1 ? 'adulto' : 'adultos'}${minors ? ` · ${minors} ${minors === 1 ? 'menor' : 'menores'}` : ''}` : '-',
        ],
      ],
    },
    {
      title: 'Viaje',
      fields: [
        ['Destino', pdfText(data.destination) || '-'],
        ['Salida', start ? longDate(start) : '-'],
        ['Regreso', end ? longDate(end) : '-'],
      ],
    },
  );

  // ─── Dia por dia ───
  if (it.days.length) {
    ensure(30);
    y = sectionTitle(doc, 'Itinerario día por día', y, margin, pageWidth);
    const badge = 13;
    const textX = margin + badge + 6;
    const textW = pageWidth - margin - textX;

    const ranges = dayRanges(it.days);
    it.days.forEach((day, i) => {
      const r = ranges[i];
      const multi = r.to > r.from;
      const date = start ? dayDate(data.departureDate, r.from - 1) : null;
      const endDate = start && multi ? dayDate(data.departureDate, r.to - 1) : null;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11.5);
      const titleL = doc.splitTextToSize(pdfText(day.title) || rangeLabel(r), textW) as string[];
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      const descL = day.description ? (doc.splitTextToSize(pdfText(day.description), textW) as string[]) : [];
      doc.setFontSize(8.8);
      const dayEvents = eventsForRange(data.agenda ?? [], r.from, r.to);
      const agendaL = dayEvents.flatMap(
        (e) =>
          doc.splitTextToSize(
            pdfText(`${multi ? `Día ${e.day + 1}: ` : ''}${e.time ? `${e.time}  ` : ''}${e.text.replace(/→/g, '->')}`),
            textW - 4,
          ) as string[],
      );
      doc.setFontSize(8.8);
      const noteL = day.note ? (doc.splitTextToSize(pdfText(`Importante: ${day.note}`), textW - 8) as string[]) : [];

      const headH = (date ? 4.5 : 0) + titleL.length * 5.2;
      // El encabezado del dia y al menos 3 lineas van juntos en la misma pagina
      ensure(headH + Math.min(descL.length, 3) * 4.6 + 6);

      const last = i === it.days.length - 1;
      const top = y;
      const startPage = doc.getNumberOfPages();
      doc.setFillColor(...(last ? P.GREEN : P.ROYAL));
      doc.roundedRect(margin, top, badge, badge, 3, 3, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.8);
      doc.text(multi ? 'DÍAS' : 'DÍA', margin + badge / 2, top + 4.6, { align: 'center' });
      doc.setFontSize(multi ? 7.5 : 12);
      doc.text(rangeNumber(r).replace('–', '-'), margin + badge / 2, top + (multi ? 9.8 : 10.4), { align: 'center' });

      let ty = top + 3.4;
      if (date) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(...P.MUTED);
        const when = endDate
          ? `${format(date, 'EEEE d', { locale: es })} al ${format(endDate, "EEEE d 'de' MMMM", { locale: es })}`
          : format(date, "EEEE d 'de' MMMM", { locale: es });
        doc.text(when.toUpperCase(), textX, ty, { charSpace: 0.3 });
        ty += 4.8;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11.5);
      doc.setTextColor(...P.INK);
      doc.text(titleL, textX, ty + 0.6);
      ty += titleL.length * 5.2 + 1.2;

      // Agenda de los servicios (vuelos, hotel, tours) de ese dia
      if (agendaL.length) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.8);
        doc.setTextColor(...P.ROYAL);
        for (const line of agendaL) {
          if (ty + 4.2 > bottom) ty = newPage();
          doc.text(line, textX + 2, ty);
          ty += 4.2;
        }
        ty += 1.2;
      }

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(...P.SLATE);
      for (const line of descL) {
        if (ty + 4.6 > bottom) {
          ty = newPage();
        }
        doc.text(line, textX, ty);
        ty += 4.6;
      }

      if (noteL.length) {
        const h = noteL.length * 4.2 + 5;
        if (ty + h + 1 > bottom) ty = newPage();
        ty += 1.5;
        doc.setFillColor(...AMBER_BG);
        doc.roundedRect(textX, ty, textW, h, 2, 2, 'F');
        doc.setFillColor(...AMBER_BAR);
        doc.roundedRect(textX, ty, 1.3, h, 0.6, 0.6, 'F');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.8);
        doc.setTextColor(...AMBER_INK);
        doc.text(noteL, textX + 5, ty + 4.6);
        ty += h;
      }

      // Si el dia continuo en otra pagina, se sigue desde donde acabo el texto (no desde el numero)
      y = (doc.getNumberOfPages() === startPage ? Math.max(ty, top + badge) : ty) + 7;
      // Linea punteada que une un dia con el siguiente (si todo quedo en la misma pagina)
      if (!last && doc.getNumberOfPages() === startPage && y + 12 < bottom) {
        doc.setDrawColor(...P.LINE);
        doc.setLineWidth(0.6);
        doc.setLineDashPattern([1, 1.4], 0);
        doc.line(margin + badge / 2, top + badge + 1.5, margin + badge / 2, y - 1.5);
        doc.setLineDashPattern([], 0);
      }
    });
    y += 2;
  }

  // ─── Incluye / No incluye ───
  const listBox = (x: number, w: number, label: string, items: string[], color: RGB, bg: RGB, include: boolean, measureOnly = false) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const rows = items.map((item) => doc.splitTextToSize(pdfText(item), w - 13) as string[]);
    const h = 11 + rows.reduce((s, r) => s + r.length * 4.3 + 1.6, 0) + 2;
    if (measureOnly) return h;
    doc.setFillColor(...bg);
    doc.roundedRect(x, y, w, h, 3, 3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...color);
    doc.text(label.toUpperCase(), x + 5, y + 7, { charSpace: 0.4 });
    let ry = y + 13;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    for (const r of rows) {
      // Icono: palomita o tache dibujados (la fuente no trae esos simbolos)
      doc.setDrawColor(...color);
      doc.setLineWidth(0.55);
      if (include) {
        doc.line(x + 5, ry - 1.4, x + 6.2, ry - 0.2);
        doc.line(x + 6.2, ry - 0.2, x + 8.4, ry - 3);
      } else {
        doc.line(x + 5.2, ry - 2.8, x + 7.8, ry - 0.2);
        doc.line(x + 7.8, ry - 2.8, x + 5.2, ry - 0.2);
      }
      doc.setTextColor(...P.INK);
      doc.text(r, x + 11, ry);
      ry += r.length * 4.3 + 1.6;
    }
    return h;
  };

  if (it.includes.length || it.excludes.length) {
    ensure(24);
    y = sectionTitle(doc, 'Qué incluye', y, margin, pageWidth);
    const both = it.includes.length > 0 && it.excludes.length > 0;
    const gap = 6;
    const w = both ? (pageWidth - margin * 2 - gap) / 2 : pageWidth - margin * 2;
    const hInc = it.includes.length ? listBox(0, w, 'Incluye', it.includes, P.GREEN, GREEN_BG, true, true) : 0;
    const hExc = it.excludes.length ? listBox(0, w, 'No incluye', it.excludes, ROSE, ROSE_BG, false, true) : 0;
    const tallest = Math.max(hInc, hExc);
    if (tallest <= bottom - margin - 10) ensure(tallest);
    if (it.includes.length) listBox(margin, w, 'Incluye', it.includes, P.GREEN, GREEN_BG, true);
    if (it.excludes.length) listBox(both ? margin + w + gap : margin, w, 'No incluye', it.excludes, ROSE, ROSE_BG, false);
    y += tallest + 8;
  }

  // ─── Politicas (las del paquete o, si no trae, las generales de la agencia) ───
  const policies = it.policies || data.tenant?.policies || '';
  if (policies.trim()) {
    ensure(24);
    y = sectionTitle(doc, 'Políticas y condiciones', y, margin, pageWidth);
    const w = pageWidth - margin * 2;
    for (const block of policyBlocks(policies)) {
      if (block.heading) {
        ensure(12);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(...P.NAVY);
        doc.text(pdfText(block.heading), margin, y);
        y += 5;
      }
      for (const line of block.lines) {
        const shout = isShoutLine(line);
        doc.setFont('helvetica', shout ? 'bold' : 'normal');
        doc.setFontSize(8.6);
        const wrapped = doc.splitTextToSize(pdfText(line), w - 5) as string[];
        ensure(wrapped.length * 4 + 1);
        doc.setFillColor(...P.LIGHT);
        doc.circle(margin + 1.2, y - 1.1, 0.6, 'F');
        doc.setTextColor(...(shout ? P.INK : P.SLATE));
        doc.text(wrapped, margin + 4, y);
        y += wrapped.length * 4 + 1.2;
      }
      y += 3;
    }
  }

  drawFooters(doc, {
    agency,
    contact: [data.tenant?.phone, data.tenant?.email]
      .filter(Boolean)
      .map((v) => pdfText(v))
      .join('  ·  '),
    note: 'Itinerario sujeto a cambios por condiciones operativas o climáticas.',
    margin,
  });

  const slug = pdfText(data.clientName)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  const fileName = `Itinerario_${slug || data.id.slice(-8).toUpperCase()}.pdf`;
  const blob = doc.output('blob');
  if (opts.download !== false) doc.save(fileName);
  return { blob, fileName };
}
