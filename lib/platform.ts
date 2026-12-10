import { notFound } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { authOptions } from './auth-options';
import { prisma } from './prisma';
import { isPlatformAdminEmail } from './platform-core';

export * from './platform-core';

// Dueño de la plataforma (/admin). Los correos viven en la variable de entorno
// PLATFORM_ADMINS, nunca en el codigo ni en la base de datos: nadie puede darse
// este acceso desde el sistema. Se revisa en el servidor en cada pagina y API.

export class PlatformForbiddenError extends Error {
  constructor() {
    super('PlatformForbidden');
  }
}

/** Sesion del dueño de la plataforma o null. */
export async function getPlatformAdmin(): Promise<{ email: string; name: string } | null> {
  const session = await getServerSession(authOptions);
  const user = session?.user as { email?: string | null; name?: string | null; disabled?: boolean } | undefined;
  if (!user?.email || user.disabled) return null;
  if (!isPlatformAdminEmail(user.email)) return null;
  return { email: user.email.toLowerCase(), name: user.name || user.email };
}

export async function requirePlatformAdmin(): Promise<{ email: string; name: string }> {
  const admin = await getPlatformAdmin();
  if (!admin) throw new PlatformForbiddenError();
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
export async function platformAdminOr404(): Promise<{ email: string; name: string }> {
  const admin = await getPlatformAdmin();
  if (!admin) notFound();
  return admin;
}
