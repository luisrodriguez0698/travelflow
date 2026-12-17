'use client';

import { useEffect } from 'react';
import { useSession } from 'next-auth/react';
import * as Sentry from '@sentry/nextjs';

/**
 * Los errores del navegador llevan la agencia y el usuario (solo ids, sin
 * nombre ni correo): en Sentry se filtra por agencia y se ve a cuantos afecta.
 */
export function SentryIdentify() {
  const { data } = useSession();
  const user = data?.user as { id?: string; tenantId?: string } | undefined;
  useEffect(() => {
    Sentry.setUser(user?.id ? { id: user.id } : null);
    Sentry.setTag('agencia', user?.tenantId ?? undefined);
  }, [user?.id, user?.tenantId]);
  return null;
}
