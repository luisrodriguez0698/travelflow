'use client';

import { useEffect, useState } from 'react';
import { toast } from '@/lib/toast';
import { useDialogGuard } from '@/hooks/use-dialog-guard';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { PhoneInput } from '@/components/ui/phone-input';
import { DatePicker } from '@/components/ui/date-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
// En celular se abre como panel desde abajo (no se corta ni esconde el boton)
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { LEAD_SOURCES, type LeadListItem, type LeadSource } from '@/lib/lead-rules';
import { addDaysKey, dateToKey, dayKey, keyToDate, type LeadAgent } from './shared';
import { checkRequired } from '@/lib/required-fields';
import { SuggestInput } from '@/components/ui/suggest-input';

interface FormState {
  fullName: string;
  phone: string;
  email: string;
  source: LeadSource;
  destination: string;
  travelFrom: string;
  travelTo: string;
  adults: string;
  children: string;
  budget: string;
  notes: string;
  assignedTo: string; // '' = sin asignar
  nextActionAt: string;
  nextActionNote: string;
  whatsappOptIn: boolean;
}

const empty = (me: string): FormState => ({
  fullName: '',
  phone: '',
  email: '',
  source: 'WHATSAPP',
  destination: '',
  travelFrom: '',
  travelTo: '',
  adults: '',
  children: '',
  budget: '',
  notes: '',
  assignedTo: me,
  nextActionAt: addDaysKey(1),
  nextActionNote: 'Mandar cotización',
  whatsappOptIn: false,
});

const fromLead = (l: LeadListItem): FormState => ({
  fullName: l.fullName,
  phone: l.phone ?? '',
  email: l.email ?? '',
  source: l.source,
  destination: l.destination ?? '',
  travelFrom: l.travelFrom ? dayKey(l.travelFrom) : '',
  travelTo: l.travelTo ? dayKey(l.travelTo) : '',
  adults: l.adults != null ? String(l.adults) : '',
  children: l.children != null ? String(l.children) : '',
  budget: l.budget != null ? String(l.budget) : '',
  notes: l.notes ?? '',
  assignedTo: l.assignedTo ?? '',
  nextActionAt: l.nextActionAt ? dayKey(l.nextActionAt) : '',
  nextActionNote: l.nextActionNote ?? '',
  whatsappOptIn: l.whatsappOptIn,
});

const num = (v: string) => (v.trim() === '' ? null : Number(v));

