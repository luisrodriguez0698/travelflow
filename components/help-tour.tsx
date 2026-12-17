'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { driver, type DriveStep } from 'driver.js';
import 'driver.js/dist/driver.css';
import { PlayCircle, Compass, BookOpen, Sparkles, Search, Map as MapIcon, Lightbulb, MessageCircleQuestion, LifeBuoy } from 'lucide-react';
import { openWhatsNew } from './app-updates';
import { AnimatePresence, motion } from 'framer-motion';
import { PlaneMascot } from './plane-mascot';
import { Button } from './ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { ALL_TOURS, GENERAL_TOUR, NAV_TOUR, SECTION_TOURS, tourForPath, tourRunsOn, type TourDef } from '@/lib/tours';
import { groupLabelFor, menuGroups } from '@/lib/navigation';
import { openCommandPalette } from './command-palette';
import { showPageHelp } from './page-intro';
import { openHelpFeedback, trackHelp } from '@/lib/help-track';
import { openChat } from './chat/chat-open';
import { toast } from '@/lib/toast';
import { pageHelpFor } from '@/lib/page-help';
import { Fragment } from 'react';

const seenKey = (userId: string) => `tf-tour-general-seen:${userId}`;
/** Guias de pantalla que corren solas la primera vez (Nueva venta, Nueva cotizacion). */
const autoSeenKey = (userId: string, tourId: string) => `tf-tour-auto-seen:${userId}:${tourId}`;

function storageGet(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function storageSet(key: string, value: string) {
  try { window.localStorage.setItem(key, value); } catch { /* modo privado */ }
}

/** Primer elemento visible con ese data-tour (sidebar movil y escritorio comparten marcas). */
function findVisible(name: string): Element | null {
  const nodes = document.querySelectorAll(`[data-tour="${CSS.escape(name)}"]`);
  for (const node of Array.from(nodes)) {
    const rect = node.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.left < window.innerWidth) return node;
  }
  return null;
}

function buildSteps(tour: TourDef): DriveStep[] {
  return tour.steps.flatMap((step) => {
    const popover = { title: step.title, description: step.description };
    if (!step.element) return [{ popover }];
    const element = findVisible(step.element);
    return element ? [{ element, popover }] : [];
  });
}

function runTour(tour: TourDef, onFinish?: () => void) {
  const steps = buildSteps(tour);
  if (steps.length === 0) return;
  // Hasta que paso llego: si cerro en el ultimo, la termino
  let reached = 0;
  const d = driver({
    steps,
    showProgress: steps.length > 1,
    progressText: '{{current}} de {{total}}',
    nextBtnText: 'Siguiente',
    prevBtnText: 'Anterior',
    doneBtnText: 'Listo',
    allowClose: true,
    smoothScroll: true,
    stagePadding: 6,
    stageRadius: 10,
    popoverClass: 'travelflow-tour',
    onHighlighted: () => {
      reached = Math.max(reached, d.getActiveIndex() ?? 0);
    },
    onDestroyed: () => {
      onFinish?.();
      const done = reached >= steps.length - 1;
      trackHelp(done ? 'tour_done' : 'tour_skip', tour.id);
      if (done && steps.length > 1) {
        toast('¿Te sirvió la guía?', {
          description: tour.title,
          duration: 8000,
          action: { label: '👍 Sí', onClick: () => trackHelp('feedback', `Guía: ${tour.title}`, { helpful: true }) },
          cancel: { label: '👎 No', onClick: () => openHelpFeedback({ key: `Guía: ${tour.title}`, helpful: false }) },
        });
      }
    },
  });
  d.drive();
}

/**
 * Espera a que la pagina pinte sus elementos (las listas cargan datos por
 * fetch) antes de arrancar; si tarda demasiado arranca con lo que haya.
 */
function runWhenReady(tour: TourDef, onFinish?: () => void) {
  const targets = tour.steps.map((s) => s.element).filter(Boolean) as string[];
  const started = Date.now();
  const tick = () => {
    const found = targets.filter((t) => findVisible(t)).length;
    if (found === targets.length || Date.now() - started > 4000) runTour(tour, onFinish);
    else setTimeout(tick, 250);
  };
  setTimeout(tick, 300);
}

