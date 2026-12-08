// Traduce mensajes tecnicos ("Failed to fetch", "Unexpected token <", "Forbidden")
// a algo que cualquiera entienda y le diga que hacer. Los mensajes que ya vienen
// claros (los de nuestras APIs) pasan igual.

const RULES: [RegExp, string][] = [
  [/failed to fetch|networkerror|network request failed|load failed|err_internet_disconnected/i, 'Sin conexión. Revisa tu internet e inténtalo de nuevo.'],
  [
    /unexpected token|unexpected end of json|is not valid json|json\.parse|internal server error|bad gateway|service unavailable|gateway timeout/i,
    'El servidor no respondió bien. Espera un momento e inténtalo de nuevo; si sigue, avísanos.',
  ],
  [/^(unauthorized|no autorizado)$/i, 'Tu sesión terminó. Vuelve a iniciar sesión.'],
  [/^(forbidden|sin permisos)$/i, 'No tienes permiso para hacer esto. Pídeselo a quien administra tu agencia (Equipo › Roles).'],
  [/^(http |error |status )?\d{3}$/i, 'Algo salió mal. Inténtalo de nuevo; si sigue, avísanos.'],
];

export function friendlyError(message: string): string {
  const text = message.trim();
  for (const [re, friendly] of RULES) if (re.test(text)) return friendly;
  return message;
}
