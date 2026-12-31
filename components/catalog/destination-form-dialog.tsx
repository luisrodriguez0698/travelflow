'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { toast } from '@/lib/toast';
import { checkRequired } from '@/lib/required-fields';
import { UnsavedCount, UnsavedMark, dirtyRing, useDirty } from '@/components/ui/unsaved';
import { useUnsavedGuard } from '@/hooks/use-unsaved-guard';
import { changedKeys } from '@/lib/dirty';

// Alta / edicion de un destino del catalogo. El mismo formulario se usa en
// Catalogo → Destinos y, con el boton "+", dentro de ventas y cotizaciones.

export interface CatalogSeason {
  id: string;
  name: string;
  color: string;
}

export interface SavedDestination {
  id: string;
  name: string;
  description: string;
  seasonId: string | null;
  season: CatalogSeason | null;
}

export interface EditableDestination {
  id: string;
  name: string;
  description: string;
  seasonId: string | null;
}

// Temporadas: se cargan una vez por sesion de pantalla y se reutilizan
let seasonsCache: CatalogSeason[] | null = null;

export function DestinationFormDialog({
  open,
  onOpenChange,
  editing = null,
  initialName = '',
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Con esto el dialogo edita; sin esto, crea. */
  editing?: EditableDestination | null;
  /** Nombre ya escrito (p. ej. lo que se busco en el selector). */
  initialName?: string;
  onSaved: (destination: SavedDestination) => void;
}) {
  const [form, setForm] = useState({ name: '', description: '', seasonId: '' });
  const [seasons, setSeasons] = useState<CatalogSeason[]>(seasonsCache ?? []);
  const [saving, setSaving] = useState(false);
  // Como estaba al abrir: al editar, lo cambiado se marca en amarillo hasta guardar
  const [initial, setInitial] = useState(form);
  const d = useDirty(editing ? initial : null, form);
  const seasonName = (id: string) => seasons.find((s) => s.id === id)?.name ?? 'Sin temporada';
  const mark = (k: keyof typeof form) => ({ show: d.is(k), before: k === 'seasonId' ? seasonName(initial.seasonId) : d.before(k) });
  const { guard, dialog: unsavedDialog } = useUnsavedGuard(open && !saving && changedKeys(initial, form).length > 0);

  useEffect(() => {
    if (!open) return;
    const start = editing
      ? { name: editing.name, description: editing.description, seasonId: editing.seasonId || '' }
      : { name: initialName, description: '', seasonId: '' };
    setForm(start);
    setInitial(start);
    fetch('/api/seasons')
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: CatalogSeason[]) => {
        seasonsCache = Array.isArray(rows) ? rows : [];
        setSeasons(seasonsCache);
      })
      .catch(() => {});
  }, [open, editing, initialName]);

  const handleSave = async () => {
    if (!checkRequired()) return;
    if (!form.name.trim()) {
      toast.error('El nombre es requerido');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(editing ? `/api/destinations/${editing.id}` : '/api/destinations', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name.trim(),
          description: form.description.trim(),
          seasonId: form.seasonId || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Error al guardar');
        return;
      }
      toast.success(editing ? 'Destino actualizado' : 'Destino creado');
      setInitial(form);
      onSaved(data as SavedDestination);
      onOpenChange(false);
    } catch {
      toast.error('Error de conexión');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !saving && (o ? onOpenChange(o) : guard(() => onOpenChange(false)))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? 'Editar Destino' : 'Nuevo Destino'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label className="flex items-center gap-1.5">
                Nombre del Destino * <UnsavedMark {...mark('name')} />
              </Label>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Ej: Cancún - Riviera Maya"
                autoFocus
                className={dirtyRing(d.is('name'))}
              />
            </div>
            <div>
              <Label className="flex items-center gap-1.5">
                Descripción <UnsavedMark {...mark('description')} />
              </Label>
              <Textarea
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Descripción del destino..."
                rows={3}
                className={dirtyRing(d.is('description'))}
              />
            </div>
            <div>
              <Label className="flex items-center gap-1.5">
                Temporada (opcional) <UnsavedMark {...mark('seasonId')} />
              </Label>
              <Select value={form.seasonId || 'none'} onValueChange={(v) => setForm({ ...form, seasonId: v === 'none' ? '' : v })}>
                <SelectTrigger className={dirtyRing(d.is('seasonId'))}>
                  <SelectValue placeholder="Sin temporada" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sin temporada</SelectItem>
                  {seasons.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter className="sm:items-center">
            <UnsavedCount count={d.count} className="self-center sm:mr-auto" />
            <Button variant="outline" onClick={() => guard(() => onOpenChange(false))} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editing ? 'Guardar Cambios' : 'Crear Destino'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {unsavedDialog}
    </>
  );
}
