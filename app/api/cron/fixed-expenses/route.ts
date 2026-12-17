import { NextRequest, NextResponse } from 'next/server';
import { cronAuthorized } from '@/lib/cron-auth';
import { runFixedExpenseReminders } from '@/lib/fixed-expense-reminders';

export const dynamic = 'force-dynamic';

/** Igual que el programador interno, para dispararlo desde un cron externo (opcional). */
export async function GET(request: NextRequest) {
  if (!cronAuthorized(request.headers)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return NextResponse.json(await runFixedExpenseReminders());
}
