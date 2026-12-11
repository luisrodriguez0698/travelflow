// Calendario en formato iCalendar (.ics) para suscribirse desde Google Calendar,
// iPhone u Outlook. Sin dependencias de servidor (lo prueban los tests).

export interface IcalEvent {
  uid: string;
  /** Dia del evento (evento de todo el dia) en formato YYYY-MM-DD */
  day: string;
  title: string;
  description?: string;
  url?: string;
}

/** Escapa texto segun RFC 5545 (\\ ; , y saltos de linea). */
export function icalEscape(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

const encoder = new TextEncoder();

/** Corta renglones largos (max. 75 octetos) como pide el estandar. */
export function icalFold(line: string): string {
  if (encoder.encode(line).length <= 75) return line;
  const out: string[] = [];
  let current = '';
  for (const ch of line) {
    const limit = out.length === 0 ? 75 : 74; // los renglones de continuacion empiezan con un espacio
    if (encoder.encode(current + ch).length > limit) {
      out.push(current);
      current = ch;
    } else {
      current += ch;
    }
  }
  out.push(current);
  return out.join('\r\n ');
}

const compactDay = (day: string) => day.replace(/-/g, '');

function nextDay(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Fecha guardada -> dia en la zona de Mexico (YYYY-MM-DD). */
export function mexicoDay(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export function buildIcal(calendarName: string, events: IcalEvent[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//NIIX//Calendario//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icalEscape(calendarName)}`,
    'X-WR-TIMEZONE:America/Mexico_City',
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
    'X-PUBLISHED-TTL:PT6H',
  ];
  for (const e of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.uid}@travelflow`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compactDay(e.day)}`,
      `DTEND;VALUE=DATE:${compactDay(nextDay(e.day))}`,
      `SUMMARY:${icalEscape(e.title)}`,
      'TRANSP:TRANSPARENT'
    );
    if (e.description) lines.push(`DESCRIPTION:${icalEscape(e.description)}`);
    if (e.url) lines.push(`URL:${e.url}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(icalFold).join('\r\n') + '\r\n';
}
