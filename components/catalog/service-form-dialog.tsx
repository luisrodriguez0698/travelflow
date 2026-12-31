'use client';

import { useEffect, useState } from 'react';
import { ArrowLeftRight, Bus, Globe, Loader2, MapPin, Plane, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { TimeInput } from '@/components/ui/time-input';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { UnsavedCount, UnsavedMark, dirtyRing, useDirty } from '@/components/ui/unsaved';
import { useUnsavedGuard } from '@/hooks/use-unsaved-guard';
import { changedKeys } from '@/lib/dirty';

// Alta / edicion de un vuelo, tour o transporte del catalogo. El mismo formulario
// se usa en Catalogo → Servicios y, con "+ Nuevo", dentro de ventas y cotizaciones.

export type ServiceType = 'FLIGHT' | 'TOUR' | 'TRANSFER';
export type ServiceDirection = 'IDA' | 'REGRESO' | 'IDA_Y_VUELTA';

export interface CatalogServiceRecord {
  id: string;
  type: ServiceType;
  name: string;
  supplierId: string | null;
  supplier: { id: string; name: string; serviceType: string } | null;
  isInternational: boolean;
  cost: number;
  notes: string | null;
  origin: string | null;
  destination: string | null;
  direction: ServiceDirection | null;
  departureTime: string | null;
  arrivalTime: string | null;
  returnDepartureTime: string | null;
  returnArrivalTime: string | null;
  airline: string | null;
  flightNumber: string | null;
  flightClass: string | null;
  returnFlightNumber: string | null;
  transportType: string | null;
}

interface Supplier {
  id: string;
  name: string;
  serviceType: string;
}

export const SERVICE_TYPE_CONFIG: Record<ServiceType, { tab: string; singular: string; icon: typeof Plane; color: string; costLabel: string }> = {
  FLIGHT: { tab: 'Vuelos', singular: 'Vuelo', icon: Plane, color: 'text-cyan-500', costLabel: 'Costo neto del vuelo ($)' },
  TOUR: { tab: 'Tours', singular: 'Tour', icon: MapPin, color: 'text-amber-500', costLabel: 'Costo neto por persona ($)' },
  TRANSFER: { tab: 'Transporte', singular: 'Transporte', icon: Bus, color: 'text-emerald-500', costLabel: 'Costo neto por pasajero ($)' },
};

export const DIRECTION_LABELS: Record<ServiceDirection, string> = { IDA: 'Ida', REGRESO: 'Regreso', IDA_Y_VUELTA: 'Ida y Vuelta' };
export const CLASS_LABELS: Record<string, string> = { ECONOMICA: 'Económica', BUSINESS: 'Business', PRIMERA: 'Primera' };

const emptyForm = {
  name: '',
  supplierId: '',
  isInternational: false,
  cost: '',
  notes: '',
  origin: '',
  destination: '',
  direction: 'IDA' as ServiceDirection,
  departureTime: '',
  arrivalTime: '',
  returnDepartureTime: '',
  returnArrivalTime: '',
  airline: '',
  flightNumber: '',
  flightClass: 'ECONOMICA',
  returnFlightNumber: '',
  transportType: '',
};
type FormState = typeof emptyForm;

const fromService = (s: CatalogServiceRecord): FormState => ({
  name: s.name,
  supplierId: s.supplierId || '',
  isInternational: s.isInternational,
  cost: s.cost ? String(s.cost) : '',
  notes: s.notes || '',
  origin: s.origin || '',
  destination: s.destination || '',
  direction: s.direction || 'IDA',
  departureTime: s.departureTime || '',
  arrivalTime: s.arrivalTime || '',
  returnDepartureTime: s.returnDepartureTime || '',
  returnArrivalTime: s.returnArrivalTime || '',
  airline: s.airline || '',
  flightNumber: s.flightNumber || '',
  flightClass: s.flightClass || 'ECONOMICA',
  returnFlightNumber: s.returnFlightNumber || '',
  transportType: s.transportType || '',
});

// Proveedores: se cargan una vez y se reutilizan entre aperturas
let suppliersCache: Supplier[] | null = null;

export function ServiceFormDialog({
  open,
  onOpenChange,
  type,
  editing = null,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  type: ServiceType;
  /** Con esto el dialogo edita; sin esto, crea. */
  editing?: CatalogServiceRecord | null;
  onSaved: (service: CatalogServiceRecord) => void;
}) {
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [suppliers, setSuppliers] = useState<Supplier[]>(suppliersCache ?? []);
  const config = SERVICE_TYPE_CONFIG[type];
  const Icon = config.icon;
  const isRoundTrip = form.direction === 'IDA_Y_VUELTA';
  const set = (updates: Partial<FormState>) => setForm((prev) => ({ ...prev, ...updates }));
  // Como estaba al abrir: al editar, lo cambiado se marca en amarillo hasta guardar
  const [initial, setInitial] = useState<FormState>(emptyForm);
  const d = useDirty(editing ? initial : null, form);
  const supplierName = (id: string) => suppliers.find((s) => s.id === id)?.name ?? 'Sin proveedor';
  const mark = (k: keyof FormState) => ({
    show: d.is(k),
    before:
      k === 'supplierId'
        ? supplierName(initial.supplierId)
        : k === 'direction'
          ? DIRECTION_LABELS[initial.direction]
          : k === 'flightClass'
            ? (CLASS_LABELS[initial.flightClass] ?? initial.flightClass)
            : d.before(k),
  });
  const ring = (k: keyof FormState) => dirtyRing(d.is(k));
  const { guard, dialog: unsavedDialog } = useUnsavedGuard(open && !saving && changedKeys(initial, form).length > 0);

  useEffect(() => {
    if (!open) return;
    const start = editing ? fromService(editing) : emptyForm;
    setForm(start);
    setInitial(start);
    fetch('/api/suppliers?all=true')
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        suppliersCache = Array.isArray(data) ? data : data.data || [];
        setSuppliers(suppliersCache ?? []);
      })
      .catch(() => {});
  }, [open, editing]);

  const handleSave = async () => {
    if (type === 'TOUR' && !form.name.trim()) {
      toast.error('El nombre del tour es requerido');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(editing ? `/api/services/${editing.id}` : '/api/services', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, type, supplierId: form.supplierId || null, cost: parseFloat(form.cost) || 0 }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      toast.success(editing ? `${config.singular} actualizado` : `${config.singular} agregado al catálogo`);
      setInitial(form);
      onSaved(data as CatalogServiceRecord);
      onOpenChange(false);
    } catch (err) {
      toast.error((err as Error).message || 'Error al guardar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !saving && (o ? onOpenChange(o) : guard(() => onOpenChange(false)))}>
        <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Icon className={cn('h-4 w-4', config.color)} />
              {editing ? `Editar ${config.singular}` : `Nuevo ${config.singular}`}
            </DialogTitle>
            <DialogDescription>Estos datos se copiarán a la venta o cotización; ahí podrás ajustar el costo.</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            <div className="flex items-center justify-between rounded-lg border bg-muted/30 p-3">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-blue-500" />
                <Label className="flex items-center gap-1.5 text-sm font-medium">
                  Internacional <UnsavedMark {...mark('isInternational')} />
                </Label>
              </div>
              <Switch checked={form.isInternational} onCheckedChange={(v) => set({ isInternational: v })} />
            </div>

            <div className="space-y-1.5">
              <Label>
                {type === 'TOUR' ? 'Nombre del tour *' : 'Nombre'}
                {type !== 'TOUR' && <span className="ml-1 text-xs font-normal text-muted-foreground">(opcional — se genera con la ruta)</span>}
                <UnsavedMark {...mark('name')} className="ml-1.5" />
              </Label>
              <Input
                value={form.name}
                onChange={(e) => set({ name: e.target.value })}
                placeholder={type === 'FLIGHT' ? 'Ej: Aeroméxico CDMX → CUN' : type === 'TOUR' ? 'Ej: Chichén Itzá, Xcaret' : 'Ej: Traslado aeropuerto - hotel'}
                className={ring('name')}
              />
            </div>

            {type === 'FLIGHT' && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="flex items-center gap-1.5">
                    Aerolínea <UnsavedMark {...mark('airline')} />
                  </Label>
                  <Input value={form.airline} onChange={(e) => set({ airline: e.target.value })} placeholder="Ej: Aeroméxico" className={ring('airline')} />
                </div>
                <div className="space-y-1.5">
                  <Label className="flex items-center gap-1.5">
                    Clase <UnsavedMark {...mark('flightClass')} />
                  </Label>
                  <Select value={form.flightClass} onValueChange={(v) => set({ flightClass: v })}>
                    <SelectTrigger className={ring('flightClass')}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(CLASS_LABELS).map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}

            {type === 'TRANSFER' && (
              <div className="space-y-1.5">
                <Label className="flex items-center gap-1.5">
                  Tipo de unidad <UnsavedMark {...mark('transportType')} />
                </Label>
                <Input
                  value={form.transportType}
                  onChange={(e) => set({ transportType: e.target.value })}
                  placeholder="Ej: Sprinter, Bus, Combi, Sedán"
                  className={ring('transportType')}
                />
              </div>
            )}

            {type !== 'TOUR' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="flex items-center gap-1.5">
                      Origen <UnsavedMark {...mark('origin')} />
                    </Label>
                    <Input value={form.origin} onChange={(e) => set({ origin: e.target.value })} placeholder="Ej: CDMX" className={ring('origin')} />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="flex items-center gap-1.5">
                      Destino <UnsavedMark {...mark('destination')} />
                    </Label>
                    <Input
                      value={form.destination}
                      onChange={(e) => set({ destination: e.target.value })}
                      placeholder="Ej: CUN"
                      className={ring('destination')}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="flex items-center gap-1.5">
                      Dirección <UnsavedMark {...mark('direction')} />
                    </Label>
                    <Select value={form.direction} onValueChange={(v) => set({ direction: v as ServiceDirection })}>
                      <SelectTrigger className={ring('direction')}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(DIRECTION_LABELS).map(([value, label]) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {type === 'FLIGHT' && (
                    <div className="space-y-1.5">
                      <Label className="flex items-center gap-1.5">
                        No. vuelo <UnsavedMark {...mark('flightNumber')} />
                      </Label>
                      <Input
                        value={form.flightNumber}
                        onChange={(e) => set({ flightNumber: e.target.value })}
                        placeholder="Ej: AM123"
                        className={ring('flightNumber')}
                      />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="flex items-center gap-1.5">
                      Hora salida <UnsavedMark {...mark('departureTime')} />
                    </Label>
                    <TimeInput clearable value={form.departureTime} onChange={(v) => set({ departureTime: v })} className={ring('departureTime')} />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="flex items-center gap-1.5">
                      Hora llegada <UnsavedMark {...mark('arrivalTime')} />
                    </Label>
                    <TimeInput clearable value={form.arrivalTime} onChange={(v) => set({ arrivalTime: v })} className={ring('arrivalTime')} />
                  </div>
                </div>

                {isRoundTrip && (
                  <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
                    <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      <ArrowLeftRight className="h-3.5 w-3.5" /> Regreso
                    </p>
                    {type === 'FLIGHT' && (
                      <div className="space-y-1.5">
                        <Label className="flex items-center gap-1.5">
                          No. vuelo regreso <UnsavedMark {...mark('returnFlightNumber')} />
                        </Label>
                        <Input
                          value={form.returnFlightNumber}
                          onChange={(e) => set({ returnFlightNumber: e.target.value })}
                          placeholder="Ej: AM456"
                          className={ring('returnFlightNumber')}
                        />
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label className="flex items-center gap-1.5">
                          Hora salida <UnsavedMark {...mark('returnDepartureTime')} />
                        </Label>
                        <TimeInput
                          className={ring('returnDepartureTime')}
                          clearable
                          value={form.returnDepartureTime}
                          onChange={(v) => set({ returnDepartureTime: v })}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="flex items-center gap-1.5">
                          Hora llegada <UnsavedMark {...mark('returnArrivalTime')} />
                        </Label>
                        <TimeInput
                          className={ring('returnArrivalTime')}
                          clearable
                          value={form.returnArrivalTime}
                          onChange={(v) => set({ returnArrivalTime: v })}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                {config.costLabel} <UnsavedMark {...mark('cost')} />
              </Label>
              <Input type="number" min={0} value={form.cost} onChange={(e) => set({ cost: e.target.value })} placeholder="0" className={ring('cost')} />
            </div>

            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <Truck className="h-3.5 w-3.5" /> Proveedor
                <span className="text-xs font-normal text-muted-foreground">(opcional)</span>
                <UnsavedMark {...mark('supplierId')} />
              </Label>
              <Select value={form.supplierId || 'none'} onValueChange={(v) => set({ supplierId: v === 'none' ? '' : v })}>
                <SelectTrigger className={ring('supplierId')}>
                  <SelectValue placeholder="Sin proveedor" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sin proveedor</SelectItem>
                  {suppliers.map((sup) => (
                    <SelectItem key={sup.id} value={sup.id}>
                      {sup.name} ({sup.serviceType})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                Notas <UnsavedMark {...mark('notes')} />
              </Label>
              <Textarea
                value={form.notes}
                onChange={(e) => set({ notes: e.target.value })}
                placeholder="Detalles internos: equipaje, punto de encuentro, qué incluye..."
                rows={3}
                className={ring('notes')}
              />
            </div>
          </div>

          <DialogFooter className="mt-2 sm:items-center">
            <UnsavedCount count={d.count} className="self-center sm:mr-auto" />
            <Button variant="outline" onClick={() => guard(() => onOpenChange(false))} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={handleSave} disabled={saving} variant="gradient">
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editing ? 'Guardar cambios' : 'Agregar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {unsavedDialog}
    </>
  );
}
