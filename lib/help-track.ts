// Registro del uso de la ayuda (solo navegador). Nunca interrumpe a la persona:
// si falla, no pasa nada. Lo resume Equipo › Ayuda.

export type HelpKind = 'hint_open' | 'intro_shown' | 'intro_dismissed' | 'intro_tour' | 'tour_done' | 'tour_skip' | 'feedback';

export function trackHelp(kind: HelpKind, key: string, extra?: { helpful?: boolean; comment?: string }): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  // Un mismo ⓘ cuenta una vez por pantalla y sesion (pasar el mouse varias veces no infla el numero)
  if (kind === 'hint_open') {
    const k = `tf-help-seen:${window.location.pathname}:${key}`;
    try {
      if (window.sessionStorage.getItem(k)) return Promise.resolve(false);
      window.sessionStorage.setItem(k, '1');
    } catch {
      /* modo privado */
    }
  }
  return fetch('/api/help-events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    body: JSON.stringify({ kind, key: key.slice(0, 120), path: window.location.pathname.slice(0, 200), ...extra }),
  })
    .then((r) => r.ok)
    .catch(() => false);
}

/** Abre la ventanita "¿Qué no quedó claro?" (HelpFeedbackHost). */
export interface HelpFeedbackRequest {
  /** Sobre que ayuda es (p. ej. "Guía: Ventas", "ⓘ Etapa", "Duda general"). */
  key: string;
  /** Ya votó 👎 */
  helpful?: boolean;
}
export const HELP_FEEDBACK_EVENT = 'tf:help-feedback';
export const openHelpFeedback = (req: HelpFeedbackRequest) => window.dispatchEvent(new CustomEvent<HelpFeedbackRequest>(HELP_FEEDBACK_EVENT, { detail: req }));
