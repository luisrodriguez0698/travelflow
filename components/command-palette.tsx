'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Command as CommandPrimitive } from 'cmdk';
import { useTheme } from 'next-themes';
import {
  ArrowRight,
  Clock,
  CornerDownLeft,
  FileText,
  Hotel,
  Loader2,
  MapPin,
  Moon,
  Plus,
  Search,
  ShoppingCart,
  Truck,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { switchTheme } from '@/lib/theme-switch';
import { useCan } from '@/hooks/use-can';
import { NAV_DESTINATIONS } from '@/lib/navigation';
import type { SearchHit, SearchKind } from '@/app/api/search/route';
import { ENTITY } from '@/lib/entity-identity';

// Buscador global: Ctrl+K (Cmd+K en Mac) desde cualquier pantalla, o el boton
// de la barra. Busca clientes, ventas, cotizaciones, prospectos y catalogo, y
// tiene atajos para crear y para ir a cualquier modulo.

const OPEN_EVENT = 'tf:open-command';
const RECENT_KEY = 'tf-command-recent';
const MAX_RECENT = 6;

export const openCommandPalette = () => window.dispatchEvent(new Event(OPEN_EVENT));

// Mismo icono y color que en el resto del sistema (lib/entity-identity)
const KIND: Record<SearchKind, { label: string; icon: typeof Users; tone?: string }> = {
  lead: { label: 'Prospectos', icon: ENTITY.lead.icon, tone: ENTITY.lead.chip },
  client: { label: 'Clientes', icon: ENTITY.client.icon, tone: ENTITY.client.chip },
  sale: { label: 'Ventas', icon: ENTITY.sale.icon, tone: ENTITY.sale.chip },
  quote: { label: 'Cotizaciones', icon: ENTITY.quote.icon, tone: ENTITY.quote.chip },
  destination: { label: 'Destinos', icon: MapPin },
  hotel: { label: 'Hoteles', icon: Hotel },
  supplier: { label: 'Proveedores', icon: ENTITY.supplier.icon, tone: ENTITY.supplier.chip },
};
const KIND_ORDER: SearchKind[] = ['lead', 'client', 'sale', 'quote', 'destination', 'hotel', 'supplier'];

interface StaticItem {
  id: string;
  title: string;
  hint?: string;
  href?: string;
  run?: () => void;
  icon: typeof Users;
  keywords?: string;
}

/** Minusculas y sin acentos, para que "cancun" encuentre "Cancún" */
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
const matches = (item: StaticItem, q: string) => {
  const hay = norm(`${item.title} ${item.hint ?? ''} ${item.keywords ?? ''}`);
  return norm(q)
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
};

function readRecent(): SearchHit[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((h) => h && typeof h.href === 'string' && typeof h.title === 'string' && h.kind in KIND).slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

function saveRecent(hit: SearchHit) {
  try {
    const list = [hit, ...readRecent().filter((h) => h.href !== hit.href)].slice(0, MAX_RECENT);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    /* modo privado */
  }
}

export function CommandPalette() {
  const router = useRouter();
  const can = useCan();
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [recent, setRecent] = useState<SearchHit[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  // Atajo de teclado y apertura desde el boton de la barra
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, []);

  useEffect(() => {
    if (open) setRecent(readRecent());
    else {
      setQ('');
      setHits([]);
    }
  }, [open]);

  // Busqueda en el servidor (con pausa para no consultar en cada tecla)
  useEffect(() => {
    const term = q.trim();
    abortRef.current?.abort();
    if (term.length < 2) {
      setHits([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const t = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : { hits: [] }))
        .then((d: { hits?: SearchHit[] }) => setHits(d.hits ?? []))
        .catch(() => {})
        .finally(() => {
          if (!ctrl.signal.aborted) setLoading(false);
        });
    }, 200);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  const actions = useMemo<StaticItem[]>(
    () =>
      [
        can('ventas', 'create') && { id: 'new-sale', title: 'Nueva venta', href: '/sales/new', icon: ShoppingCart, keywords: 'vender registrar crear' },
        can('cotizaciones', 'create') && { id: 'new-quote', title: 'Nueva cotización', href: '/quotations/new', icon: FileText, keywords: 'cotizar crear' },
        can('prospectos', 'create') && { id: 'new-lead', title: 'Nuevo prospecto', href: '/leads?new=1', icon: UserPlus, keywords: 'lead interesado crear' },
        can('clientes', 'create') && { id: 'new-client', title: 'Nuevo cliente', href: '/clients/new', icon: Users, keywords: 'alta crear' },
        can('ventas', 'edit') && { id: 'collect', title: 'Registrar abono', hint: 'Torre de control', href: '/sales/tower', icon: Wallet, keywords: 'pago cobrar cobranza abono' },
        {
          id: 'theme',
          title: theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro',
          run: () => switchTheme(setTheme, theme === 'dark' ? 'light' : 'dark'),
          icon: Moon,
          keywords: 'tema oscuro claro dark',
        },
      ].filter(Boolean) as StaticItem[],
    [can, theme, setTheme]
  );

  const pages = useMemo<StaticItem[]>(
    () =>
      NAV_DESTINATIONS.filter((d) => !d.module || can(d.module)).map((d) => ({
        id: `nav-${d.href}`,
        title: d.title,
        // "Ventas › Metas": se ve en que apartado del menu esta
        hint: d.parent.title !== d.title ? `${d.group ? `${d.group} › ` : ''}${d.parent.title}` : d.group,
        href: d.href,
        icon: d.icon as typeof Users,
        keywords: `ir a ver ${d.parent.title} ${d.parent.hint ?? ''}`,
      })),
    [can]
  );

  const term = q.trim();
  const shownActions = term ? actions.filter((a) => matches(a, term)) : actions;
  const shownPages = term ? pages.filter((p) => matches(p, term)) : [];
  const grouped = KIND_ORDER.map((k) => ({ kind: k, items: hits.filter((h) => h.kind === k) })).filter((g) => g.items.length);

  const go = useCallback(
    (href: string) => {
      setOpen(false);
      router.push(href);
    },
    [router]
  );
  const pickHit = (h: SearchHit) => {
    saveRecent(h);
    go(h.href);
  };
  const pickStatic = (i: StaticItem) => {
    if (i.run) {
      i.run();
      setOpen(false);
    } else if (i.href) go(i.href);
  };

  const nothing = term.length >= 2 && !loading && grouped.length === 0 && shownActions.length === 0 && shownPages.length === 0;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-[max(1rem,10vh)] z-50 w-[calc(100%-1.5rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-2xl border bg-popover text-popover-foreground shadow-2xl data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95"
          aria-describedby={undefined}
        >
          <DialogPrimitive.Title className="sr-only">Buscar en NIIX</DialogPrimitive.Title>
          <CommandPrimitive shouldFilter={false} loop className="flex flex-col">
            <div className="flex items-center gap-2 border-b px-4">
              {loading ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" /> : <Search className="h-4 w-4 shrink-0 text-muted-foreground" />}
              <CommandPrimitive.Input
                value={q}
                onValueChange={setQ}
                placeholder="Busca un cliente, folio, prospecto, destino…"
                className="h-14 w-full bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
              />
              <kbd className="hidden shrink-0 rounded border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground sm:block">Esc</kbd>
            </div>

            <CommandPrimitive.List className="max-h-[min(60vh,420px)] overflow-y-auto overscroll-contain p-2">
              {nothing && (
                <div className="px-4 py-10 text-center">
                  <p className="text-sm font-medium">Sin resultados para «{term}»</p>
                  <p className="mt-1 text-xs text-muted-foreground">Prueba con el nombre, el teléfono o el folio.</p>
                </div>
              )}

              {!term && recent.length > 0 && (
                <Group heading="Recientes">
                  {recent.map((h) => (
                    <Item key={`r-${h.href}`} value={`r-${h.href}`} onSelect={() => pickHit(h)} icon={KIND[h.kind]?.icon ?? Clock} tone={KIND[h.kind]?.tone} title={h.title} subtitle={h.subtitle} />
                  ))}
                </Group>
              )}

              {grouped.map((g) => (
                <Group key={g.kind} heading={KIND[g.kind].label}>
                  {g.items.map((h) => (
                    <Item key={`${h.kind}-${h.id}`} value={`${h.kind}-${h.id}`} onSelect={() => pickHit(h)} icon={KIND[h.kind].icon} tone={KIND[h.kind].tone} title={h.title} subtitle={h.subtitle} />
                  ))}
                </Group>
              ))}

              {shownActions.length > 0 && (
                <Group heading="Acciones">
                  {shownActions.map((a) => (
                    <Item key={a.id} value={a.id} onSelect={() => pickStatic(a)} icon={a.href ? Plus : a.icon} title={a.title} subtitle={a.hint} accent />
                  ))}
                </Group>
              )}

              {shownPages.length > 0 && (
                <Group heading="Ir a">
                  {shownPages.map((p) => (
                    <Item key={p.id} value={p.id} onSelect={() => pickStatic(p)} icon={p.icon} title={p.title} subtitle={p.hint} trailing={<ArrowRight className="h-3.5 w-3.5" />} />
                  ))}
                </Group>
              )}

              {!term && (
                <p className="px-3 pb-2 pt-3 text-[11px] text-muted-foreground">
                  Escribe al menos 2 letras para buscar. También puedes escribir el nombre de un módulo, como «bancos» o «metas».
                </p>
              )}
            </CommandPrimitive.List>

            <div className="hidden items-center gap-4 border-t px-4 py-2 text-[11px] text-muted-foreground sm:flex">
              <span className="flex items-center gap-1">
                <kbd className="rounded border bg-muted px-1">↑</kbd>
                <kbd className="rounded border bg-muted px-1">↓</kbd> moverte
              </span>
              <span className="flex items-center gap-1">
                <kbd className="rounded border bg-muted px-1">
                  <CornerDownLeft className="h-3 w-3" />
                </kbd>
                abrir
              </span>
              <span className="ml-auto flex items-center gap-1">
                <kbd className="rounded border bg-muted px-1">Ctrl</kbd>
                <kbd className="rounded border bg-muted px-1">K</kbd> abrir o cerrar
              </span>
            </div>
          </CommandPrimitive>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function Group({ heading, children }: { heading: string; children: React.ReactNode }) {
  return (
    <CommandPrimitive.Group
      heading={heading}
      className="mb-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-muted-foreground"
    >
      {children}
    </CommandPrimitive.Group>
  );
}

function Item({
  value,
  onSelect,
  icon: Icon,
  title,
  subtitle,
  trailing,
  accent = false,
  tone,
}: {
  value: string;
  onSelect: () => void;
  icon: typeof Users;
  title: string;
  subtitle?: string;
  trailing?: React.ReactNode;
  accent?: boolean;
  /** Color de identidad del tipo (venta, cliente...) */
  tone?: string;
}) {
  return (
    <CommandPrimitive.Item
      value={value}
      onSelect={onSelect}
      className="group flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm outline-none data-[selected=true]:bg-primary/10 data-[selected=true]:text-foreground"
    >
      <span
        className={cn(
          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground group-data-[selected=true]:bg-primary group-data-[selected=true]:text-primary-foreground',
          accent && 'bg-primary/10 text-primary',
          tone && !accent && tone
        )}
      >
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{title}</span>
        {subtitle && <span className="block truncate text-[11px] text-muted-foreground">{subtitle}</span>}
      </span>
      {trailing && <span className="shrink-0 text-muted-foreground opacity-0 group-data-[selected=true]:opacity-100">{trailing}</span>}
    </CommandPrimitive.Item>
  );
}

/** Boton de la barra superior: en computadora parece una caja de busqueda con el atajo. */
export function CommandTrigger() {
  const [isMac, setIsMac] = useState(false);
  useEffect(() => setIsMac(/Mac|iPhone|iPad/.test(navigator.platform)), []);
  return (
    <button
      type="button"
      onClick={openCommandPalette}
      data-tour="navbar-search"
      aria-label="Buscar"
      className="inline-flex h-9 items-center gap-2 rounded-lg px-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground md:w-56 md:border md:bg-muted/40 md:px-3 lg:w-64"
    >
      <Search className="h-5 w-5 shrink-0 md:h-4 md:w-4" />
      <span className="hidden flex-1 text-left md:block">Buscar…</span>
      <kbd className="hidden shrink-0 rounded border bg-background px-1.5 py-0.5 text-[10px] font-medium md:block">{isMac ? '⌘' : 'Ctrl'} K</kbd>
    </button>
  );
}
