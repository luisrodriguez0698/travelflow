import { Plane } from 'lucide-react';

/** Pie discreto "Hecho con TravelFlow" en los links de clientes (planes sin pagina web propia). */
export function MadeWithTravelFlow({ href }: { href: string }) {
  return (
    <div className="flex justify-center pt-2">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] text-slate-400 transition-colors hover:bg-white hover:text-slate-600"
      >
        <span className="flex h-4 w-4 items-center justify-center rounded bg-gradient-to-br from-blue-500 to-cyan-500">
          <Plane className="h-2.5 w-2.5 text-white" />
        </span>
        Hecho con <span className="font-semibold">TravelFlow</span>
      </a>
    </div>
  );
}
