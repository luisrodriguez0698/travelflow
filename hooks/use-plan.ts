'use client';

import { useCallback } from 'react';
import { useSession } from 'next-auth/react';
import type { SessionPlan } from '@/lib/plans';

/**
 * Plan de la agencia en pantalla (insignia, funciones y secciones bloqueadas).
 * Sin plan (agencia anterior a los planes) todo esta incluido. El servidor valida de nuevo.
 */
export function usePlan() {
  const { data: session, status } = useSession();
  const plan = ((session?.user as { plan?: SessionPlan | null } | undefined)?.plan ?? null) as SessionPlan | null;
  const loading = status === 'loading';

  /** ¿Incluye esta funcion (p. ej. 'web')? Mientras carga se asume que si, para no parpadear. */
  const hasFeature = useCallback((f: string) => loading || !plan || plan.features.includes(f), [plan, loading]);
  /** Plan que incluye un modulo o funcion bloqueada (undefined = no esta bloqueada). */
  const lockedBy = useCallback((key: string): string | null | undefined => (plan && key in plan.locked ? plan.locked[key] : undefined), [plan]);

  return { plan, hasFeature, lockedBy, loading };
}
