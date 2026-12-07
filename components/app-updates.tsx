'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, FileText, HandCoins, MessageCircle, RefreshCw, Rocket, Search, Sparkles, UserPlus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { useCan } from '@/hooks/use-can';
import { LATEST_RELEASE, type ReleaseIcon } from '@/lib/changelog';

// 1. "Hay una nueva versión": compara la version de esta pestaña con la publicada.
// 2. "¿Qué hay de nuevo?": las novedades de la ultima version, una vez por usuario
//    (y siempre desde el menu de ayuda o la notificacion).

const MY_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? 'dev';
const CHECK_EVERY_MS = 5 * 60 * 1000;
const SNOOZE_MS = 30 * 60 * 1000;
const OPEN_WHATS_NEW = 'tf:open-whats-new';

export const openWhatsNew = () => window.dispatchEvent(new Event(OPEN_WHATS_NEW));

const store = {
  get: (k: string) => {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      window.localStorage.setItem(k, v);
    } catch {
      /* modo privado */
    }
  },
};

// ─── Aviso de version nueva ───
export function UpdateBanner() {
  const [available, setAvailable] = useState(false);
  const [snoozedUntil, setSnoozedUntil] = useState(0);
  const [reloading, setReloading] = useState(false);

  const check = useCallback(async () => {
    if (MY_VERSION === 'dev' || document.visibilityState !== 'visible') return;
    try {
      const res = await fetch('/api/version', { cache: 'no-store' });
      if (!res.ok) return;
      const { version } = (await res.json()) as { version?: string };
      if (version && version !== 'dev' && version !== MY_VERSION) setAvailable(true);
    } catch {
      /* sin conexion: se vuelve a intentar despues */
    }
  }, []);

  useEffect(() => {
    if (MY_VERSION === 'dev') return;
    let last = 0;
    const throttled = () => {
      if (Date.now() - last < 60_000) return;
      last = Date.now();
      check();
    };
    const t = setInterval(throttled, CHECK_EVERY_MS);
    // Al volver a la pestaña o a la app (celular) se revisa de inmediato
    document.addEventListener('visibilitychange', throttled);
    window.addEventListener('focus', throttled);
    const first = setTimeout(throttled, 20_000);
    return () => {
      clearInterval(t);
      clearTimeout(first);
      document.removeEventListener('visibilitychange', throttled);
      window.removeEventListener('focus', throttled);
    };
  }, [check]);

  const update = async () => {
    setReloading(true);
    try {
      // El service worker nuevo toma el control antes de recargar
      const reg = await navigator.serviceWorker?.getRegistration();
      await reg?.update();
    } catch {
      /* no pasa nada: se recarga igual */
    }
    window.location.reload();
  };

  const show = available && Date.now() > snoozedUntil;
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 40, opacity: 0 }}
          transition={{ type: 'spring', damping: 22, stiffness: 260 }}
          role="status"
          className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[60] mx-auto max-w-md rounded-2xl border bg-card p-3 shadow-2xl lg:bottom-6 lg:left-auto lg:right-6 lg:mx-0"
        >
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-sky-400 text-white">
              <Sparkles className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">Hay una nueva versión de TravelFlow</p>
              <p className="text-xs text-muted-foreground">Actualiza para ver las mejoras. Si estás capturando algo, guárdalo primero.</p>
              <div className="mt-2 flex gap-2">
                <Button size="sm" variant="gradient" onClick={update} disabled={reloading}>
                  <RefreshCw className={reloading ? 'mr-1.5 h-3.5 w-3.5 animate-spin' : 'mr-1.5 h-3.5 w-3.5'} />
                  Actualizar
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSnoozedUntil(Date.now() + SNOOZE_MS)}>
                  Más tarde
                </Button>
              </div>
            </div>
            <button type="button" onClick={() => setSnoozedUntil(Date.now() + SNOOZE_MS)} aria-label="Cerrar" className="text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ─── ¿Qué hay de nuevo? ───