/** Alta y edicion de un prospecto */
export function LeadFormDialog({
  open,
  lead,
  me,
  canAssign,
  agents,
  destinations,
  onClose,
  onSaved,
}: {
  open: boolean;
  lead: LeadListItem | null; // null = nuevo
  me: string;
  canAssign: boolean;
  agents: LeadAgent[];
  destinations: string[];
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const [form, setForm] = useState<FormState>(empty(me));
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));
  // Cerrar con cambios sin guardar pregunta antes de descartar
  const g = useDialogGuard(open, form, { busy: saving });

  useEffect(() => {
    if (open) setForm(lead ? fromLead(lead) : empty(me));
  }, [open, lead, me]);

  const save = async () => {
    if (!checkRequired()) return;
    if (form.fullName.trim().length < 2) {
      toast.error('Escribe el nombre');
      return;
    }
    setSaving(true);
    try {
      const body = {
        fullName: form.fullName,
        phone: form.phone || null,
        email: form.email || null,
        source: form.source,
        destination: form.destination || null,
        travelFrom: form.travelFrom || null,
        travelTo: form.travelTo || null,
        adults: num(form.adults),
        children: num(form.children),
        budget: num(form.budget),
        notes: form.notes || null,
        nextActionAt: form.nextActionAt || null,
        nextActionNote: form.nextActionNote || null,
        whatsappOptIn: form.whatsappOptIn,
        ...(canAssign && { assignedTo: form.assignedTo || null }),
      };
      const res = await fetch(lead ? `/api/leads/${lead.id}` : '/api/leads', {
        method: lead ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar');
      toast.success(lead ? 'Prospecto actualizado' : 'Prospecto agregado');
      onSaved(lead ? lead.id : data.id);
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && g.guard(onClose)}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{lead ? 'Editar prospecto' : 'Nuevo prospecto'}</DialogTitle>
          <DialogDescription>Con nombre y WhatsApp basta para empezar; lo demás se completa después.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="lead-name">Nombre *</Label>
              <Input id="lead-name" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} placeholder="Ej: Ana López" autoFocus={!lead} />
            </div>
            <div className="space-y-1.5">
              <Label>WhatsApp / teléfono</Label>
              <PhoneInput value={form.phone} onChange={(v) => set('phone', v)} />
              <label className="flex items-center gap-2 pt-0.5 text-xs text-muted-foreground">
                <input type="checkbox" className="h-4 w-4 accent-[#25D366]" checked={form.whatsappOptIn} onChange={(e) => set('whatsappOptIn', e.target.checked)} />
                Acepta promociones por WhatsApp
              </label>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lead-email">Correo</Label>
              <Input id="lead-email" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="opcional" />
            </div>
            <div className="space-y-1.5">
              <Label>¿De dónde llegó?</Label>
              <Select value={form.source} onValueChange={(v) => set('source', v as LeadSource)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(LEAD_SOURCES) as LeadSource[]).map((k) => (
                    <SelectItem key={k} value={k}>
                      {LEAD_SOURCES[k].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {canAssign && (
              <div className="space-y-1.5">
                <Label>Agente</Label>
                <Select value={form.assignedTo || 'none'} onValueChange={(v) => set('assignedTo', v === 'none' ? '' : v)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Sin asignar</SelectItem>
                    {agents.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name}
                        {a.id === me ? ' (yo)' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          <div className="space-y-3 rounded-xl border p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">El viaje que busca</p>
            <div className="space-y-1.5">
              <Label htmlFor="lead-dest">Destino de interés</Label>
              <SuggestInput id="lead-dest" value={form.destination} onChange={(v) => set('destination', v)} suggestions={destinations} placeholder="Ej: Cancún" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Desde</Label>
                <DatePicker value={form.travelFrom ? keyToDate(form.travelFrom) : null} onChange={(d) => set('travelFrom', d ? dateToKey(d) : '')} placeholder="Fecha" />
              </div>
              <div className="space-y-1.5">
                <Label>Hasta</Label>
                <DatePicker
                  value={form.travelTo ? keyToDate(form.travelTo) : null}
                  onChange={(d) => set('travelTo', d ? dateToKey(d) : '')}
                  placeholder="Fecha"
                  minDate={form.travelFrom ? keyToDate(form.travelFrom) : null}
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="lead-adults">Adultos</Label>
                <Input id="lead-adults" type="number" min={0} inputMode="numeric" value={form.adults} onChange={(e) => set('adults', e.target.value)} placeholder="2" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lead-children">Menores</Label>
                <Input id="lead-children" type="number" min={0} inputMode="numeric" value={form.children} onChange={(e) => set('children', e.target.value)} placeholder="0" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lead-budget">Presupuesto</Label>
                <Input id="lead-budget" type="number" min={0} inputMode="decimal" value={form.budget} onChange={(e) => set('budget', e.target.value)} placeholder="$" />
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-[11rem_1fr]">
            <div className="space-y-1.5">
              <Label>Siguiente paso</Label>
              <DatePicker value={form.nextActionAt ? keyToDate(form.nextActionAt) : null} onChange={(d) => set('nextActionAt', d ? dateToKey(d) : '')} placeholder="Sin fecha" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lead-next">¿Qué sigue?</Label>
              <Input id="lead-next" value={form.nextActionNote} onChange={(e) => set('nextActionNote', e.target.value)} placeholder="Ej: Llamar para confirmar fechas" />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="lead-notes">Notas</Label>
            <Textarea id="lead-notes" rows={3} value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Lo que te contó: ocasión, preferencias, hotel que le interesa…" />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => g.guard(onClose)}>
            Cancelar
          </Button>
          <Button variant="gradient" onClick={save} disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {lead ? 'Guardar' : 'Agregar prospecto'}
          </Button>
        </DialogFooter>
      </DialogContent>
      {g.dialog}
    </Dialog>
  );
}
