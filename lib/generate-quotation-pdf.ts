import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { normalizePriceDisplay, priceBreakdown, showsItems, showsTotal } from './price-breakdown';
import { P, TABLE, alignHeadToColumn, checkPageBreak, drawFooters, drawHeader, infoCards, noticeBox, progressBar, sectionTitle, statCards, tableMargin } from './pdf-premium';

interface Payment {
  paymentNumber: number;
  dueDate: string;
  amount: number;
  paidAmount: number;
  status: string;
}

interface HotelData {
  id: string;
  name: string;
  stars?: number;
  diamonds?: number;
  plan?: string;
  checkIn?: string;
  checkOut?: string;
  checkInNote?: string;
  checkOutNote?: string;
  idRequirement?: string;
  includes?: string[];
  notIncludes?: string[];
  images?: string[];
}

interface BookingItem {
  type: string;
  cost: number;
  salePrice?: number | null;
  description?: string | null;
  isInternational?: boolean;
  hotelId?: string;
  hotel?: HotelData;
  roomType?: string;
  numAdults?: number;
  numChildren?: number;
  pricePerNight?: number;
  numNights?: number;
  checkIn?: string | null;
  checkOut?: string | null;
  plan?: string;
  airline?: string;
  flightNumber?: string;
  origin?: string;
  flightDestination?: string;
  departureTime?: string;
  arrivalTime?: string;
  flightClass?: string;
  direction?: string;
  serviceDate?: string | null;
  returnServiceDate?: string | null;
  // Return leg (IDA_Y_VUELTA)
  returnDepartureTime?: string;
  returnArrivalTime?: string;
  returnFlightNumber?: string;
  tourName?: string;
  tourDate?: string;
  numPeople?: number;
  pricePerPerson?: number;
  // Transport
  transportType?: string;
}

/** "12 jul" para fechas de servicios (vacio si no hay). */
function shortDay(value?: string | null): string {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
}

interface QuotationData {
  id: string;
  totalPrice: number;
  // TOTAL | ITEMS | BOTH (lib/price-breakdown.ts)
  priceDisplay?: string;
  downPayment?: number;
  paymentType?: string;
  numberOfPayments?: number;
  saleDate: string;
  expirationDate?: string;
  notes?: string;
  client: {
    fullName: string;
    phone: string;
    email?: string;
  };
  departureDate?: string;
  returnDate?: string;
  destination?: {
    name: string;
    season?: { name: string };
  };
  payments: Payment[];
  items?: BookingItem[];
  tenant?: {
    name: string;
    phone?: string;
    email?: string;
    address?: string;
    logo?: string;
    policies?: string | null;
  };
}

const GRAY = [100, 116, 139] as const;
const DARK = [30, 41, 59] as const;

function formatDate(date: string | Date) {
  return format(new Date(date), "d 'de' MMMM 'de' yyyy", { locale: es });
}

function formatCurrency(amount: number) {
  return `$${amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}`;
}

async function loadImageAsBase64(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function getScaledLogoDimensions(
  base64: string,
  maxWidth: number,
  maxHeight: number
): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const { naturalWidth, naturalHeight } = img;
      if (naturalWidth === 0 || naturalHeight === 0) {
        resolve({ width: maxWidth, height: maxHeight });
        return;
      }
      const ratio = Math.min(maxWidth / naturalWidth, maxHeight / naturalHeight);
      resolve({
        width: naturalWidth * ratio,
        height: naturalHeight * ratio,
      });
    };
    img.onerror = () => resolve({ width: maxWidth, height: maxHeight });
    img.src = base64;
  });
}


/** Draws a filled 5-pointed star at (cx, cy) with given size in mm */
function drawStar(doc: jsPDF, cx: number, cy: number, size: number) {
  const outerR = size / 2;
  const innerR = outerR * 0.382;
  const points: [number, number][] = [];
  for (let i = 0; i < 10; i++) {
    const angle = (i * 36 - 90) * (Math.PI / 180);
    const r = i % 2 === 0 ? outerR : innerR;
    points.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
  }
  const lines: [number, number][] = [];
  for (let i = 1; i < points.length; i++) {
    lines.push([points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]]);
  }
  doc.lines(lines, points[0][0], points[0][1], [1, 1], 'F', true);
}

