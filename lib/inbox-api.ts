import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { accessErrorResponse, requireAccess, type Access } from './access';
import { InboxError, inboxEnabled } from './inbox';
import { MetaError } from './meta';

export const INBOX_LOCKED = 'La bandeja de WhatsApp, Facebook e Instagram no viene en tu plan. Mejora tu plan para activarla.';

/** Sesion con acceso a Prospectos y la bandeja incluida en el plan. */
export async function inboxAccess(action: 'view' | 'edit' = 'view'): Promise<Access> {
  const access = await requireAccess('prospectos', action);
  if (!(await inboxEnabled(access.tenantId))) throw new InboxError(INBOX_LOCKED, 403);
  return access;
}

export function inboxErrorResponse(error: unknown, fallback: string): NextResponse {
  const denied = accessErrorResponse(error);
  if (denied) return denied;
  if (error instanceof InboxError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof MetaError) return NextResponse.json({ error: error.message }, { status: 400 });
  if (error instanceof ZodError) return NextResponse.json({ error: error.issues[0]?.message ?? 'Datos inválidos' }, { status: 400 });
  console.error(fallback, error);
  return NextResponse.json({ error: fallback }, { status: 500 });
}
