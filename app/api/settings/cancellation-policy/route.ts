import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { DEFAULT_CANCELLATION_POLICY, MAX_POLICY_TIERS, normalizePolicy, policyError } from '@/lib/sale-changes';

export const dynamic = 'force-dynamic';

/** Politica de cancelacion de la agencia: sugiere la penalizacion al cancelar una venta. */
export async function GET() {
  try {
    const access = await requireAccess('configuracion');
    const tenant = await prisma.tenant.findUnique({ where: { id: access.tenantId }, select: { cancellationPolicy: true } });
    const configured = Array.isArray(tenant?.cancellationPolicy);
    return NextResponse.json({ configured, tiers: configured ? normalizePolicy(tenant?.cancellationPolicy) : DEFAULT_CANCELLATION_POLICY });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error loading cancellation policy:', error);
    return NextResponse.json({ error: 'No se pudo cargar la política' }, { status: 500 });
  }
}

const schema = z.object({
  // null = quitar la politica (ya no se sugiere penalizacion)
  tiers: z
    .array(z.object({ days: z.number().int().min(0).max(730), percent: z.number().min(0).max(100) }))
    .max(MAX_POLICY_TIERS)
    .nullable(),
});

export async function PUT(request: NextRequest) {
  try {
    const access = await requireAccess('configuracion', 'edit');
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
    const { tiers } = parsed.data;
    if (tiers) {
      const err = policyError(tiers);
      if (err) return NextResponse.json({ error: err }, { status: 400 });
    }
    const value = tiers ? normalizePolicy(tiers.map((t) => ({ days: t.days, percent: Math.round(t.percent * 100) / 100 }))) : null;
    await prisma.tenant.update({
      where: { id: access.tenantId },
      data: { cancellationPolicy: value ? (value as unknown as Prisma.InputJsonValue) : Prisma.DbNull },
    });
    return NextResponse.json({ configured: Boolean(value), tiers: value ?? DEFAULT_CANCELLATION_POLICY });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error saving cancellation policy:', error);
    return NextResponse.json({ error: 'No se pudo guardar la política' }, { status: 500 });
  }
}
