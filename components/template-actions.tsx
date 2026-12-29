'use client';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { LayoutTemplate, BookmarkPlus, Loader2, Search, Hotel, Plane, MapPin, Bus, ChevronDown } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { toast } from '@/lib/toast';
import type { BookingItemData } from '@/components/booking-items-form';
import { templateItemsToFormItems, type PackageTemplateSummary, type TemplateItem } from '@/lib/package-template';
import { RowsSkeleton } from '@/components/skeletons';
import { checkRequired } from '@/lib/required-fields';
import { isItineraryEmpty, sanitizeItinerary, type Itinerary } from '@/lib/itinerary';
import { normalizePriceDisplay, type PriceDisplay } from '@/lib/price-breakdown';

export interface AppliedTemplate {
  items: BookingItemData[];
  totalPrice: number;
  notes: string;
  /** Itinerario de la plantilla (null si no trae). */
  itinerary: Itinerary | null;
  /** Como ve el precio el cliente (solo aplica en cotizaciones). */
  priceDisplay: PriceDisplay;
}

const formatCurrency = (n: number) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n);

/** Iconos con conteo por tipo de servicio, p. ej. 🏨2 ✈1 */
export function TemplateItemsSummary({ items }: { items: TemplateItem[] }) {
  const counts = items.reduce<Record<string, number>>((acc, it) => {
    const type = String(it.type);
    acc[type] = (acc[type] || 0) + 1;
    return acc;
  }, {});
  const icons = [
    { type: 'HOTEL', icon: Hotel, color: 'text-blue-500' },
    { type: 'FLIGHT', icon: Plane, color: 'text-cyan-500' },
    { type: 'TOUR', icon: MapPin, color: 'text-amber-500' },
    { type: 'TRANSFER', icon: Bus, color: 'text-emerald-500' },
  ];
  if (items.length === 0) return <span className="text-xs text-muted-foreground">Sin servicios</span>;
  return (
    <span className="flex items-center gap-2.5 text-xs text-muted-foreground">
      {icons.filter((i) => counts[i.type]).map(({ type, icon: Icon, color }) => (
        <span key={type} className="flex items-center gap-0.5">
          <Icon className={`w-3.5 h-3.5 ${color}`} />
          {counts[type]}
        </span>
      ))}
    </span>
  );
}

export const templateNetCost = (items: TemplateItem[]) =>
  items.reduce((sum, it) => sum + (typeof it.cost === 'number' ? it.cost : 0), 0);

/** Convierte una plantilla del API a datos listos para el formulario. */
export function applyTemplate(t: PackageTemplateSummary): AppliedTemplate {
  return {
    items: templateItemsToFormItems(t.items),
    totalPrice: t.totalPrice,
    notes: t.notes || '',
    itinerary: sanitizeItinerary(t.itinerary),
    priceDisplay: normalizePriceDisplay(t.priceDisplay),
  };
}

