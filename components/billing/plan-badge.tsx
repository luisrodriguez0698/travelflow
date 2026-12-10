import { Crown, Gem, Sparkles } from 'lucide-react';
import type { BadgeStyle } from '@/lib/plans';
import { cn } from '@/lib/utils';

const STYLES: Record<BadgeStyle, string> = {
  slate: 'bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-500/15 dark:text-slate-200 dark:ring-slate-500/30',
  blue: 'bg-gradient-to-r from-blue-500 to-cyan-500 text-white ring-blue-400/40 shadow-sm shadow-blue-500/30',
  violet: 'bg-gradient-to-r from-violet-500 to-fuchsia-500 text-white ring-violet-400/40 shadow-sm shadow-violet-500/30',
  gold: 'bg-gradient-to-r from-amber-300 via-yellow-400 to-amber-500 text-amber-950 ring-amber-300/60 shadow-sm shadow-amber-500/40',
};

/** Insignia del plan (p. ej. 👑 PRO). El estilo se elige en el panel de la plataforma. */
export function PlanBadge({ name, badgeStyle, size = 'sm', className }: { name: string; badgeStyle: BadgeStyle; size?: 'xs' | 'sm' | 'md'; className?: string }) {
  const Icon = badgeStyle === 'gold' ? Crown : badgeStyle === 'violet' ? Gem : badgeStyle === 'blue' ? Sparkles : null;
  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center gap-1 overflow-hidden rounded-full font-bold uppercase tracking-wide ring-1',
        size === 'xs' && 'px-1.5 py-0.5 text-[9px] leading-none',
        size === 'sm' && 'px-2 py-0.5 text-[10px]',
        size === 'md' && 'px-2.5 py-1 text-xs',
        STYLES[badgeStyle],
        className
      )}
    >
      {Icon && <Icon className={cn(size === 'md' ? 'h-3.5 w-3.5' : size === 'xs' ? 'h-2.5 w-2.5' : 'h-3 w-3', badgeStyle === 'gold' && 'drop-shadow-[0_1px_0_rgba(255,255,255,0.6)]')} />}
      <span className="max-w-[9rem] truncate">{name}</span>
      {/* Brillo que pasa sobre las insignias doradas */}
      {badgeStyle === 'gold' && <span className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 animate-[plan-shine_3.5s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-white/70 to-transparent" />}
    </span>
  );
}
