import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { P, TABLE, alignHeadToColumn, checkPageBreak, drawFooters, drawHeader, infoCards, noticeBox, progressBar, sectionTitle, statCards, tableMargin } from './pdf-premium';
import { coverPlan, planStanding, type ReceivedPayment } from './payment-allocation';

interface Payment {
  paymentNumber: number;
  dueDate: string;
  amount: number;
  paidAmount: number;
  status: string;
  paidDate?: string;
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
  isInternational?: boolean;
  // Hotel
  hotelId?: string;
  hotel?: HotelData;
  roomType?: string;
  reservationNumber?: string;
  numAdults?: number;
  numChildren?: number;
  pricePerNight?: number;
  numNights?: number;
  plan?: string;
  // Flight
  airline?: string;
  flightNumber?: string;
  origin?: string;
  flightDestination?: string;
  departureTime?: string;
  arrivalTime?: string;
  flightClass?: string;
  direction?: string;
  // Return leg (IDA_Y_VUELTA)
  returnDepartureTime?: string;
  returnArrivalTime?: string;
  returnFlightNumber?: string;
  // Tour
  tourName?: string;
  tourDate?: string;
  numPeople?: number;
  pricePerPerson?: number;
  // Transport
  transportType?: string;
}

interface SaleData {
  id: string;
  totalPrice: number;
  netCost?: number;
  downPayment?: number;
  paymentType?: string;
  saleDate: string;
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
  /** Cobros reales (anticipo y abonos) */
  received?: ReceivedPayment[];
  paymentFrequency?: string;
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

/** Get real image dimensions and calculate scaled size that fits within a max box */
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

/** Adds the watermark logo centered on every page */
async function addWatermarkToAllPages(doc: jsPDF, logoBase64: string) {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const wmMaxSize = 120;

  // Get proportional watermark dimensions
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
export async function generateReceiptPdf(sale: SaleData, opts: { download?: boolean } = {}): Promise<{ blob: Blob; fileName: string }> {
  const doc = new jsPDF('p', 'mm', 'a4');
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 15;
  let y = 15;

  // Load logo if available
  let logoBase64: string | null = null;
  if (sale.tenant?.logo) {
    logoBase64 = await loadImageAsBase64(`/api/files/${encodeURIComponent(sale.tenant.logo)}`);
  }

  // ─── ENCABEZADO premium: franja de color, logo y tipo de documento ───
  const agencyName = sale.tenant?.name || 'NIIX';
  const logoDims = logoBase64 ? await getScaledLogoDimensions(logoBase64, 100, 100) : null;
  y = drawHeader(doc, {
    agency: agencyName,
    contact: [sale.tenant?.phone ? `Tel. ${sale.tenant.phone}` : null, sale.tenant?.email, sale.tenant?.address],
    logo: logoBase64,
    logoDims,
    title: 'Estado de cuenta',
    lines: [`Folio ${sale.id.slice(-8).toUpperCase()}`, `Emitido el ${formatDate(new Date())}`],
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
        ['Nombre', sale.client?.fullName || '-'],
        ['Teléfono', sale.client?.phone || '-'],
        ['Email', sale.client?.email || '-'],
        ['Fecha de venta', formatDate(sale.saleDate)],
      ],
    },
    {
      title: 'Viaje',
      fields: [
        ['Destino', sale.destination?.name || '-'],
        ['Temporada', sale.destination?.season?.name || 'Sin temporada'],
        ['Salida', sale.departureDate ? formatDate(sale.departureDate) : '-'],
        ['Regreso', sale.returnDate ? formatDate(sale.returnDate) : '-'],
      ],
    }
  );

  // ─── SERVICIOS DEL PAQUETE ───
  const bookingItems = sale.items || [];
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
        item.reservationNumber || '-',
        item.roomType || '-',
        item.plan || '-',
        `${item.numAdults || 0} Ad. / ${item.numChildren || 0} Men.`,
        `${item.numNights || 0} noches`,
      ]);

      autoTable(doc, {
        startY: y,
        head: [['#', 'Hotel', '# Reservación', 'Tipo Hab.', 'Plan', 'Ocupación', 'Noches']],
        body: hotelBody,
        margin: tableMargin(margin),
        styles: { ...TABLE.styles, cellPadding: 2.5 },
        headStyles: TABLE.headStyles, alternateRowStyles: TABLE.alternateRowStyles,
        bodyStyles: TABLE.bodyStyles,
        columnStyles: { 0: { cellWidth: 14 }, 2: { fontStyle: 'bold' } },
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
        // Estimate needed height: name + classification + fields + includes/notIncludes + images
        let estimatedHeight = 30;
        if (h.plan || h.checkIn || h.checkOut) estimatedHeight += 12;
        if (h.idRequirement) estimatedHeight += 8;
        if (h.includes?.length) estimatedHeight += 6 + h.includes.length * 5;
        if (h.notIncludes?.length) estimatedHeight += 6 + h.notIncludes.length * 5;
        if (h.images?.length) estimatedHeight += 35;

        y = checkPageBreak(doc, y, estimatedHeight, margin);

        // Card background
        const cardX = margin;
        const cardW = pageWidth - margin * 2;
        const cardStartY = y;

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

        // Plan, Check-In, Check-Out in a row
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

        // Hotel images (load and render in a row, max 3 per row)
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

        // Draw card background behind content
        const cardEndY = y + 2;
        const cardH = cardEndY - cardStartY;
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.3);

        // Move to correct page and draw background behind the text
        // Since jsPDF draws in order, we need to use a workaround:
        // We'll draw a subtle bottom border instead
        doc.line(cardX, cardEndY, cardX + cardW, cardEndY);
        y = cardEndY + 4;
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
        const dep = fmtHHMM(item.departureTime);
        const arr = fmtHHMM(item.arrivalTime);
        if (dep || arr) timeStr = dep + (arr ? ` - ${arr}` : '');
        if (isRoundTrip) {
          const retDep = fmtHHMM(item.returnDepartureTime);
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
        head: [['Dirección', 'Aerolínea', 'Vuelo', 'Ruta', 'Horario', 'Clase']],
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
        const dep = fmtHHMM(item.departureTime);
        const arr = fmtHHMM(item.arrivalTime);
        if (dep || arr) timeStr = dep + (arr ? ` - ${arr}` : '');
        if (isRoundTrip) {
          const retDep = fmtHHMM(item.returnDepartureTime);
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
        head: [['Unidad', 'Dirección', 'Ruta', 'Horario', 'Pasajeros', 'Modalidad']],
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

  // ─── RESUMEN FINANCIERO ───
  y = checkPageBreak(doc, y, 45, margin);
  y = sectionTitle(doc, 'Resumen Financiero', y, margin, pageWidth);

  const isCash = sale.paymentType === 'CASH';
  const totalPaid = isCash
    ? sale.totalPrice
    : sale.payments.reduce((sum, p) => sum + (p.paidAmount || 0), 0) + (sale.downPayment || 0);
  const remaining = sale.totalPrice - totalPaid;
  const progress = Math.round((totalPaid / sale.totalPrice) * 100);

  y = statCards(doc, y, margin, pageWidth, [
    { label: 'Total del viaje', value: formatCurrency(sale.totalPrice), tone: 'navy' },
    { label: 'Total abonado', value: formatCurrency(totalPaid), tone: 'blue' },
    { label: remaining <= 0.01 ? 'Liquidado' : 'Saldo pendiente', value: formatCurrency(Math.max(0, remaining)), tone: remaining <= 0.01 ? 'green' : 'orange' },
  ]);
  y = progressBar(doc, y, margin, pageWidth, progress, `${progress}% del total pagado`);
  y += 4;

  // ─── PAYMENTS TABLE or CASH BADGE ───
  if (isCash) {
    y = checkPageBreak(doc, y, 25, margin);
    y = sectionTitle(doc, 'Método de Pago', y, margin, pageWidth);

    y = noticeBox(doc, y, margin, pageWidth, ['Viaje pagado de contado. ¡Gracias por tu confianza!'], P.GREEN, [236, 253, 245]);
  } else {
    y = checkPageBreak(doc, y, 20, margin);
    const freqLabel = sale.paymentFrequency
      ? sale.paymentFrequency === 'MENSUAL' ? 'Mensual' : sale.paymentFrequency === 'PERSONALIZADO' ? 'Personalizado' : 'Quincenal'
      : '';
    y = sectionTitle(doc, 'Historial de Pagos', y, margin, pageWidth, freqLabel ? `Frecuencia: ${freqLabel}` : undefined);

    // Como va el cliente contra su plan, en una frase
    const received = sale.received ?? [];
    const covered = new Map(coverPlan(sale.payments, received).map((c) => [c.paymentNumber, c]));
    const standing = planStanding(sale.payments);
    const shortDate = (d: string) => format(new Date(d), 'd MMM yyyy', { locale: es });
    let standingText =
      standing.status === 'settled'
        ? 'Plan de pagos liquidado.'
        : standing.status === 'behind'
          ? `Atrasado ${formatCurrency(Math.abs(standing.diff))}: a la fecha el plan pedía ${formatCurrency(standing.expected)} y se han abonado ${formatCurrency(standing.paid)}.`
          : standing.status === 'ahead'
            ? `Adelantado ${formatCurrency(standing.diff)}: a la fecha el plan pedía ${formatCurrency(standing.expected)} y se han abonado ${formatCurrency(standing.paid)}.`
            : 'Al corriente con el plan de pagos.';
    if (standing.next && standing.status !== 'settled') {
      standingText += ` Siguiente: pago #${standing.next.paymentNumber}, ${formatCurrency(standing.next.pending)} a más tardar el ${formatDate(standing.next.dueDate)}.`;
    }
    const standingColor: [number, number, number] =
      standing.status === 'behind' ? [220, 38, 38] : standing.status === 'ahead' || standing.status === 'settled' ? [22, 163, 74] : [37, 99, 235];
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...standingColor);
    const standingLines = doc.splitTextToSize(standingText, pageWidth - margin * 2) as string[];
    doc.text(standingLines, margin, y);
    y += standingLines.length * 4 + 1;
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...GRAY);
    doc.text('Cada abono cubre primero la cuota más antigua; si sobra, pasa a la siguiente.', margin, y);
    y += 3;

    const headers = ['#', 'Fecha de Vencimiento', 'Monto', 'Abonado', 'Pendiente', 'Estado', 'Cubierto con'];

    const body = sale.payments.map((p) => {
      const pending = Math.max(0, p.amount - (p.paidAmount || 0));
      const c = covered.get(p.paymentNumber);
      const statusText = c
        ? c.state === 'paid'
          ? c.paidLate ? 'Pagado\n(con atraso)' : 'Pagado'
          : c.state === 'overdue' ? 'Vencido' : c.state === 'partial' ? 'Parcial' : 'Pendiente'
        : p.status === 'PAID' ? 'Pagado' : p.status === 'PENDING' ? 'Pendiente' : 'Vencido';
      const pieces = c?.pieces.length
        ? c.pieces.map((piece) => `${shortDate(piece.date)}  ${formatCurrency(piece.amount)}`).join('\n')
        : p.paidDate ? formatDate(p.paidDate) : '-';
      return [
        String(p.paymentNumber),
        formatDate(p.dueDate),
        formatCurrency(p.amount),
        formatCurrency(p.paidAmount || 0),
        formatCurrency(pending),
        statusText,
        pieces,
      ];
    });
    // El anticipo va fuera de las cuotas: se muestra como fila "A" para que el total cuadre con lo abonado
    if ((sale.downPayment || 0) > 0) {
      const dpDate = received.find((r) => r.kind === 'anticipo')?.date ?? sale.saleDate;
      body.unshift([
        'A',
        'Anticipo',
        formatCurrency(sale.downPayment!),
        formatCurrency(sale.downPayment!),
        formatCurrency(0),
        'Pagado',
        `${shortDate(dpDate)}  ${formatCurrency(sale.downPayment!)}`,
      ]);
    }

    autoTable(doc, {
      startY: y,
      head: [headers],
      body,
      foot: [['', 'Total', formatCurrency(sale.totalPrice), formatCurrency(totalPaid), formatCurrency(Math.max(0, remaining)), '', '']],
      showFoot: 'lastPage',
      footStyles: { fillColor: [248, 250, 252], textColor: [30, 41, 59], fontStyle: 'bold', halign: 'right' },
      margin: tableMargin(margin),
      styles: { ...TABLE.styles, cellPadding: 3 },
      headStyles: TABLE.headStyles,
      alternateRowStyles: TABLE.alternateRowStyles,
      bodyStyles: TABLE.bodyStyles,
      columnStyles: {
        0: { halign: 'center', cellWidth: 10 },
        2: { halign: 'right' },
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'center' },
        6: { fontSize: 7, textColor: [71, 85, 105] },
      },
      didParseCell: (data) => {
        alignHeadToColumn(data);
        if (data.section === 'body' && data.column.index === 5) {
          const val = data.cell.raw as string;
          if (val.startsWith('Pagado')) data.cell.styles.textColor = [22, 163, 74];
          else if (val === 'Pendiente') data.cell.styles.textColor = [249, 115, 22];
          else if (val === 'Parcial') data.cell.styles.textColor = [37, 99, 235];
          else if (val === 'Vencido') data.cell.styles.textColor = [220, 38, 38];
        }
      },
    });

    // ─── PAGOS RECIBIDOS: el dinero que de verdad entro, tal como lo ve el cliente ───
    if (received.length) {
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
      // Tabla corta: si no cabe completa, empieza en la pagina siguiente
      y = checkPageBreak(doc, y, 30 + received.length * 8, margin);
      y = sectionTitle(doc, 'Pagos Recibidos', y, margin, pageWidth);

      const kindLabel = { anticipo: 'Anticipo', contado: 'Pago de contado', abono: 'Abono' } as const;
      const receivedTotal = received.reduce((s, r) => s + r.amount, 0);
      autoTable(doc, {
        startY: y,
        head: [['#', 'Fecha', 'Concepto', 'Monto']],
        body: received.map((r, i) => [String(i + 1), formatDate(r.date), kindLabel[r.kind], formatCurrency(r.amount)]),
        foot: [['', '', 'Total recibido', formatCurrency(receivedTotal)]],
        showFoot: 'lastPage',
        margin: tableMargin(margin),
        styles: { ...TABLE.styles, cellPadding: 3 },
        headStyles: TABLE.headStyles, alternateRowStyles: TABLE.alternateRowStyles,
        bodyStyles: TABLE.bodyStyles,
        footStyles: { fillColor: [239, 246, 255], textColor: [37, 99, 235], fontStyle: 'bold' },
        columnStyles: { 0: { halign: 'center', cellWidth: 10 }, 3: { halign: 'right' } },
        didParseCell: alignHeadToColumn,
      });
    }
  }

  // ─── NOTES ───
  if (!isCash) {
    const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
    y = finalY + 10;
  }

  if (sale.notes) {
    y = checkPageBreak(doc, y, 20, margin);
    y = sectionTitle(doc, 'Notas', y, margin, pageWidth);
    doc.setFontSize(9);
    doc.setTextColor(...GRAY);
    doc.setFont('helvetica', 'normal');
    const lines = doc.splitTextToSize(sale.notes, pageWidth - margin * 2);
    doc.text(lines, margin, y);
    y += lines.length * 4 + 8;
  }

  // ─── POLÍTICAS ───
  if (sale.tenant?.policies) {
    const policiesLines = doc.splitTextToSize(sale.tenant.policies, pageWidth - margin * 2);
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
    contact: [sale.tenant?.phone ? `Tel. ${sale.tenant.phone}` : null, sale.tenant?.email].filter(Boolean).join('  ·  '),
    note: `Estado de cuenta informativo. Para cualquier aclaración, comunícate con la agencia. Generado el ${formatDate(new Date())}.`,
    margin,
  });

  // ─── WATERMARK on all pages ───
  if (logoBase64) {
    await addWatermarkToAllPages(doc, logoBase64);
  }

  // Download
  const fileName = `estado_cuenta_${sale.client?.fullName?.replace(/\s+/g, '_') || 'cliente'}_${format(new Date(), 'yyyyMMdd')}.pdf`;
  if (opts.download !== false) doc.save(fileName);
  return { blob: doc.output("blob"), fileName };
}
