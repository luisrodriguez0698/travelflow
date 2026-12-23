'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Loader2, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { ABSENCE_KINDS, ABSENCE_KIND_KEYS, countWorkDays, daysLabel, officialHolidaysIn, type AbsenceKind, type TeamMemberDTO } from '@/lib/team-absence';
import { DayInput } from '@/components/ui/day-input';
import { SelectField } from '@/components/ui/select-field';

const pad = (n: number) => String(n).padStart(2, '0');
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** Pedir vacaciones o permiso (o, si apruebas, registrarlo a nombre de alguien). */
export function AbsenceRequestDialog({
  open,
  onOpenChange,
  me,
  members,
  isApprover,
  workDays,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  me: string;
  members: TeamMemberDTO[];
  isApprover: boolean;
  workDays: number[];
  onSaved: () => void;
}) {
  const [kind, setKind] = useState<AbsenceKind>('VACATION');
  const [start, setStart] = useState(todayKey());
  const [end, setEnd] = useState(todayKey());
  const [halfDay, setHalfDay] = useState(false);
  const [reason, setReason] = useState('');
  const [userId, setUserId] = useState(me);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setKind('VACATION');
    setStart(todayKey());
    setEnd(todayKey());
    setHalfDay(false);
    setReason('');
    setUserId(me);
  }, [open, me]);

  const oneDay = start === end;
  const full = useMemo(() => countWorkDays(start, end, workDays), [start, end, workDays]);
  const days = halfDay && oneDay ? (full > 0 ? 0.5 : 0) : full;
  const holidays = useMemo(() => (end >= start ? officialHolidaysIn(start, end) : []), [start, end]);
  const person = members.find((m) => m.id === userId);
  const balance = person?.balance;
  const after = kind === 'VACATION' && balance ? Math.round((balance.available - balance.pending - days) * 10) / 10 : null;
  const forOther = userId !== me;

  const submit = async () => {
    if (end < start) return toast.error('La fecha final debe ser igual o después del inicio');
    if (days === 0) return toast.error('Esas fechas son días de descanso o feriado');
    setBusy(true);
    try {
      const res = await fetch('/api/team/absences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, startDay: start, endDay: end, halfDay: halfDay && oneDay, reason: reason.trim() || null, ...(forOther ? { userId } : {}) }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(d.error || 'No se pudo enviar');
      toast.success(d.message || 'Solicitud enviada');
      onOpenChange(false);
      onSaved();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{forOther ? 'Registrar ausencia' : 'Pedir vacaciones o permiso'}</DialogTitle>
          <DialogDescription>{forOther ? 'Queda aprobada al guardarla.' : 'Le llega a quien aprueba y te avisamos su respuesta.'}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={busy} className="space-y-4">
          {isApprover && members.length > 1 && (
            <div className="grid gap-1.5">
              <Label htmlFor="ab-user">Para</Label>
              <SelectField
                id="ab-user"
                value={userId}
                onChange={setUserId}
                searchPlaceholder="Buscar persona…"
                options={members.map((m) => ({ value: m.id, label: m.id === me ? `${m.name} (yo)` : m.name }))}
              />
            </div>
          )}

          <div className="flex flex-wrap gap-1.5">
            {ABSENCE_KIND_KEYS.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={cn('rounded-full border px-3 py-1 text-xs font-medium transition-colors', kind === k ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted')}
              >
                {ABSENCE_KINDS[k].emoji} {ABSENCE_KINDS[k].label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="grid gap-1.5">
              <Label htmlFor="ab-start">Desde</Label>
              <DayInput
                id="ab-start"
                compact
                value={start}
                onChange={(v) => {
                  if (!v) return;
                  setStart(v);
                  if (end < v) setEnd(v);
                }}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ab-end">Hasta</Label>
              <DayInput id="ab-end" compact value={end} min={start} onChange={(v) => v && setEnd(v)} />
            </div>
          </div>

          {oneDay && (
            <div className="flex items-center justify-between rounded-xl border px-3 py-2">
              <Label htmlFor="ab-half" className="text-sm">Solo medio día</Label>
              <Switch id="ab-half" checked={halfDay} onCheckedChange={setHalfDay} />
            </div>
          )}

          {/* Cuenta en vivo: dias habiles, feriados que no cuentan y saldo que queda */}
          <div className="rounded-xl bg-muted/50 p-3 text-sm">
            <p>
              Son <b>{daysLabel(days)} hábiles</b>
              {holidays.length > 0 && <span className="text-muted-foreground"> · no cuenta {holidays.map((h) => h.name).join(', ')}</span>}
            </p>
            {after !== null && balance?.hasHireDate && (
              <p className={cn('mt-1 flex items-center gap-1.5', after < 0 ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground')}>
                {after < 0 && <AlertTriangle className="h-3.5 w-3.5" />}
                {after < 0 ? `Se pasa ${daysLabel(-after)} de su saldo (se puede pedir; quien aprueba decide)` : `Le quedarían ${daysLabel(after)} de vacaciones`}
              </p>
            )}
            {after !== null && balance && !balance.hasHireDate && <p className="mt-1 text-muted-foreground">Sin fecha de ingreso no podemos calcular el saldo.</p>}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="ab-reason" className="flex items-center gap-1.5">
              Motivo <span className="font-normal text-muted-foreground">(opcional)</span>
            </Label>
            <Textarea id="ab-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} placeholder={kind === 'SICK' ? 'Ej. incapacidad del IMSS' : 'Ej. boda de mi hermana'} />
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <Lock className="h-3 w-3" /> Solo lo ven {forOther ? 'esa persona' : 'tú'} y quien aprueba.
            </p>
          </div>
        </fieldset>

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={busy || days === 0}>
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            {forOther ? 'Registrar' : 'Enviar solicitud'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