/** Draws a filled diamond/rhombus at (cx, cy) with given size in mm */
function drawDiamond(doc: jsPDF, cx: number, cy: number, size: number) {
  const halfW = size / 2 * 0.7;
  const halfH = size / 2;
  const startX = cx;
  const startY = cy - halfH;
  const dLines: [number, number][] = [
    [halfW, halfH],
    [-halfW, halfH],
    [-halfW, -halfH],
  ];
  doc.lines(dLines, startX, startY, [1, 1], 'F', true);
}

async function addWatermarkToAllPages(doc: jsPDF, logoBase64: string) {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const wmMaxSize = 120;

  const wmDims = await getScaledLogoDimensions(logoBase64, wmMaxSize, wmMaxSize);

  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);

    const gState = new (doc as any).GState({ opacity: 0.06 });
    doc.saveGraphicsState();
    doc.setGState(gState);

    try {
      doc.addImage(
        logoBase64,
        'AUTO',
        (pageWidth - wmDims.width) / 2,
        (pageHeight - wmDims.height) / 2,
        wmDims.width,
        wmDims.height
      );
    } catch {
      // silently ignore if image fails
    }

    doc.restoreGraphicsState();
  }
}

/** Descarga el PDF; con { download: false } solo lo devuelve (p. ej. para mandarlo por WhatsApp). */
export async function generateQuotationPdf(quotation: QuotationData, opts: { download?: boolean } = {}): Promise<{ blob: Blob; fileName: string }> {
  const doc = new jsPDF('p', 'mm', 'a4');
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 15;
  let y = 15;

  // Load logo if available
  let logoBase64: string | null = null;
  if (quotation.tenant?.logo) {
    logoBase64 = await loadImageAsBase64(`/api/files/${encodeURIComponent(quotation.tenant.logo)}`);
  }

  // ─── ENCABEZADO premium: franja de color, logo y tipo de documento ───
  const agencyName = quotation.tenant?.name || 'NIIX';
  const logoDims = logoBase64 ? await getScaledLogoDimensions(logoBase64, 100, 100) : null;
  y = drawHeader(doc, {
    agency: agencyName,
    contact: [quotation.tenant?.phone ? `Tel. ${quotation.tenant.phone}` : null, quotation.tenant?.email, quotation.tenant?.address],
    logo: logoBase64,
    logoDims,
    title: 'Cotización',
    lines: [`Folio ${quotation.id.slice(-8).toUpperCase()}`, `Emitida el ${formatDate(quotation.saleDate)}`],
    badge: quotation.expirationDate ? { text: `VÁLIDA HASTA ${formatDate(quotation.expirationDate).toUpperCase()}`, color: P.GOLD } : null,
    margin,
  });

  // ─── CLIENTE Y VIAJE ───
  y = infoCards(
    doc,
    y,
    margin,
    pageWidth,
    {
      title: 'Cliente',
      fields: [
        ['Nombre', quotation.client?.fullName || '-'],
        ['Teléfono', quotation.client?.phone || '-'],
        ['Email', quotation.client?.email || '-'],
        ['Fecha de cotización', formatDate(quotation.saleDate)],
      ],
    },
    {
      title: 'Viaje',
      fields: [
        ['Destino', quotation.destination?.name || '-'],
        ['Temporada', quotation.destination?.season?.name || 'Sin temporada'],
        ['Salida', quotation.departureDate ? formatDate(quotation.departureDate) : '-'],
        ['Regreso', quotation.returnDate ? formatDate(quotation.returnDate) : '-'],
      ],
    }
  );

  // ─── SERVICIOS DEL PAQUETE ───
  const bookingItems = quotation.items || [];
  if (bookingItems.length > 0) {
    const hotelItems = bookingItems.filter(i => i.type === 'HOTEL');
    const flightItems = bookingItems.filter(i => i.type === 'FLIGHT');
    const tourItems = bookingItems.filter(i => i.type === 'TOUR');

    y = checkPageBreak(doc, y, 30, margin);
    y = sectionTitle(doc, 'Servicios del Paquete', y, margin, pageWidth);

    // Hotel items table
    if (hotelItems.length > 0) {
      doc.setFontSize(10);
      doc.setTextColor(...DARK);
      doc.setFont('helvetica', 'bold');
      doc.text('Hospedaje', margin, y);
      y += 4;

      const hotelBody = hotelItems.map((item, idx) => [
        `Hab. ${idx + 1}`,
        item.hotel?.name || '-',
        item.roomType || '-',
        item.plan || '-',
        item.checkIn && item.checkOut ? `${shortDay(item.checkIn)} - ${shortDay(item.checkOut)}` : '-',
        `${item.numAdults || 0} Ad. / ${item.numChildren || 0} Men.`,
        `${item.numNights || 0} noches`,
      ]);

      autoTable(doc, {
        startY: y,
        head: [['#', 'Hotel', 'Tipo Hab.', 'Plan', 'Fechas', 'Ocupación', 'Noches']],
        body: hotelBody,
        margin: tableMargin(margin),
        styles: { ...TABLE.styles, cellPadding: 2.5 },
        headStyles: TABLE.headStyles, alternateRowStyles: TABLE.alternateRowStyles,
        bodyStyles: TABLE.bodyStyles,
        columnStyles: { 0: { cellWidth: 14 } },
      });
      y = (doc as any).lastAutoTable.finalY + 6;

      // ── Hotel detail cards (unique hotels) ──
      const uniqueHotels: HotelData[] = [];
      const seenHIds = new Set<string>();
      for (const hi of hotelItems) {
        if (hi.hotel && !seenHIds.has(hi.hotel.id)) {
          seenHIds.add(hi.hotel.id);
          uniqueHotels.push(hi.hotel);
        }
      }

      for (const h of uniqueHotels) {
        let estimatedHeight = 30;
        if (h.plan || h.checkIn || h.checkOut) estimatedHeight += 12;
        if (h.idRequirement) estimatedHeight += 8;
        if (h.includes?.length) estimatedHeight += 6 + h.includes.length * 5;
        if (h.notIncludes?.length) estimatedHeight += 6 + h.notIncludes.length * 5;
        if (h.images?.length) estimatedHeight += 35;

        y = checkPageBreak(doc, y, estimatedHeight, margin);

        const cardX = margin;
        const cardW = pageWidth - margin * 2;

        // Hotel name
        doc.setFontSize(12);
        doc.setTextColor(...P.ROYAL);
        doc.setFont('helvetica', 'bold');
        doc.text(h.name, cardX + 4, y + 5);
        y += 8;

        // Stars and diamonds (drawn as vector icons)
        const hasStars = (h.stars || 0) > 0;
        const hasDiamonds = (h.diamonds || 0) > 0;
        if (hasStars || hasDiamonds) {
          let classifX = cardX + 4;
          const iconSize = 3;
          const iconGap = 1;
          const iconCenterY = y + 3;

          if (hasStars) {
            doc.setFillColor(234, 179, 8);
            doc.setDrawColor(234, 179, 8);
            for (let si = 0; si < h.stars!; si++) {
              drawStar(doc, classifX + iconSize / 2, iconCenterY, iconSize);
              classifX += iconSize + iconGap;
            }
            classifX += 1.5;
            doc.setFontSize(8);
            doc.setTextColor(234, 179, 8);
            doc.setFont('helvetica', 'bold');
            const starLabel = `${h.stars} Estrella${h.stars! > 1 ? 's' : ''}`;
            doc.text(starLabel, classifX, iconCenterY + 1);
            classifX += doc.getTextWidth(starLabel) + 5;
          }

          if (hasDiamonds) {
            doc.setFillColor(59, 130, 246);
            doc.setDrawColor(59, 130, 246);
            for (let di = 0; di < h.diamonds!; di++) {
              drawDiamond(doc, classifX + iconSize / 2, iconCenterY, iconSize);
              classifX += iconSize + iconGap;
            }
            classifX += 1.5;
            doc.setFontSize(8);
            doc.setTextColor(59, 130, 246);
            doc.setFont('helvetica', 'bold');
            const diamondLabel = `${h.diamonds} Diamante${h.diamonds! > 1 ? 's' : ''}`;
            doc.text(diamondLabel, classifX, iconCenterY + 1);
          }

          y += 6;
        }

        // Plan, Check-In, Check-Out
        const infoFields: { label: string; value: string }[] = [];
        if (h.plan) infoFields.push({ label: 'Plan', value: h.plan });
        if (h.checkIn) infoFields.push({ label: 'Check-In', value: h.checkIn + (h.checkInNote ? ` (${h.checkInNote})` : '') });
        if (h.checkOut) infoFields.push({ label: 'Check-Out', value: h.checkOut + (h.checkOutNote ? ` (${h.checkOutNote})` : '') });

        if (infoFields.length > 0) {
          const fieldW = cardW / infoFields.length;
          for (let fi = 0; fi < infoFields.length; fi++) {
            const fx = cardX + 4 + fi * fieldW;
            doc.setFontSize(7);
            doc.setTextColor(...GRAY);
            doc.setFont('helvetica', 'normal');
            doc.text(infoFields[fi].label, fx, y + 3);
            doc.setFontSize(9);
            doc.setTextColor(...DARK);
            doc.setFont('helvetica', 'bold');
            doc.text(infoFields[fi].value, fx, y + 7);
          }
          y += 11;
        }

        // ID Requirement
        if (h.idRequirement) {
          doc.setFontSize(8);
          doc.setTextColor(146, 64, 14);
          doc.setFont('helvetica', 'bold');
          doc.text(`Identificacion requerida: ${h.idRequirement}`, cardX + 4, y + 3);
          y += 7;
        }

        // Includes
        if (h.includes && h.includes.length > 0) {
          doc.setFontSize(9);
          doc.setTextColor(22, 163, 74);
          doc.setFont('helvetica', 'bold');
          doc.text('Incluye:', cardX + 4, y + 3);
          y += 5;
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(...DARK);
          doc.setFontSize(8);
          for (const inc of h.includes) {
            doc.text(`  + ${inc}`, cardX + 6, y + 3);
            y += 4.5;
          }
          y += 1;
        }

        // Not Includes
        if (h.notIncludes && h.notIncludes.length > 0) {
          doc.setFontSize(9);
          doc.setTextColor(220, 38, 38);
          doc.setFont('helvetica', 'bold');
          doc.text('No Incluye:', cardX + 4, y + 3);
          y += 5;
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(...DARK);
          doc.setFontSize(8);
          for (const ni of h.notIncludes) {
            doc.text(`  - ${ni}`, cardX + 6, y + 3);
            y += 4.5;
          }
          y += 1;
        }

        // Hotel images
        if (h.images && h.images.length > 0) {
          const imgWidth = (cardW - 16) / 3;
          const imgHeight = 28;
          let imgX = cardX + 4;
          let imgCount = 0;
          for (const imgPath of h.images.slice(0, 6)) {
            try {
              const imgUrl = `/api/files/${encodeURIComponent(imgPath)}`;
              const imgBase64 = await loadImageAsBase64(imgUrl);
              if (imgBase64) {
                y = checkPageBreak(doc, y, imgHeight + 4, margin);
                doc.addImage(imgBase64, 'AUTO', imgX, y + 2, imgWidth - 2, imgHeight);
                imgX += imgWidth;
                imgCount++;
                if (imgCount % 3 === 0) {
                  imgX = cardX + 4;
                  y += imgHeight + 3;
                }
              }
            } catch {
              // skip failed image
            }
          }
          if (imgCount % 3 !== 0) {
            y += imgHeight + 3;
          }
        }

        // Bottom border
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.3);
        doc.line(cardX, y + 2, cardX + cardW, y + 2);
        y += 6;
      }
    }

    // Flight items table
    if (flightItems.length > 0) {
      y = checkPageBreak(doc, y, 20, margin);
      doc.setFontSize(10);
      doc.setTextColor(...DARK);
      doc.setFont('helvetica', 'bold');
      doc.text('Vuelos', margin, y);
      y += 4;

      const flightBody = flightItems.map((item) => {
        const fmtHHMM = (d: string | undefined) => {
          if (!d) return '';
          const dt = new Date(d);
          return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
        };
        const isRoundTrip = item.direction === 'IDA_Y_VUELTA';
        let timeStr = '';
        const dep = [shortDay(item.serviceDate), fmtHHMM(item.departureTime)].filter(Boolean).join(' ');
        const arr = fmtHHMM(item.arrivalTime);
        if (dep || arr) timeStr = dep + (arr ? ` - ${arr}` : '');
        if (isRoundTrip) {
          const retDep = [shortDay(item.returnServiceDate), fmtHHMM(item.returnDepartureTime)].filter(Boolean).join(' ');
          const retArr = fmtHHMM(item.returnArrivalTime);
          if (retDep || retArr) {
            timeStr += (timeStr ? '\n' : '') + 'Reg: ' + retDep + (retArr ? ` - ${retArr}` : '');
          }
        }
        const vueloStr = item.flightNumber || '-';
        const vueloFull = isRoundTrip && item.returnFlightNumber
          ? `${vueloStr}\n${item.returnFlightNumber}`
          : vueloStr;
        const dirLabel = isRoundTrip ? 'Ida y Vuelta' : item.direction === 'IDA' ? 'Ida' : 'Regreso';
        return [
          dirLabel,
          item.airline || '-',
          vueloFull,
          `${item.origin || '?'} -> ${item.flightDestination || '?'}`,
          timeStr || '-',
          item.flightClass === 'ECONOMICA' ? 'Económica' : item.flightClass === 'BUSINESS' ? 'Business' : item.flightClass || '-',
        ];
      });

      autoTable(doc, {
        startY: y,
        head: [['Dirección', 'Aerolínea', 'Vuelo', 'Ruta', 'Fecha y hora', 'Clase']],
        body: flightBody,
        margin: tableMargin(margin),
        styles: { ...TABLE.styles, cellPadding: 2.5 },
        headStyles: TABLE.headStyles, alternateRowStyles: TABLE.alternateRowStyles,
        bodyStyles: TABLE.bodyStyles,
        columnStyles: {},
      });
      y = (doc as any).lastAutoTable.finalY + 6;
    }

    // Tour items table
    if (tourItems.length > 0) {
      y = checkPageBreak(doc, y, 20, margin);
      doc.setFontSize(10);
      doc.setTextColor(...DARK);
      doc.setFont('helvetica', 'bold');
      doc.text('Tours', margin, y);
      y += 4;

      const tourBody = tourItems.map((item) => [
        item.tourName || '-',
        item.tourDate ? formatDate(item.tourDate) : '-',
        String(item.numPeople || 0),
      ]);

      autoTable(doc, {
        startY: y,
        head: [['Tour', 'Fecha', 'Personas']],
        body: tourBody,
        margin: tableMargin(margin),
        styles: { ...TABLE.styles, cellPadding: 2.5 },
        headStyles: TABLE.headStyles, alternateRowStyles: TABLE.alternateRowStyles,
        bodyStyles: TABLE.bodyStyles,
        columnStyles: { 2: { halign: 'center' } },
      });
      y = (doc as any).lastAutoTable.finalY + 6;
    }

    // Transport items table
    const transferItems = bookingItems.filter(i => i.type === 'TRANSFER');
    if (transferItems.length > 0) {
      y = checkPageBreak(doc, y, 20, margin);
      doc.setFontSize(10);
      doc.setTextColor(...DARK);
      doc.setFont('helvetica', 'bold');
      doc.text('Transporte Terrestre', margin, y);
      y += 4;

      const transferBody = transferItems.map((item) => {
        const fmtHHMM = (d: string | undefined) => {
          if (!d) return '';
          const dt = new Date(d);
          return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
        };
        const isRoundTrip = item.direction === 'IDA_Y_VUELTA';
        let timeStr = '';
        const dep = [shortDay(item.serviceDate), fmtHHMM(item.departureTime)].filter(Boolean).join(' ');
        const arr = fmtHHMM(item.arrivalTime);
        if (dep || arr) timeStr = dep + (arr ? ` - ${arr}` : '');
        if (isRoundTrip) {
          const retDep = [shortDay(item.returnServiceDate), fmtHHMM(item.returnDepartureTime)].filter(Boolean).join(' ');
          const retArr = fmtHHMM(item.returnArrivalTime);
          if (retDep || retArr) {
            timeStr += (timeStr ? '\n' : '') + 'Reg: ' + retDep + (retArr ? ` - ${retArr}` : '');
          }
        }
        const dirLabel = isRoundTrip ? 'Ida y Vuelta' : item.direction === 'IDA' ? 'Ida' : 'Regreso';
        return [
          item.transportType || 'Transporte',
          dirLabel,
          `${item.origin || '?'} -> ${item.flightDestination || '?'}`,
          timeStr || '-',
          String(item.numPeople || 0),
          item.isInternational ? 'Internacional' : 'Nacional',
        ];
      });

      autoTable(doc, {
        startY: y,
        head: [['Unidad', 'Dirección', 'Ruta', 'Fecha y hora', 'Pasajeros', 'Modalidad']],
        body: transferBody,
        margin: tableMargin(margin),
        styles: { ...TABLE.styles, cellPadding: 2.5 },
        headStyles: TABLE.headStyles, alternateRowStyles: TABLE.alternateRowStyles,
        bodyStyles: TABLE.bodyStyles,
        columnStyles: { 4: { halign: 'center' } },
      });
      y = (doc as any).lastAutoTable.finalY + 6;
    }

    // Total services cost
    doc.setFontSize(9);
    doc.setTextColor(...DARK);
    doc.setFont('helvetica', 'bold');
    y += 10;
  }

  // ─── PRECIO POR SERVICIO (solo si la cotizacion lo pide; nunca costos) ───
  const priceDisplay = normalizePriceDisplay(quotation.priceDisplay);
  const priceLines = showsItems(priceDisplay) ? priceBreakdown(bookingItems.map((i) => ({ ...i, hotelName: i.hotel?.name ?? null }))) : [];
  const showTotal = showsTotal(priceDisplay) || priceLines.length === 0;
  if (priceLines.length > 0) {
    y = checkPageBreak(doc, y, 30, margin);
    y = sectionTitle(doc, 'Precio por Servicio', y, margin, pageWidth);
    // La fuente del PDF no tiene la flecha
    const pdfText = (s: string) => s.replace(/→/g, '-');
    autoTable(doc, {
      startY: y,
      head: [['Servicio', 'Detalle', 'Precio']],
      body: priceLines.map((l) => [pdfText(l.title), pdfText(l.detail) || '-', formatCurrency(l.price)]),
      foot: showTotal ? [['Total', '', formatCurrency(quotation.totalPrice)]] : undefined,
      margin: tableMargin(margin),
      styles: { ...TABLE.styles, cellPadding: 2.5 },
      headStyles: TABLE.headStyles,
      footStyles: { ...TABLE.headStyles },
      alternateRowStyles: TABLE.alternateRowStyles,
      bodyStyles: TABLE.bodyStyles,
      columnStyles: { 2: { halign: 'right', cellWidth: 32 } },
      didParseCell: (data) => {
        alignHeadToColumn(data);
        if (data.section === 'foot' && data.column.index === 2) data.cell.styles.halign = 'right';
      },
    });
    y = (doc as any).lastAutoTable.finalY + 10;
  }

  // ─── RESUMEN FINANCIERO ───
  y = checkPageBreak(doc, y, 45, margin);
  y = sectionTitle(doc, 'Resumen Financiero', y, margin, pageWidth);

  const isCash = quotation.paymentType === 'CASH';

  const numPayments = quotation.numberOfPayments || 1;
  const perPayment = numPayments > 0 ? Math.floor((quotation.totalPrice - (quotation.downPayment || 0)) / numPayments) : 0;
  // Con "precio por servicio" no se muestra el total
  const summaryCards: Parameters<typeof statCards>[4] = [
    ...(showTotal ? [{ label: 'Total del viaje', value: formatCurrency(quotation.totalPrice), tone: 'navy' as const }] : []),
    ...(isCash
      ? []
      : [
          { label: 'Anticipo', value: formatCurrency(quotation.downPayment || 0), tone: 'purple' as const },
          { label: `${numPayments} pagos de`, value: formatCurrency(perPayment), tone: 'blue' as const },
        ]),
  ];
  if (summaryCards.length > 0) y = statCards(doc, y, margin, pageWidth, summaryCards);
  y += 2;

  // ─── PAYMENTS TABLE or CASH BADGE ───
  if (isCash) {
    y = checkPageBreak(doc, y, 25, margin);
    y = sectionTitle(doc, 'Metodo de Pago', y, margin, pageWidth);

    y = noticeBox(doc, y, margin, pageWidth, ['Pago de contado: un solo pago por el total del viaje.'], P.ROYAL, [239, 246, 255]);
  } else {
    y = checkPageBreak(doc, y, 20, margin);
    y = sectionTitle(doc, 'Plan de Pagos Propuesto', y, margin, pageWidth);

    const headers = ['#', 'Fecha de Vencimiento', 'Monto', 'Estado'];

    const body = quotation.payments.map((p) => [
      String(p.paymentNumber),
      formatDate(p.dueDate),
      formatCurrency(p.amount),
      'Pendiente',
    ]);

    autoTable(doc, {
      startY: y,
      head: [headers],
      body,
      margin: tableMargin(margin),
      styles: { ...TABLE.styles, cellPadding: 3 },
      headStyles: TABLE.headStyles,
      alternateRowStyles: TABLE.alternateRowStyles,
      bodyStyles: TABLE.bodyStyles,
      columnStyles: {
        0: { halign: 'center', cellWidth: 10 },
        2: { halign: 'right' },
        3: { halign: 'center' },
      },
      didParseCell: (data) => {
        alignHeadToColumn(data);
        if (data.section === 'body' && data.column.index === 3) {
          data.cell.styles.textColor = [...P.MUTED];
        }
      },
    });
  }

  // ─── NOTES ───
  if (!isCash) {
    const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
    y = finalY + 10;
  }

  if (quotation.notes) {
    y = checkPageBreak(doc, y, 20, margin);
    y = sectionTitle(doc, 'Notas', y, margin, pageWidth);
    doc.setFontSize(9);
    doc.setTextColor(...GRAY);
    doc.setFont('helvetica', 'normal');
    const lines = doc.splitTextToSize(quotation.notes, pageWidth - margin * 2);
    doc.text(lines, margin, y);
    y += lines.length * 4 + 8;
  }

  // ─── DISCLAIMER ───
  y = checkPageBreak(doc, y, 22, margin);
  y = noticeBox(
    doc,
    y,
    margin,
    pageWidth,
    [
      'Esta cotización es un documento informativo y no representa un compromiso de venta.',
      quotation.expirationDate
        ? `Válida hasta el ${formatDate(quotation.expirationDate)}. Los precios están sujetos a disponibilidad.`
        : 'Los precios están sujetos a disponibilidad.',
    ],
    P.GOLD,
    [255, 251, 235]
  );

  // ─── POLÍTICAS ───
  if (quotation.tenant?.policies) {
    const policiesLines = doc.splitTextToSize(quotation.tenant.policies, pageWidth - margin * 2);
    const policiesHeight = policiesLines.length * 4 + 20;
    y = checkPageBreak(doc, y, policiesHeight, margin);

    y = sectionTitle(doc, 'Políticas y Condiciones', y, margin, pageWidth);

    doc.setFontSize(8);
    doc.setTextColor(...GRAY);
    doc.setFont('helvetica', 'normal');
    doc.text(policiesLines, margin, y);
    y += policiesLines.length * 4 + 8;
  }

  // ─── PIE en todas las paginas ───
  drawFooters(doc, {
    agency: agencyName,
    contact: [quotation.tenant?.phone ? `Tel. ${quotation.tenant.phone}` : null, quotation.tenant?.email].filter(Boolean).join('  ·  '),
    note: `Cotización informativa; precios sujetos a disponibilidad. Generado el ${formatDate(new Date())}.`,
    margin,
  });

  // ─── WATERMARK on all pages ───
  if (logoBase64) {
    await addWatermarkToAllPages(doc, logoBase64);
  }

  // Download
  const fileName = `cotizacion_${quotation.client?.fullName?.replace(/\s+/g, '_') || 'cliente'}_${format(new Date(), 'yyyyMMdd')}.pdf`;
  if (opts.download !== false) doc.save(fileName);
  return { blob: doc.output("blob"), fileName };
}
