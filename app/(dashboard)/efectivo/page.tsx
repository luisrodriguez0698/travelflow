import type { Metadata } from 'next';
import { CashBoard } from '@/components/cash/cash-board';

export const metadata: Metadata = { title: 'Efectivo · NIIX' };

// Cajas de efectivo: lo que trae cada quien, entregas (corte de caja) y confirmaciones
export default function CashPage() {
  return <CashBoard />;
}
