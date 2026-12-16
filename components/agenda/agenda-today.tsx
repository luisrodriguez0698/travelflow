'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CalendarClock, ChevronRight } from 'lucide-react';
import { ItemList } from '@/components/agenda/agenda-board';
import type { AgendaItem } from '@/lib/agenda';

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Tarjeta "Hoy en tu agenda" del inicio: cumpleaños (con felicitar por
 * WhatsApp), reuniones y feriados de hoy. Si no hay nada, no se muestra.
 */
export function AgendaToday() {
  const router = useRouter();
  const [data, setData] = useState<{ items: AgendaItem[]; agency: string } | null>(null);

  useEffect(() => {
    const d = new Date();
    const today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    fetch(`/api/agenda?from=${today}&to=${today}&layers=events,team,clients,suppliers,holidays`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setData(d))
      .catch(() => {});
  }, []);

  if (!data || data.items.length === 0) return null;
  // Primero lo que tiene hora (en orden), luego lo de todo el dia
  const items = [...data.items].sort((a, b) => Number(a.allDay) - Number(b.allDay) || a.start.localeCompare(b.start));

  return (
    <section className="rounded-2xl border bg-card p-4 shadow-sm">
      <div className="mb-1 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <CalendarClock className="h-4 w-4 text-primary" /> Hoy en tu agenda
        </h2>
        <Link href="/agenda" className="flex items-center text-xs font-medium text-primary hover:underline">
          Ver agenda <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      <ItemList items={items.slice(0, 6)} agency={data.agency} onOpen={(it) => it.event && router.push(`/agenda?evento=${encodeURIComponent(it.event.id)}`)} />
      {items.length > 6 && (
        <Link href="/agenda" className="mt-1 block text-xs font-medium text-primary hover:underline">
          +{items.length - 6} más
        </Link>
      )}
    </section>
  );
}
