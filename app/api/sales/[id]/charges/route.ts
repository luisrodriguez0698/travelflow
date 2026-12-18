import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { getSessionUser } from '@/lib/get-tenant';
import { publishToTenant } from '@/lib/realtime';
import { CHARGE_KINDS, type ChargeKind } from '@/lib/sale-changes';
import { SaleChargeError, createCharge, listCharges } from '@/lib/sale-charges';
import { withIdempotency } from '@/lib/idempotency';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

function errorResponse(error: unknown, fallback: string) {
  if (error instanceof SaleChargeError) return NextResponse.json({ error: error.message }, { status: error.status });
  const accessError = accessErrorResponse(error);
  if (accessError) return accessError;
  console.error(fallback, error);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

/** Cargos extra de la venta (aparte del total y del plan de pagos). */
export async function GET(_req: NextRequest, { params }: Ctx) {
  try {
    const access = await requireAccess('ventas');
    const { id } = await params;
    return NextResponse.json({ charges: await listCharges(id, access) });
  } catch (error) {
    return errorResponse(error, 'No se pudieron cargar los cargos');
  }
}

const schema = z.object({
  kind: z.enum(Object.keys(CHARGE_KINDS) as [ChargeKind, ...ChargeKind[]]),
  description: z.string().trim().max(300).default(''),
  amount: z.number().positive('Escribe cuánto se le cobra').max(100_000_000),
  supplierCost: z.number().min(0).max(100_000_000).default(0),
  supplierId: z.string().max(60).nullable().optional(),
});

// Con llave de idempotencia: doble clic, reintento o dos pestañas no crean el cargo dos veces
export async function POST(request: NextRequest, ctx: Ctx) {
  try {
    return await withIdempotency(request, 'sale-charge', async () => (await requireAccess('ventas', 'edit')).tenantId, () => addCharge(request, ctx));
  } catch (error) {
    return errorResponse(error, 'No se pudo agregar el cargo');
  }
}

async function addCharge(request: NextRequest, { params }: Ctx) {
  try {
    const access = await requireAccess('ventas', 'edit');
    const { id } = await params;
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Datos inválidos' }, { status: 400 });
    const user = await getSessionUser();
    const charge = await createCharge({ access, bookingId: id, ...parsed.data, user: user ? { id: user.id, name: user.name } : null });
    publishToTenant(access.tenantId, 'data-changed', { entity: 'sales', id });
    return NextResponse.json({ id: charge.id }, { status: 201 });
  } catch (error) {
    return errorResponse(error, 'No se pudo agregar el cargo');
  }
}
