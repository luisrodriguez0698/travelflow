import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { accessErrorResponse, requireAccess, type Access } from './access';
import { InboxError, inboxEnabled } from './inbox';
import { MetaError } from './meta';
import { CampaignError } from './campaigns';
import { INBOX_LOCKED } from './inbox-api';

/** Sesion con permiso de Campañas y la Bandeja de WhatsApp en el plan (las campañas salen por ahi). */
export async function campaignAccess(action: 'view' | 'create' | 'edit' = 'view'): Promise<Access> {
  const access = await requireAccess('campanas', action);
  if (!(await inboxEnabled(access.tenantId))) throw new CampaignError(INBOX_LOCKED, 403);
  return access;
}

export function campaignErrorResponse(error: unknown, fallback: string): NextResponse {
  const denied = accessErrorResponse(error);
  if (denied) return denied;
  if (error instanceof CampaignError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof InboxError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof MetaError) return NextResponse.json({ error: error.message }, { status: 400 });
  if (error instanceof ZodError) return NextResponse.json({ error: error.issues[0]?.message ?? 'Datos inválidos' }, { status: 400 });
  console.error(fallback, error);
  return NextResponse.json({ error: fallback }, { status: 500 });
}
