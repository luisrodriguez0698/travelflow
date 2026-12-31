import { Plane } from 'lucide-react';

const PHRASES = ['Preparando tu agencia…', 'Acomodando tus ventas…', 'Revisando los vuelos…'];

/**
 * Pantalla de carga al abrir el sistema (web o app instalada): el avion da vueltas
 * alrededor del logo mientras el servidor prepara la sesion. Solo CSS (aparece
 * antes de que cargue el JavaScript) y con un pequeño retraso: si todo carga
 * rapido, ni se ve.
 */
export function AppSplash() {
  return (
    <div role="status" aria-label="Cargando NIIX" className="fixed inset-0 z-[100] flex items-center justify-center bg-background">
      <div className="tf-splash flex flex-col items-center gap-7">
        <div className="relative flex h-32 w-32 items-center justify-center">
          {/* Halo que respira */}
          <span className="tf-splash-glow absolute inset-4 rounded-full bg-amber-400/30 blur-2xl dark:bg-amber-500/25" />
          {/* Orbita: el avion le da la vuelta al logo */}
          <span className="absolute inset-0 rounded-full border-2 border-dashed border-amber-400/40 dark:border-amber-400/30" />
          <span className="tf-splash-orbit absolute inset-0">
            <span className="absolute -top-3 left-1/2 flex h-6 w-6 -translate-x-1/2 items-center justify-center rounded-full bg-background">
              <Plane className="h-4 w-4 rotate-45 fill-sky-500 text-sky-500" />
            </span>
          </span>
          {/* Logo */}
          <span className="tf-splash-logo relative flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-200 via-yellow-400 to-amber-600 shadow-lg shadow-amber-500/40 ring-1 ring-amber-300/70">
            <Plane className="h-8 w-8 text-amber-950" />
          </span>
        </div>
        <div className="flex flex-col items-center gap-2">
          <span className="text-2xl font-bold tracking-tight text-foreground">NIIX</span>
          <span className="relative block h-5 w-56 overflow-hidden text-center text-sm text-muted-foreground">
            {PHRASES.map((p, i) => (
              <span key={p} className="tf-splash-phrase absolute inset-0" style={{ animationDelay: `${i * 2}s` }}>
                {p}
              </span>
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}
