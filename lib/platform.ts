import { notFound } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import type { Prisma } from '@prisma/client';
import { authOptions } from './auth-options';
import { prisma } from './prisma';
import { isPlatformAdminEmail } from './platform-core';
import { logSecurityEvent } from './security-events';

export * from './platform-core';

// Dueño de la plataforma (/admin). Los correos viven en la variable de entorno
// PLATFORM_ADMINS, nunca en el codigo ni en la base de datos: nadie puede darse
// este acceso desde el sistema. Se revisa en el servidor en cada pagina y API.

export class PlatformForbiddenError extends Error {
  constructor() {
    super('PlatformForbidden');
  }
}

export interface PlatformAdmin {
  email: string;
  name: string;
  /** Tiene la verificacion en dos pasos activada (obligatoria para usar el panel) */
  has2fa: boolean;
  /** Cuenta interna solo del panel (no pertenece a una agencia real) */
  platformOnly: boolean;
}

/** Sesion del dueño de la plataforma o null. */
export async function getPlatformAdmin(): Promise<PlatformAdmin | null> {
  const session = await getServerSession(authOptions);
  const user = session?.user as { email?: string | null; name?: string | null; disabled?: boolean; revoked?: boolean } | undefined;
  if (!user?.email || user.disabled || user.revoked) return null;
  if (!isPlatformAdminEmail(user.email)) return null;
  const db = await prisma.user.findFirst({
    where: { email: { equals: user.email, mode: 'insensitive' }, deletedAt: null },
    select: { totpEnabledAt: true, tenant: { select: { isPlatform: true } } },
  });
  return { email: user.email.toLowerCase(), name: user.name || user.email, has2fa: Boolean(db?.totpEnabledAt), platformOnly: Boolean(db?.tenant.isPlatform) };
}

/**
 * Alguien CON sesion de agencia intento abrir el panel de NIIX: no pasa por
 * accidente (la direccion no aparece en ningun menu), se registra.
 */
export async function logAdminDenied(): Promise<void> {
  try {
    const session = await getServerSession(authOptions);
    const user = session?.user as { id?: string; email?: string | null; tenantId?: string } | undefined;
    if (!user?.email || isPlatformAdminEmail(user.email)) return;
    void logSecurityEvent({
      type: 'ADMIN_ACCESS_DENIED',
      tenantId: user.tenantId,
      userId: user.id,
      email: user.email,
      headers: await headers(),
      onceKey: `admin-denied:${user.email.toLowerCase()}`,
    });
  } catch {
    // fuera de una peticion (o sin sesion): nada que registrar
  }
}

/** Para las APIs de /admin: dueño de la plataforma CON verificacion en dos pasos. */
export async function requirePlatformAdmin(): Promise<PlatformAdmin> {
  const admin = await getPlatformAdmin();
  if (!admin) await logAdminDenied();
  if (!admin || !admin.has2fa) throw new PlatformForbiddenError();
  return admin;
}

/** Respuesta de error de las APIs de /admin (sin acceso = 404: no se revela que existen). */
export function platformErrorResponse(error: unknown, fallback: string): NextResponse {
  if (error instanceof PlatformForbiddenError) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
  console.error(`${fallback}:`, error);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

export async function logPlatform(actorEmail: string, action: string, tenantId: string | null, details?: Prisma.InputJsonValue) {
  try {
    await prisma.platformAuditLog.create({ data: { actorEmail, action, tenantId, details } });
  } catch (error) {
    console.error('Platform audit log failed:', error);
  }
}

/** Para las paginas de /admin: sin acceso, la pagina "no existe". */
export async function platformAdminOr404(): Promise<PlatformAdmin> {
  const admin = await getPlatformAdmin();
  if (!admin) {
    await logAdminDenied();
    notFound();
  }
  return admin;
}
