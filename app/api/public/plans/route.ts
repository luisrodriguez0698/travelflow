import { NextRequest, NextResponse } from 'next/server';
import { getPublicPlans } from '@/lib/public-plans';

export const dynamic = 'force-dynamic';

// Planes para el registro de una agencia nueva (?plan=<id> permite uno privado)
export async function GET(request: NextRequest) {
  const planId = new URL(request.url).searchParams.get('plan');
  const plans = await getPublicPlans(planId && /^[a-z0-9]{10,40}$/i.test(planId) ? planId : null);
  return NextResponse.json({ plans });
}
