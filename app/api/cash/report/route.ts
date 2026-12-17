import { NextRequest, NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { CashError, cashReport } from '@/lib/cash-boxes';
import { CASH_MODULES } from '@/lib/cash-shared';

export const dynamic = 'force-dynamic';

/** Corte de caja: ?boxId=...&from=YYYY-MM-DD&to=YYYY-MM-DD */
export async function GET(request: NextRequest) {
  try {
    const access = await requireAccess(CASH_MODULES);
    const { searchParams } = new URL(request.url);
    const report = await cashReport(access, searchParams.get('boxId') || '', searchParams.get('from') || '', searchParams.get('to') || '');
    return NextResponse.json(report);
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    if (error instanceof CashError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Cash report failed', error);
    return NextResponse.json({ error: 'No se pudo generar el corte' }, { status: 500 });
  }
}
