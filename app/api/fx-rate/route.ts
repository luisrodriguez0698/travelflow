import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/get-tenant';
import { banxicoRates } from '@/lib/banxico';

export const dynamic = 'force-dynamic';

/** Tipo de cambio del dia (Banxico) para los pagos en otra moneda. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json({ rates: await banxicoRates() }, { headers: { 'Cache-Control': 'private, max-age=600' } });
}
