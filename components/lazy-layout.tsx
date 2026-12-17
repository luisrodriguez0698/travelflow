'use client';

// Piezas del panel que no hacen falta para pintar la pagina: se descargan
// despues de la primera carga (asi abre mas rapido, sobre todo en celular).
import dynamic from 'next/dynamic';

/** Buscador rapido (Ctrl/Cmd + K) */
export const LazyCommandPalette = dynamic(() => import('./command-palette').then((m) => m.CommandPalette), { ssr: false });

/** Co-navegacion con soporte */
export const LazyCobrowse = dynamic(() => import('./cobrowse').then((m) => m.Cobrowse), { ssr: false });