export function HelpMenu() {
  const pathname = usePathname();
  const router = useRouter();
  const { data: session } = useSession();
  const user = session?.user as any;
  const permissions: string[] | undefined = user?.permissions;
  const autoStarted = useRef(false);
  const [hover, setHover] = useState(false);
  const [bubble, setBubble] = useState(false);

  // Pilo saluda una vez por sesion (no en el primer ingreso: ahi corre el recorrido)
  useEffect(() => {
    if (!user?.id || !storageGet(seenKey(user.id))) return;
    try {
      if (window.sessionStorage.getItem('tf-pilo-hello')) return;
      window.sessionStorage.setItem('tf-pilo-hello', '1');
    } catch {
      return;
    }
    const show = setTimeout(() => setBubble(true), 1200);
    const hide = setTimeout(() => setBubble(false), 7500);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [user?.id]);

  const canSee = useCallback(
    (tour: TourDef) => !tour.module || !permissions || permissions.includes(tour.module),
    [permissions]
  );

  const markGeneralSeen = useCallback(() => {
    if (user?.id) storageSet(seenKey(user.id), '1');
  }, [user?.id]);

  // Tours que llegan por URL (?tour=<id>) desde el menu de ayuda
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('tour');
    if (!id) return;
    const tour = ALL_TOURS.find((t) => t.id === id && tourRunsOn(t, pathname));
    router.replace(pathname);
    if (tour) {
      if (tour.autoStart && user?.id) storageSet(autoSeenKey(user.id, tour.id), '1');
      runWhenReady(tour, tour.id === 'general' ? markGeneralSeen : undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, router, markGeneralSeen]);

  // Guia de la pantalla la primera vez (p. ej. la primera venta): una sola vez por persona
  useEffect(() => {
    if (!user?.id || !pathname) return;
    if (new URLSearchParams(window.location.search).get('tour')) return;
    const tour = tourForPath(pathname);
    if (!tour?.autoStart || !canSee(tour)) return;
    const key = autoSeenKey(user.id, tour.id);
    if (storageGet(key)) return;
    storageSet(key, '1');
    runWhenReady(tour);
  }, [user?.id, pathname, canSee]);

  // Recorrido general automatico la primera vez que el usuario entra
  useEffect(() => {
    if (!user?.id || autoStarted.current || pathname !== GENERAL_TOUR.path) return;
    if (new URLSearchParams(window.location.search).get('tour')) return;
    if (storageGet(seenKey(user.id))) return;
    autoStarted.current = true;
    runWhenReady(GENERAL_TOUR, markGeneralSeen);
  }, [user?.id, pathname, markGeneralSeen]);

  const startTour = useCallback(
    (tour: TourDef) => {
    const onFinish = tour.id === 'general' ? markGeneralSeen : undefined;
    // Pequena espera para que el menu termine de cerrarse antes de resaltar
    if (tourRunsOn(tour, pathname)) setTimeout(() => runTour(tour, onFinish), 150);
    else router.push(`${tour.path}?tour=${tour.id}`);
    },
    [pathname, router, markGeneralSeen]
  );

  // Desde Novedades u otras pantallas: window.dispatchEvent(new CustomEvent('tf:start-tour', { detail: 'nav' }))
  useEffect(() => {
    const onStart = (e: Event) => {
      const tour = ALL_TOURS.find((t) => t.id === (e as CustomEvent<string>).detail);
      if (tour && canSee(tour)) startTour(tour);
    };
    window.addEventListener('tf:start-tour', onStart);
    return () => window.removeEventListener('tf:start-tour', onStart);
  }, [startTour, canSee]);

  const current = tourForPath(pathname);
  // Guias agrupadas igual que el menu (Vender, Dinero, Agencia) para ubicarse
  const sections = SECTION_TOURS.filter((t) => t.listed !== false && canSee(t));
  const groupOrder = menuGroups.map((g) => g.label ?? 'Inicio');
  const grouped = [...groupOrder, 'Otros']
    .map((label) => ({
      label,
      tours: sections.filter((t) => {
        const g = groupLabelFor(t.path) ?? (t.path === '/dashboard' ? 'Inicio' : 'Otros');
        return g === label;
      }),
    }))
    .filter((g) => g.tours.length > 0);

  return (
    <DropdownMenu modal={false} onOpenChange={(o) => o && setBubble(false)}>
      <div className="relative">
        <DropdownMenuTrigger asChild>
          <Button
            data-tour="navbar-help"
            variant="ghost"
            size="icon"
            aria-label="Ayuda"
            className="group"
            onMouseEnter={() => setHover(true)}
            onMouseLeave={() => setHover(false)}
          >
            <PlaneMascot size={30} mood={hover || bubble ? 'wave' : 'idle'} />
          </Button>
        </DropdownMenuTrigger>
        {/* Globo de saludo de Pilo (una vez por sesion) */}
        <AnimatePresence>
          {bubble && (
            <motion.button
              type="button"
              onClick={() => setBubble(false)}
              initial={{ opacity: 0, scale: 0.6, y: -6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.6, y: -6 }}
              transition={{ type: 'spring', stiffness: 420, damping: 22 }}
              style={{ originX: 1, originY: 0 }}
              className="absolute right-0 top-full mt-2 z-50 w-56 rounded-2xl rounded-tr-sm bg-primary px-3.5 py-2.5 text-left text-xs leading-snug text-primary-foreground shadow-xl"
            >
              <span className="font-semibold block text-sm">¡Hola! Soy Pilo ✈️</span>
              Si algo se te olvida, toca aquí y te guío paso a paso.
            </motion.button>
          )}
        </AnimatePresence>
      </div>
      <DropdownMenuContent align="end" className="w-64 max-h-[70vh] overflow-y-auto">
        <DropdownMenuLabel className="flex items-center gap-2.5 py-2">
          <PlaneMascot size={36} mood="happy" />
          <span className="leading-tight">
            <span className="block">Hola, soy Pilo</span>
            <span className="block text-xs font-normal text-muted-foreground">¿En qué te ayudo?</span>
          </span>
        </DropdownMenuLabel>
        {pageHelpFor(pathname) && (
          <DropdownMenuItem className="cursor-pointer" onClick={() => setTimeout(showPageHelp, 100)}>
            <Lightbulb className="mr-2 h-4 w-4 text-amber-500" />
            <span>¿Qué ves aquí?</span>
          </DropdownMenuItem>
        )}
        {current && canSee(current) && (
          <DropdownMenuItem className="cursor-pointer" onClick={() => startTour(current)}>
            <PlayCircle className="mr-2 h-4 w-4 text-blue-500" />
            <span>Guía de esta sección</span>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem className="cursor-pointer" onClick={() => startTour(GENERAL_TOUR)}>
          <Compass className="mr-2 h-4 w-4 text-cyan-500" />
          <span>Recorrido general</span>
        </DropdownMenuItem>
        <DropdownMenuItem className="cursor-pointer" onClick={() => startTour(NAV_TOUR)}>
          <MapIcon className="mr-2 h-4 w-4 text-emerald-500" />
          <span>Cómo moverte (menú nuevo)</span>
        </DropdownMenuItem>
        <DropdownMenuItem className="cursor-pointer" onClick={() => setTimeout(openCommandPalette, 100)}>
          <Search className="mr-2 h-4 w-4 text-amber-500" />
          <span className="flex-1">¿Dónde está…?</span>
          <kbd className="ml-2 rounded border bg-muted px-1.5 text-[10px] text-muted-foreground">Ctrl K</kbd>
        </DropdownMenuItem>
        <DropdownMenuItem className="cursor-pointer" onClick={() => router.push('/ayuda')}>
          <LifeBuoy className="mr-2 h-4 w-4 text-sky-500" />
          <span>Centro de ayuda</span>
        </DropdownMenuItem>
        <DropdownMenuItem className="cursor-pointer" onClick={openWhatsNew}>
          <Sparkles className="mr-2 h-4 w-4 text-indigo-500" />
          <span>Novedades</span>
        </DropdownMenuItem>
        <DropdownMenuItem className="cursor-pointer" onClick={() => setTimeout(() => openChat({ kind: 'SUPPORT' }), 100)}>
          <MessageCircleQuestion className="mr-2 h-4 w-4 text-rose-500" />
          <span>Chat con soporte NIIX</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground flex items-center gap-1.5">
          <BookOpen className="h-3.5 w-3.5" /> Guías por apartado
        </DropdownMenuLabel>
        {grouped.map((g) => (
          <Fragment key={g.label}>
            <p className="px-2 pb-0.5 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">{g.label}</p>
            {g.tours.map((tour) => (
              <DropdownMenuItem key={tour.id} className="cursor-pointer pl-6" onClick={() => startTour(tour)}>
                {tour.title}
              </DropdownMenuItem>
            ))}
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
