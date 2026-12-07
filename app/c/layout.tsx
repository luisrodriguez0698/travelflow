import type { Metadata } from 'next';

// La cotizacion del cliente no es la app instalable de la agencia: sin manifest
export const metadata: Metadata = {
  manifest: null,
};

export default function QuotePortalLayout({ children }: { children: React.ReactNode }) {
  return children;
}
