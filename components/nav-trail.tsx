'use client';

import { Fragment, useEffect, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NAV_DESTINATIONS, destinationFor } from '@/lib/navigation';
import { cn } from '@/lib/utils';

// "Migas de pan" con el camino REAL que siguio la persona:
//   Deudas › Bedsonline › Venta 1CLW5MJZ
// - Entrar a una pagina del menu empieza un camino nuevo.
// - Entrar a un detalle lo agrega; regresar (flecha, miga o boton del navegador) lo recorta.
// - Cada pagina de detalle pone su nombre con useCrumbLabel('Venta 1CLW5MJZ').
// Se guarda en la pestaña (sessionStorage): sobrevive a recargar la pagina.

interface Crumb {
  url: string; // pathname + search
  path: string;
}

const STORAGE_KEY = 'tf-nav-trail';
const LABELS_KEY = 'tf-nav-labels';
const MAX = 8;
const MAX_LABELS = 60;

// Paginas del menu (y sus pestañas): entrar a una empieza un camino nuevo
const ROOT_PATHS = new Set(NAV_DESTINATIONS.map((d) => d.href));

let trail: Crumb[] = [];
let labels: Record<string, string> = {};
let loaded = false;
/** La pagina actual se abrio con un clic desde la anterior (no recargando): "atras" = historial. */
let cameFromPrevious = false;
let popPending = false;
const listeners = new Set<() => void>();
let snapshot: { trail: Crumb[]; labels: Record<string, string> } = { trail, labels };

function emit() {
  snapshot = { trail, labels };
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(trail));
    window.sessionStorage.setItem(LABELS_KEY, JSON.stringify(labels));
  } catch {
    /* sin sessionStorage */
  }
  listeners.forEach((l) => l());
}

function load() {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try {
    const t = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? '[]');
    const l = JSON.parse(window.sessionStorage.getItem(LABELS_KEY) ?? '{}');
    if (Array.isArray(t)) trail = t.filter((c) => c && typeof c.url === 'string' && typeof c.path === 'string').slice(-MAX);
    if (l && typeof l === 'object') labels = l;
  } catch {
    /* datos viejos o dañados: se empieza de cero */
  }
  window.addEventListener('popstate', () => {
    popPending = true;
  });
}

function visit(url: string, path: string, search: string) {
  load();
  const last = trail[trail.length - 1];
  const wasPop = popPending;
  popPending = false;
  if (last?.url === url) return;
  const idx = trail.map((c) => c.url).lastIndexOf(url);

  if (idx >= 0) {
    // Regreso a una pagina del camino (atras, miga o un link a ella)
    trail = trail.slice(0, idx + 1);
    cameFromPrevious = false;
  } else if (wasPop || (ROOT_PATHS.has(path) && !search) || !last) {
    // Pagina del menu o historial desconocido: camino nuevo
    trail = [{ url, path }];
    cameFromPrevious = false;
  } else {
    trail = [...trail, { url, path }].slice(-MAX);
    cameFromPrevious = true;
  }
  emit();
}

function setLabel(url: string, label: string) {
  load();
  if (labels[url] === label) return;
  const keys = Object.keys(labels);
  if (keys.length >= MAX_LABELS) {
    const keep = new Set(trail.map((c) => c.url));
    for (const k of keys) if (!keep.has(k)) delete labels[k];
  }
  labels = { ...labels, [url]: label };
  emit();
}

function subscribe(l: () => void) {
  load();
  listeners.add(l);
  return () => listeners.delete(l);
}

const EMPTY = { trail: [] as Crumb[], labels: {} as Record<string, string> };
function useTrail() {
  return useSyncExternalStore(subscribe, () => snapshot, () => EMPTY);
}

const menuItemFor = (path: string) => destinationFor(path);

function labelFor(c: Crumb, all: Record<string, string>): string {
  if (all[c.url]) return all[c.url];
  const item = menuItemFor(c.path);
  if (item && item.href === c.path) return item.title;
  if (/\/new$/.test(c.path)) return 'Nuevo';
  if (/\/edit$/.test(c.path)) return 'Editar';
  return item ? `${item.title} · detalle` : 'Detalle';
}

