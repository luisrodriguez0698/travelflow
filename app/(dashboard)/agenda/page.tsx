import { Suspense } from 'react';
import type { Metadata } from 'next';
import { AgendaBoard } from '@/components/agenda/agenda-board';

export const metadata: Metadata = { title: 'Agenda · NIIX' };

// Agenda de la agencia: reuniones, eventos, cumpleaños, aniversarios, feriados y (opcional) viajes
export default function AgendaPage() {
  return (
    <Suspense>
      <AgendaBoard />
    </Suspense>
  );
}
