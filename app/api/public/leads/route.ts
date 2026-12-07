import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { usersWithPermission, notifyUsers } from '@/lib/activity';
import { dayToDate, leadFolio, logLeadActivity, isOpenStage } from '@/lib/leads';
import { formatPhone, parsePhone } from '@/lib/phone';

export const dynamic = 'force-dynamic';

// Formulario "Cotizar viaje" de la pagina web de la agencia (publico, sin sesion).
// La agencia sale del dominio desde el que se envia, no de lo que mande el navegador.

const APP_HOSTNAME = process.env.NEXT_PUBLIC_APP_HOSTNAME ?? 'localhost';

const dayStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const schema = z.object({
  tenantId: z.string().max(40).optional(),
  fullName: z.string().trim().min(2, 'Escribe tu nombre').max(120),
  phone: z
    .string()
    .trim()
    .max(30)
    .refine((v) => {
      const n = v.replace(/\D/g, '').length;
      return n >= 8 && n <= 15;
    }, 'Escribe un WhatsApp válido'),
  destination: z.string().trim().max(120).optional().nullable(),
  travelFrom: dayStr.optional().nullable().or(z.literal('')),
  travelTo: dayStr.optional().nullable().or(z.literal('')),
  adults: z.number().int().min(0).max(99).optional().nullable(),
  children: z.number().int().min(0).max(99).optional().nullable(),
  // Trampa para bots: un campo oculto que una persona nunca llena
  website: z.string().max(200).optional(),
});

async function tenantFor(request: NextRequest, requested?: string) {
  const host = (request.headers.get('host') ?? '').split(':')[0].toLowerCase();
  const isApp = host === APP_HOSTNAME || host === `www.${APP_HOSTNAME}` || host.startsWith('localhost') || host.startsWith('127.0.0.1');
  if (!isApp) {
    // Dominio propio (viajaentrenubes.com) o subdominio (agencia.travelflow...)
    const sub = host.endsWith(`.${APP_HOSTNAME}`) ? host.slice(0, -(APP_HOSTNAME.length + 1)) : null;
    return prisma.tenant.findFirst({
      where: { OR: [{ customDomain: host }, ...(sub ? [{ subdomain: sub }] : [])] },
      select: { id: true, name: true },
    });
  }
  // Vista previa desde el dominio de TravelFlow: solo agencias con pagina web
  if (!requested) return null;
  return prisma.tenant.findFirst({
    where: { id: requested, OR: [{ customDomain: { not: null } }, { subdomain: { not: null } }] },
    select: { id: true, name: true },
  });
}

const fmtDay = (d: string) => {
  const [y, m, day] = d.split('-');
  return `${day}/${m}/${y}`;
};

export async function POST(request: NextRequest) {
  try {
    const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'local';
    const rl = rateLimit(`public-lead:${ip}`, 5, 10 * 60 * 1000);
    if (!rl.allowed) return NextResponse.json({ error: 'Demasiados intentos, intenta más tarde' }, { status: 429 });

    const parsed = schema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.errors[0].message }, { status: 400 });
    const d = parsed.data;
    // Bot: se responde "bien" para no darle pistas, pero no se guarda nada
    if (d.website) return NextResponse.json({ folio: null });

    const tenant = await tenantFor(request, d.tenantId);
    if (!tenant) return NextResponse.json({ error: 'Agencia no encontrada' }, { status: 404 });
    const tenantRl = rateLimit(`public-lead-tenant:${tenant.id}`, 60, 60 * 60 * 1000);
    if (!tenantRl.allowed) return NextResponse.json({ error: 'Intenta más tarde' }, { status: 429 });

    const digits = d.phone.replace(/\D/g, '');
    const parsedPhone = parsePhone(d.phone.trim().startsWith('+') ? `+${digits}` : digits);
    const phone = formatPhone(parsedPhone.country, parsedPhone.national) || `+${digits}`;
    const travelFrom = d.travelFrom || null;
    const travelTo = d.travelTo || null;
    const summary = [
      d.destination && `Destino: ${d.destination}`,
      travelFrom && `Llegada: ${fmtDay(travelFrom)}`,
      travelTo && `Salida: ${fmtDay(travelTo)}`,
      d.adults != null && `Adultos: ${d.adults}`,
      d.children ? `Niños: ${d.children}` : null,
    ]
      .filter(Boolean)
      .join(' · ');

    // ¿Ya habia escrito? (mismo telefono, sigue abierto y es de los ultimos 30 dias)
    const existing = await prisma.lead.findFirst({
      where: { tenantId: tenant.id, phone: { endsWith: digits.slice(-10) }, createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, stage: true, assignedTo: true, destination: true },
    });

    let leadId: string;
    let isNew = false;
    if (existing && isOpenStage(existing.stage)) {
      leadId = existing.id;
      await prisma.$transaction(async (tx) => {
        if (!existing.destination && d.destination) await tx.lead.update({ where: { id: existing.id }, data: { destination: d.destination } });
        await logLeadActivity(tx, { tenantId: tenant.id, leadId: existing.id, type: 'NOTE', body: `Volvió a pedir cotización desde la página web${summary ? `: ${summary}` : ''}` });
      });
    } else {
      isNew = true;
      const lead = await prisma.$transaction(async (tx) => {
        const created = await tx.lead.create({
          data: {
            tenantId: tenant.id,
            fullName: d.fullName,
            phone,
            source: 'LANDING',
            destination: d.destination || null,
            travelFrom: travelFrom ? dayToDate(travelFrom) : null,
            travelTo: travelTo ? dayToDate(travelTo) : null,
            adults: d.adults ?? null,
            children: d.children ?? null,
          },
          select: { id: true },
        });
        await logLeadActivity(tx, { tenantId: tenant.id, leadId: created.id, type: 'CREATED', body: `Pidió cotización desde la página web${summary ? `: ${summary}` : ''}` });
        return created;
      });
      leadId = lead.id;
    }

    // Aviso: a quien ya lo atiende, o a quienes asignan prospectos
    const userIds = existing?.assignedTo && !isNew ? [existing.assignedTo] : await usersWithPermission(tenant.id, 'prospectos', 'assign');
    await notifyUsers({
      tenantId: tenant.id,
      userIds,
      actorName: d.fullName,
      type: 'LEAD',
      title: isNew ? 'Nuevo prospecto desde tu página' : 'Un prospecto volvió a escribir',
      body: `${d.fullName}${d.destination ? ` · ${d.destination}` : ''} · ${leadFolio(leadId)}`,
      url: `/leads?id=${leadId}`,
    });

    return NextResponse.json({ folio: leadFolio(leadId) }, { status: isNew ? 201 : 200 });
  } catch (error) {
    console.error('Error creating public lead:', error);
    return NextResponse.json({ error: 'No se pudo enviar' }, { status: 500 });
  }
}