/**
 * Camino a mostrar: varias entradas seguidas de la misma pagina (solo cambian
 * filtros) cuentan como una, salvo que la ultima tenga nombre propio
 * (p. ej. Deudas › Bedsonline).
 */
function visibleTrail(all: { trail: Crumb[]; labels: Record<string, string> }) {
  const out: Crumb[] = [];
  for (const c of all.trail) {
    const prev = out[out.length - 1];
    if (prev && prev.path === c.path && !all.labels[c.url]) out[out.length - 1] = c;
    else out.push(c);
  }
  return out;
}

/** Registra cada navegacion. Va una sola vez en el layout (dentro de Suspense). */
export function NavTrailTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  useEffect(() => {
    visit(search ? `${pathname}?${search}` : pathname, pathname, search);
  }, [pathname, search]);
  return null;
}

/** Nombre de la pagina actual en el camino (p. ej. "Venta 1CLW5MJZ"). */
export function useCrumbLabel(label: string | null | undefined) {
  const pathname = usePathname();
  useEffect(() => {
    if (!label) return;
    setLabel(window.location.pathname + window.location.search, label);
  }, [label, pathname]);
}

/** Migas de pan: solo aparecen cuando hay un camino (2 o mas pasos). */
export function Breadcrumbs({ className }: { className?: string }) {
  const all = useTrail();
  const crumbs = visibleTrail(all);
  if (crumbs.length < 2) return null;
  const Icon = menuItemFor(crumbs[0].path)?.icon;

  return (
    <nav aria-label="Ruta" data-tour="breadcrumbs" className={cn('mb-3 flex min-w-0 items-center gap-1 text-sm text-muted-foreground', className)}>
      {crumbs.map((c, i) => {
        const last = i === crumbs.length - 1;
        // En celular solo caben los ultimos dos pasos: los anteriores se resumen en "…"
        const firstMobile = crumbs.length - 2;
        const hideOnMobile = i < firstMobile;
        return (
          <Fragment key={c.url}>
            {i > 0 && <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 opacity-60', i <= firstMobile && 'hidden sm:block')} />}
            {i === firstMobile && i > 0 && (
              <span className="flex items-center gap-1 sm:hidden">
                … <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
              </span>
            )}
            {last ? (
              <span aria-current="page" className="truncate font-medium text-foreground">
                {labelFor(c, all.labels)}
              </span>
            ) : (
              <Link
                href={c.url}
                className={cn(
                  'inline-flex max-w-[12rem] shrink-0 items-center gap-1.5 truncate rounded-md px-1 py-0.5 hover:bg-muted hover:text-foreground',
                  hideOnMobile && 'hidden sm:inline-flex'
                )}
              >
                {i === 0 && Icon && <Icon className="h-3.5 w-3.5 shrink-0" />}
                <span className="truncate">{labelFor(c, all.labels)}</span>
              </Link>
            )}
          </Fragment>
        );
      })}
    </nav>
  );
}

/**
 * Flecha de regreso: vuelve a donde estaba la persona (Deudas, el calendario,
 * el cliente...) y no siempre a la lista. Sin camino, va a `fallback`.
 */
export function BackButton({ fallback, fallbackLabel, className }: { fallback: string; fallbackLabel?: string; className?: string }) {
  const router = useRouter();
  const all = useTrail();
  const crumbs = visibleTrail(all);
  const prev = crumbs.length >= 2 ? crumbs[crumbs.length - 2] : null;
  const label = prev ? labelFor(prev, all.labels) : fallbackLabel;

  const goBack = () => {
    if (!prev) return router.push(fallback);
    // Con historial real se usa "atras" (conserva el scroll); si no, se navega
    const rawPrev = all.trail[all.trail.length - 2];
    if (cameFromPrevious && rawPrev?.url === prev.url && window.history.length > 1) router.back();
    else router.push(prev.url);
  };

  return (
    <Button variant="ghost" size="icon" onClick={goBack} className={className} title={label ? `Volver a ${label}` : 'Volver'} aria-label={label ? `Volver a ${label}` : 'Volver'}>
      <ArrowLeft className="h-5 w-5" />
    </Button>
  );
}
