'use client';

import Link from 'next/link';
import { FileText, ShoppingCart, UserPlus, Users, Wallet, Sparkles, type LucideIcon } from 'lucide-react';
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer';
import { useCan } from '@/hooks/use-can';

type QuickAction = { id: string; title: string; hint: string; href: string; icon: LucideIcon; tone: string };

/** Acciones del boton "+" de la barra inferior (segun los permisos de la persona). */
export function useQuickActions() {
  const can = useCan();
  const create: QuickAction[] = [
    can('cotizaciones', 'create') && {
      id: 'quote',
      title: 'Cotización',
      hint: 'Propuesta de viaje',
      href: '/quotations/new',
      icon: FileText,
      tone: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
    },
    can('ventas', 'create') && {
      id: 'sale',
      title: 'Venta',
      hint: 'Registra un viaje',
      href: '/sales/new',
      icon: ShoppingCart,
      tone: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
    },
    can('clientes', 'create') && {
      id: 'client',
      title: 'Cliente',
      hint: 'Alta de viajero',
      href: '/clients/new',
      icon: UserPlus,
      tone: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    },
    can('prospectos', 'create') && {
      id: 'lead',
      title: 'Prospecto',
      hint: 'Un interesado',
      href: '/leads?new=1',
      icon: Sparkles,
      tone: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    },
    can('ventas', 'edit') && {
      id: 'collect',
      title: 'Abono',
      hint: 'Registra un pago',
      href: '/sales/tower',
      icon: Wallet,
      tone: 'bg-green-500/10 text-green-600 dark:text-green-400',
    },
  ].filter(Boolean) as QuickAction[];
  return { create, canSeeClients: can('clientes') };
}

/** Hoja inferior (estilo iOS) con las acciones rapidas para crear. */
export function QuickCreateSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { create, canSeeClients } = useQuickActions();
  const close = () => onOpenChange(false);

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <DrawerHeader className="pb-2 text-left">
          <DrawerTitle>Crear</DrawerTitle>
          <DrawerDescription>¿Qué quieres registrar?</DrawerDescription>
        </DrawerHeader>
        <div className="grid grid-cols-2 gap-2 px-4">
          {create.map((a) => (
            <Link
              key={a.id}
              href={a.href}
              onClick={close}
              className="flex items-center gap-3 rounded-2xl border border-border/60 bg-card p-3 transition-colors active:scale-[0.98] active:bg-muted/60"
            >
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${a.tone}`}>
                <a.icon className="h-5 w-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold leading-tight">{a.title}</span>
                <span className="block truncate text-[11px] text-muted-foreground">{a.hint}</span>
              </span>
            </Link>
          ))}
        </div>
        {canSeeClients && (
          <Link
            href="/clients"
            onClick={close}
            className="mx-4 mt-3 flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-medium text-muted-foreground transition-colors active:bg-muted/60"
          >
            <Users className="h-4 w-4" />
            Ver clientes
          </Link>
        )}
      </DrawerContent>
    </Drawer>
  );
}
