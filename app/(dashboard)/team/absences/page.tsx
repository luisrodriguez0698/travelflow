import { Suspense } from 'react';
import type { Metadata } from 'next';
import { AbsencesBoard } from '@/components/team/absences-board';

export const metadata: Metadata = { title: 'Vacaciones y permisos · NIIX' };

// Equipo: pedir vacaciones o permisos, aprobarlos y llevar el saldo segun la LFT
export default function AbsencesPage() {
  return (
    <Suspense>
      <AbsencesBoard />
    </Suspense>
  );
}