const ICONS: Record<ReleaseIcon, { icon: typeof Sparkles; cls: string }> = {
  leads: { icon: UserPlus, cls: 'bg-sky-500/15 text-sky-600' },
  quote: { icon: FileText, cls: 'bg-violet-500/15 text-violet-600' },
  whatsapp: { icon: MessageCircle, cls: 'bg-emerald-500/15 text-emerald-600' },
  search: { icon: Search, cls: 'bg-amber-500/15 text-amber-600' },
  rocket: { icon: Rocket, cls: 'bg-indigo-500/15 text-indigo-600' },
  sparkles: { icon: Sparkles, cls: 'bg-pink-500/15 text-pink-600' },
  commissions: { icon: HandCoins, cls: 'bg-orange-500/15 text-orange-600' },
};

export function WhatsNew() {
  const { data: session } = useSession();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  const can = useCan();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const release = LATEST_RELEASE;
  const seenKey = userId && release ? `tf-whats-new:${userId}` : null;

  // Primera vez con esta version: se muestra sola. A quien es nuevo (aun no hace
  // el recorrido general) no se le encima con el tutorial: se da por vista.
  useEffect(() => {
    if (!seenKey || !release || !userId) return;
    if (store.get(seenKey) === release.id) return;
    if (!store.get(`tf-tour-general-seen:${userId}`)) {
      store.set(seenKey, release.id);
      return;
    }
    const t = setTimeout(() => setOpen(true), 1500);
    return () => clearTimeout(t);
  }, [seenKey, release, userId]);

  // Desde la notificacion (/dashboard?novedades=1) o el menu de ayuda
  useEffect(() => {
    if (searchParams.get('novedades') !== '1') return;
    setOpen(true);
    const params = new URLSearchParams(searchParams.toString());
    params.delete('novedades');
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [searchParams, router, pathname]);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_WHATS_NEW, onOpen);
    return () => window.removeEventListener(OPEN_WHATS_NEW, onOpen);
  }, []);

  const close = (o: boolean) => {
    setOpen(o);
    if (!o && seenKey && release) store.set(seenKey, release.id);
  };

  if (!release) return null;
  const items = release.items.filter((i) => !i.module || can(i.module));
  const date = new Date(`${release.date}T12:00:00Z`).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="overflow-hidden sm:max-w-lg">
        <div className="-mx-6 -mt-6 mb-1 bg-gradient-to-br from-indigo-600 via-sky-500 to-cyan-400 px-6 pb-5 pt-6 text-white">
          <DialogHeader className="space-y-1 text-left">
            <p className="flex items-center gap-1.5 text-xs font-medium text-white/80">
              <Sparkles className="h-3.5 w-3.5" /> Novedades · {date}
            </p>
            <DialogTitle className="text-xl text-white">{release.title}</DialogTitle>
            <DialogDescription className="text-white/85">Esto es lo nuevo en TravelFlow.</DialogDescription>
          </DialogHeader>
        </div>
        <ul className="space-y-3">
          {items.map((item, i) => {
            const ic = ICONS[item.icon];
            return (
              <motion.li
                key={item.title}
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.08 * i }}
                className="flex gap-3"
              >
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${ic.cls}`}>
                  <ic.icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{item.title}</p>
                  <p className="text-xs text-muted-foreground">{item.description}</p>
                  {item.tour ? (
                    <button
                      type="button"
                      onClick={() => {
                        close(false);
                        // Pilo arranca la guia (espera a que cierre la ventana)
                        setTimeout(() => window.dispatchEvent(new CustomEvent('tf:start-tour', { detail: item.tour })), 250);
                      }}
                      className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                    >
                      Ver con Pilo <ArrowRight className="h-3 w-3" />
                    </button>
                  ) : (
                    item.href &&
                    item.href !== pathname && (
                      <Link href={item.href} onClick={() => close(false)} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                        Ver <ArrowRight className="h-3 w-3" />
                      </Link>
                    )
                  )}
                </div>
              </motion.li>
            );
          })}
        </ul>
        <Button variant="gradient" className="mt-2 w-full" onClick={() => close(false)}>
          ¡Entendido!
        </Button>
      </DialogContent>
    </Dialog>
  );
}
