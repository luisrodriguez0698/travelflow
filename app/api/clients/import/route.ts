import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { getSessionUser } from '@/lib/get-tenant';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { IMPORT_BATCH, dateCell, emailKey, phoneCell, phoneKey } from '@/lib/client-import';

export const dynamic = 'force-dynamic';

// Importa un lote de clientes ya acomodados en el navegador. Valida todo de nuevo aqui,
// se salta los que ya existen (mismo telefono o correo) y dice por que se salto cada uno.

const text = (max: number) => z.string().trim().max(max).optional().default('');
const rowSchema = z.object({
  fullName: text(150),
  phone: text(40),
  email: text(150),
  birthDate: text(20),
  ine: text(40),
  passport: text(40),
  passportExpiresAt: text(20),
  curp: text(30),
  line: z.number().int().min(1).max(100000),
});
const bodySchema = z.object({ rows: z.array(rowSchema).min(1).max(IMPORT_BATCH) });

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: NextRequest) {
  try {
    const access = await requireAccess('clientes', 'create');
    const tenantId = access.tenantId;
    if (!rateLimit(`client-import:${tenantId}`, 40, 60 * 60 * 1000).allowed) {
      return NextResponse.json({ error: 'Demasiadas importaciones seguidas. Intenta en un rato.' }, { status: 429 });
    }
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'El archivo no tiene el formato esperado.' }, { status: 400 });

    // Lo que ya existe en la agencia (para no duplicar)
    const existing = await prisma.client.findMany({ where: { tenantId }, select: { phone: true, email: true } });
    const phones = new Set(existing.map((c) => phoneKey(c.phone)).filter(Boolean));
    const emails = new Set(existing.map((c) => emailKey(c.email)).filter(Boolean));

    const user = await getSessionUser();
    const skipped: { line: number; reason: string }[] = [];
    const data: {
      tenantId: string;
      fullName: string;
      phone: string | null;
      email: string | null;
      birthDate: Date | null;
      ine: string | null;
      passport: string | null;
      passportExpiresAt: Date | null;
      curp: string | null;
      createdBy: string | null;
    }[] = [];

    for (const r of parsed.data.rows) {
      if (!r.fullName) {
        skipped.push({ line: r.line, reason: 'Sin nombre' });
        continue;
      }
      const phone = phoneCell(r.phone);
      if (phone === null) {
        skipped.push({ line: r.line, reason: `Teléfono incompleto (${r.phone})` });
        continue;
      }
      const email = r.email && EMAIL_RE.test(r.email) ? r.email.toLowerCase() : '';
      if (r.email && !email) {
        skipped.push({ line: r.line, reason: `Correo no válido (${r.email})` });
        continue;
      }
      const pk = phoneKey(phone);
      const ek = emailKey(email);
      if ((pk && phones.has(pk)) || (ek && emails.has(ek))) {
        skipped.push({ line: r.line, reason: `Ya existe (${r.fullName})` });
        continue;
      }
      if (pk) phones.add(pk);
      if (ek) emails.add(ek);
      const birth = dateCell(r.birthDate);
      const expiry = dateCell(r.passportExpiresAt);
      data.push({
        tenantId,
        fullName: r.fullName,
        phone: phone || null,
        email: email || null,
        birthDate: birth ? new Date(birth) : null,
        ine: r.ine || null,
        passport: r.passport || null,
        passportExpiresAt: expiry ? new Date(expiry) : null,
        curp: r.curp ? r.curp.toUpperCase() : null,
        createdBy: user?.id ?? null,
      });
    }

    const created = data.length ? (await prisma.client.createMany({ data })).count : 0;
    return NextResponse.json({ created, skipped });
  } catch (error) {
    const denied = accessErrorResponse(error);
    if (denied) return denied;
    console.error('Client import error:', error);
    return NextResponse.json({ error: 'No se pudieron importar los clientes.' }, { status: 500 });
  }
}
