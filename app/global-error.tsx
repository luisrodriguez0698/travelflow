'use client';

import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';

// Ultima red: un error que rompio toda la pagina. Se reporta a Sentry y se
// ofrece recargar (sin estilos de la app: el layout pudo ser lo que fallo).
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="es">
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif', background: '#f8fafc', color: '#0f172a' }}>
        <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
          <div style={{ maxWidth: 420, textAlign: 'center' }}>
            <h1 style={{ fontSize: 22, margin: '0 0 8px' }}>Algo salió mal</h1>
            <p style={{ margin: '0 0 20px', color: '#475569', lineHeight: 1.5 }}>
              Ya nos llegó el aviso del error. Recarga la página; si vuelve a pasar, escríbenos desde el chat de soporte.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{ background: '#2563eb', color: '#fff', border: 0, borderRadius: 8, padding: '10px 18px', fontSize: 15, cursor: 'pointer' }}
            >
              Recargar
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