export function TemplateActions({
  items,
  totalPrice,
  notes,
  itinerary = null,
  priceDisplay,
  onApply,
  variant = 'buttons',
}: {
  items: BookingItemData[];
  totalPrice: number;
  notes: string;
  /** Itinerario actual del formulario: se guarda junto con la plantilla. */
  itinerary?: Itinerary | null;
  /** Modo de precio de la cotizacion: se guarda con la plantilla (en ventas no aplica). */
  priceDisplay?: PriceDisplay;
  onApply: (data: AppliedTemplate) => void;
  /** menu: un solo boton «Plantillas» con las dos opciones (menos ruido en el encabezado) */
  variant?: 'buttons' | 'menu';
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [templates, setTemplates] = useState<PackageTemplateSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveForm, setSaveForm] = useState({ name: '', description: '' });
  // Plantilla elegida que reemplazaria los servicios ya capturados (se confirma)
  const [replacing, setReplacing] = useState<PackageTemplateSummary | null>(null);

  useEffect(() => {
    if (!pickerOpen) return;
    setLoading(true);
    fetch('/api/templates')
      .then((r) => (r.ok ? r.json() : []))
      .then(setTemplates)
      .catch(() => setTemplates([]))
      .finally(() => setLoading(false));
  }, [pickerOpen]);

  const filtered = templates.filter((t) =>
    `${t.name} ${t.description || ''}`.toLowerCase().includes(search.trim().toLowerCase())
  );

  // Se puede guardar con servicios o con solo el itinerario
  const canSave = items.length > 0 || !isItineraryEmpty(itinerary);

  const handlePick = (t: PackageTemplateSummary, confirmed = false) => {
    if (items.length > 0 && !confirmed) return setReplacing(t);
    onApply(applyTemplate(t));
    setPickerOpen(false);
    toast.success(`Plantilla "${t.name}" aplicada. Ajusta lo que necesites.`);
  };

  const handleSave = async () => {
    if (!checkRequired()) return;
    if (!saveForm.name.trim()) {
      toast.error('Ponle un nombre a la plantilla');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...saveForm, totalPrice, notes, items, itinerary, ...(priceDisplay && { priceDisplay }) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success('Plantilla guardada');
      setSaveOpen(false);
      setSaveForm({ name: '', description: '' });
    } catch (err: any) {
      toast.error(err.message || 'Error al guardar la plantilla');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {variant === 'menu' ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" className="gap-1.5">
              <LayoutTemplate className="h-4 w-4" /> Plantillas <ChevronDown className="h-3.5 w-3.5 opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuItem onSelect={() => setPickerOpen(true)} className="items-start gap-2.5 py-2">
              <LayoutTemplate className="mt-0.5 h-4 w-4 text-blue-500" />
              <span>
                <span className="block font-medium">Usar una plantilla</span>
                <span className="block text-xs text-muted-foreground">Carga un paquete ya armado</span>
              </span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setSaveOpen(true)} disabled={!canSave} className="items-start gap-2.5 py-2">
              <BookmarkPlus className="mt-0.5 h-4 w-4 text-blue-500" />
              <span>
                <span className="block font-medium">Guardar como plantilla</span>
                <span className="block text-xs text-muted-foreground">{!canSave ? 'Primero agrega un servicio o el itinerario' : 'Para reutilizar este paquete'}</span>
              </span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
      <div className="grid grid-cols-2 sm:flex gap-2 w-full sm:w-auto">
        <Button type="button" variant="outline" size="sm" onClick={() => setPickerOpen(true)} className="gap-1.5 min-w-0">
          <LayoutTemplate className="w-4 h-4 shrink-0" />
          <span className="truncate">Usar plantilla</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setSaveOpen(true)}
          disabled={!canSave}
          title={!canSave ? 'Agrega al menos un servicio o el itinerario' : undefined}
          className="gap-1.5 min-w-0"
        >
          <BookmarkPlus className="w-4 h-4 shrink-0" />
          {/* En celular no cabe el texto largo */}
          <span className="truncate sm:hidden">Guardar plantilla</span>
          <span className="hidden sm:inline">Guardar como plantilla</span>
        </Button>
      </div>
      )}

      {/* Picker */}
      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <LayoutTemplate className="w-4 h-4 text-blue-500" />
              Usar plantilla
            </DialogTitle>
            <DialogDescription>
              Se cargan los servicios, el precio sugerido y las notas. Todo sigue siendo editable.
            </DialogDescription>
          </DialogHeader>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input placeholder="Buscar plantilla..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
          </div>
          <div className="space-y-2">
            {loading ? (
              <div className="flex justify-center py-8">
                <RowsSkeleton rows={3} />
              </div>
            ) : filtered.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">
                {templates.length === 0
                  ? 'Aún no hay plantillas. Arma un paquete y usa "Guardar como plantilla".'
                  : 'Sin resultados'}
              </p>
            ) : (
              filtered.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handlePick(t)}
                  className="w-full text-left rounded-lg border p-3 hover:border-blue-400 hover:bg-blue-50/50 dark:hover:bg-blue-950/20 transition-colors"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium truncate">{t.name}</p>
                      {t.description && <p className="text-xs text-muted-foreground line-clamp-2">{t.description}</p>}
                      <div className="mt-1.5"><TemplateItemsSummary items={t.items} /></div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Precio</p>
                      <p className="font-semibold text-sm">{formatCurrency(t.totalPrice)}</p>
                      <p className="text-[10px] text-muted-foreground">Neto {formatCurrency(templateNetCost(t.items))}</p>
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Save */}
      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <BookmarkPlus className="w-4 h-4 text-blue-500" />
              Guardar como plantilla
            </DialogTitle>
            <DialogDescription>
              Se guardan {items.length} servicio{items.length !== 1 ? 's' : ''}, el precio, las notas{!isItineraryEmpty(itinerary) ? ' y el itinerario' : ''}. No se
              guardan cliente, fechas ni pasajeros.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Nombre *</Label>
              <Input
                value={saveForm.name}
                onChange={(e) => setSaveForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="Ej: Cancún 4 noches todo incluido + vuelo"
              />
            </div>
            <div className="space-y-2">
              <Label>Descripción</Label>
              <Textarea
                value={saveForm.description}
                onChange={(e) => setSaveForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="Opcional"
                rows={2}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSaveOpen(false)} disabled={saving}>Cancelar</Button>
            <Button onClick={handleSave} disabled={saving} variant="gradient">
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Guardar plantilla
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!replacing} onOpenChange={(o) => !o && setReplacing(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reemplazar los servicios</AlertDialogTitle>
            <AlertDialogDescription>
              Se cambiarán los {items.length} servicio{items.length === 1 ? '' : 's'} que ya agregaste por los de <b>{replacing?.name}</b>. El cliente y las fechas del viaje se
              quedan igual.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const t = replacing;
                setReplacing(null);
                if (t) handlePick(t, true);
              }}
            >
              Reemplazar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
