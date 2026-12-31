'use client';

import { useState, useEffect, useMemo } from 'react';
import { hasSalePrice, itemSalePrice, marginLabel, saleTotalFromItems } from '@/lib/booking-pricing';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FormHint } from '@/components/form-hints';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DatePicker } from '@/components/ui/date-picker';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Switch } from '@/components/ui/switch';
import { Plus, Hotel, Plane, MapPin, Trash2, Pencil, Check, ChevronsUpDown, Truck, Bus, Globe, ArrowLeftRight, UserPlus, X, Hash, BookOpen, Undo2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useCan } from '@/hooks/use-can';
import { toast } from '@/lib/toast';
import { addDays, itemDateProblems, itemLabel, nightsBetween, toDate, type TripRange } from '@/lib/item-dates';
import { diffById } from '@/lib/dirty';
import { DestinationFormDialog } from '@/components/catalog/destination-form-dialog';
import { HotelFormDialog } from '@/components/catalog/hotel-form-dialog';
import { ServiceFormDialog } from '@/components/catalog/service-form-dialog';

// ─── Types ───────────────────────────────────────────

export interface RoomPassenger {
  name: string;
  type: 'ADULT' | 'MINOR';
  age?: number | null;
  isHolder: boolean;
}

export interface BookingItemData {
  id?: string;
  type: 'HOTEL' | 'FLIGHT' | 'TOUR' | 'TRANSFER' | 'OTHER';
  description?: string;
  cost: number;
  /** Precio de venta al cliente (null/undefined = sin precio por servicio) */
  salePrice?: number | null;
  sortOrder: number;
  isInternational?: boolean;
  // Hotel
  hotelId?: string;
  /** Solo en el formulario (no se guarda): nombre del hotel para la agenda del itinerario */
  hotelName?: string;
  roomType?: string;
  numAdults?: number;
  numChildren?: number;
  freeChildren?: number;
  pricePerNight?: number;
  numNights?: number;
  priceAdult?: number;
  priceChild?: number;
  pricePackage?: number;        // Precio por paquete (opcional)
  reservationNumber?: string;   // Número de reservación por habitación (solo ventas)
  checkIn?: Date | string | null;   // Entrada al hotel (dentro del viaje)
  checkOut?: Date | string | null;  // Salida del hotel
  plan?: string;
  passengers?: RoomPassenger[]; // Pasajeros por habitación
  // Destination (for HOTEL)
  destinationId?: string;
  // Flight
  airline?: string;
  flightNumber?: string;
  origin?: string;
  flightDestination?: string;
  departureTime?: Date | null;
  arrivalTime?: Date | null;
  flightClass?: string;
  direction?: 'IDA' | 'REGRESO' | 'IDA_Y_VUELTA';
  serviceDate?: Date | string | null;       // Fecha de ida (vuelo / transporte)
  returnServiceDate?: Date | string | null; // Fecha de regreso (ida y vuelta)
  // Return leg (IDA_Y_VUELTA)
  returnDepartureTime?: Date | null;
  returnArrivalTime?: Date | null;
  returnFlightNumber?: string;
  // Tour
  tourName?: string;
  tourDate?: Date | null;
  numPeople?: number;
  pricePerPerson?: number;
  // Transport (TRANSFER)
  transportType?: string;
  // Supplier (per item)
  supplierId?: string;
  supplierDeadline?: Date | null;
  // Catalog service (FLIGHT / TOUR / TRANSFER) the data was taken from
  serviceId?: string;
}

interface CatalogService {
  id: string;
  type: 'FLIGHT' | 'TOUR' | 'TRANSFER';
  name: string;
  supplierId: string | null;
  supplier: { id: string; name: string } | null;
  isInternational: boolean;
  cost: number;
  origin: string | null;
  destination: string | null;
  direction: 'IDA' | 'REGRESO' | 'IDA_Y_VUELTA' | null;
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

interface HotelOption {
  id: string;
  name: string;
  stars: number;
  diamonds: number;
  plan: string;
  roomType: string;
}

interface Season { id: string; name: string; color: string; }
interface Destination { id: string; name: string; description: string; season?: Season | null; }
interface Supplier { id: string; name: string; phone: string; serviceType: string; }

interface BookingItemsFormProps {
  items: BookingItemData[];
  onChange: (items: BookingItemData[]) => void;
  destinations: Destination[];
  suppliers: Supplier[];
  isSale?: boolean;
  /** Fecha de Salida y de Regreso del viaje: los servicios deben caer dentro. */
  tripStart?: Date | null;
  tripEnd?: Date | null;
  /** Servicios como estaban guardados (al editar): marca lo nuevo, lo modificado y lo quitado hasta guardar. */
  originalItems?: BookingItemData[] | null;
}

// Campos que no cuentan como cambio (orden y datos solo de pantalla)
export const ITEM_DIFF_IGNORE = ['sortOrder', 'hotelName'] as const;

const formatCurrency = (n: number) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n);

function formatTime(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  if (isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// ─── TimePicker Component (custom HH:MM — no native browser picker) ──

function TimePicker({
  value,
  onChange,
}: {
  value?: Date | null;
  onChange: (date: Date | null) => void;
}) {
  const toHH = (d?: Date | null) => (d && !isNaN(d.getTime()) ? String(d.getHours()).padStart(2, '0') : '');
  const toMM = (d?: Date | null) => (d && !isNaN(d.getTime()) ? String(d.getMinutes()).padStart(2, '0') : '');

  const [hh, setHh] = useState(toHH(value));
  const [mm, setMm] = useState(toMM(value));

  useEffect(() => {
    setHh(toHH(value));
    setMm(toMM(value));
  }, [value]);

  const commit = (newHh: string, newMm: string) => {
    const h = newHh.trim();
    const m = newMm.trim();
    if (!h && !m) { onChange(null); return; }
    const hNum = Math.min(23, Math.max(0, parseInt(h) || 0));
    const mNum = Math.min(59, Math.max(0, parseInt(m) || 0));
    const d = new Date();
    d.setHours(hNum, mNum, 0, 0);
    onChange(d);
  };

  const blurHh = (raw: string) => {
    const padded = raw.trim() ? String(Math.min(23, Math.max(0, parseInt(raw) || 0))).padStart(2, '0') : '';
    setHh(padded);
    commit(padded, mm);
  };

  const blurMm = (raw: string) => {
    const padded = raw.trim() ? String(Math.min(59, Math.max(0, parseInt(raw) || 0))).padStart(2, '0') : '';
    setMm(padded);
    commit(hh, padded);
  };

  return (
    <div className="flex items-center h-9 rounded-md border border-input bg-background px-2 text-sm ring-offset-background focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2">
      <input
        type="number"
        min={0}
        max={23}
        inputMode="numeric"
        onWheel={(e) => e.currentTarget.blur()}
        value={hh}
        placeholder="HH"
        onChange={(e) => { setHh(e.target.value); commit(e.target.value, mm); }}
        onBlur={(e) => blurHh(e.target.value)}
        className="w-8 text-center bg-transparent outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none placeholder:text-muted-foreground/50"
      />
      <span className="text-muted-foreground select-none">:</span>
      <input
        type="number"
        min={0}
        max={59}
        inputMode="numeric"
        onWheel={(e) => e.currentTarget.blur()}
        value={mm}
        placeholder="MM"
        onChange={(e) => { setMm(e.target.value); commit(hh, e.target.value); }}
        onBlur={(e) => blurMm(e.target.value)}
        className="w-8 text-center bg-transparent outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none placeholder:text-muted-foreground/50"
      />
    </div>
  );
}

// ─── Main Component ──────────────────────────────────

export function BookingItemsForm({ items, onChange, destinations: baseDestinations, suppliers, isSale = false, tripStart = null, tripEnd = null, originalItems = null }: BookingItemsFormProps) {
  const trip: TripRange = { start: tripStart, end: tripEnd };
  const diff = useMemo(() => diffById(originalItems, items, ITEM_DIFF_IGNORE), [originalItems, items]);
  // Destinos dados de alta aqui mismo (boton "+"): se suman a la lista sin recargar
  const [createdDestinations, setCreatedDestinations] = useState<Destination[]>([]);
  const destinations = useMemo(() => {
    const known = new Set(baseDestinations.map((d) => d.id));
    return [...baseDestinations, ...createdDestinations.filter((d) => !known.has(d.id))].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [baseDestinations, createdDestinations]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [draftItem, setDraftItem] = useState<BookingItemData | null>(null);

  const openAddModal = (type: BookingItemData['type']) => {
    const newItem: BookingItemData = { type, cost: 0, sortOrder: items.length };
    if (type === 'HOTEL') {
      Object.assign(newItem, { numAdults: 2, numChildren: 0, freeChildren: 0, pricePerNight: 0, numNights: 1, priceAdult: 0, priceChild: 0, pricePackage: 0, passengers: [] });
      // Fechas propuestas: las de la habitacion anterior (otra habitacion u otra opcion del mismo
      // viaje) o, si es la primera, desde la salida del viaje. Se cambian con un clic.
      const lastHotel = [...items].reverse().find((i) => i.type === 'HOTEL' && toDate(i.checkIn) && toDate(i.checkOut));
      const start = toDate(tripStart);
      if (lastHotel) {
        Object.assign(newItem, { checkIn: toDate(lastHotel.checkIn), checkOut: toDate(lastHotel.checkOut), numNights: lastHotel.numNights || 1 });
      } else if (start) {
        Object.assign(newItem, { checkIn: start, checkOut: addDays(start, 1), numNights: 1 });
      }
    } else if (type === 'FLIGHT') {
      Object.assign(newItem, { direction: 'IDA', flightClass: 'ECONOMICA', returnDepartureTime: null, returnArrivalTime: null, returnFlightNumber: '' });
    } else if (type === 'TOUR') {
      Object.assign(newItem, { numPeople: 1, pricePerPerson: 0 });
    } else if (type === 'TRANSFER') {
      Object.assign(newItem, { direction: 'IDA', numPeople: 1, pricePerPerson: 0, transportType: '', returnDepartureTime: null, returnArrivalTime: null });
    }
    setDraftItem(newItem);
    setEditingIndex(null);
    setModalOpen(true);
  };

  const openEditModal = (index: number) => {
    setDraftItem({ ...items[index] });
    setEditingIndex(index);
    setModalOpen(true);
  };

  const updateDraft = (updates: Partial<BookingItemData>) => {
    if (!draftItem) return;
    const merged = { ...draftItem, ...updates };
    // When switching away from IDA_Y_VUELTA, clear return fields
    if (updates.direction && updates.direction !== 'IDA_Y_VUELTA') {
      merged.returnDepartureTime = null;
      merged.returnArrivalTime = null;
      merged.returnFlightNumber = '';
      merged.returnServiceDate = null;
    }
    if (merged.type === 'HOTEL') {
      // Con fechas, las noches salen solas
      const nights = nightsBetween(merged.checkIn, merged.checkOut);
      if (nights !== null && nights > 0) merged.numNights = nights;
      const paidChildren = Math.max(0, (merged.numChildren || 0) - (merged.freeChildren || 0));
      merged.cost =
        (merged.pricePackage || 0) +
        (merged.pricePerNight || 0) * (merged.numNights || 0) +
        (merged.priceAdult || 0) * (merged.numAdults || 0) +
        (merged.priceChild || 0) * paidChildren;
    }
    if (merged.type === 'TOUR') {
      merged.cost = (merged.pricePerPerson || 0) * (merged.numPeople || 0);
    }
    if (merged.type === 'TRANSFER') {
      merged.cost = (merged.pricePerPerson || 0) * (merged.numPeople || 0);
    }
    setDraftItem(merged);
  };

  const handleConfirm = () => {
    if (!draftItem) return;
    // Fechas dentro del viaje (habitaciones: entrada y salida obligatorias)
    const [problem] = itemDateProblems(draftItem, trip);
    if (problem) {
      toast.error(problem);
      return;
    }
    // Servicio nuevo sin precio de venta: se vende a costo (ganancia $0) hasta que lo ajusten
    const confirmed = editingIndex === null && !hasSalePrice(draftItem) ? { ...draftItem, salePrice: draftItem.cost || 0 } : draftItem;
    if (editingIndex === null) {
      onChange([...items, confirmed]);
    } else {
      onChange(items.map((item, i) => (i === editingIndex ? confirmed : item)));
    }
    setModalOpen(false);
    setDraftItem(null);
  };

  const removeItem = (index: number) => {
    onChange(items.filter((_, i) => i !== index));
  };

  const totalCost = items.reduce((sum, item) => sum + (item.cost || 0), 0);
  const servicesTotal = saleTotalFromItems(items);

  return (
    <div className="space-y-3">
      {/* Add Service Buttons */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Agregar:</span>
        <Button type="button" variant="outline" size="sm" onClick={() => openAddModal('HOTEL')} className="gap-1.5 h-8">
          <Hotel className="w-3.5 h-3.5" />Habitación
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => openAddModal('FLIGHT')} className="gap-1.5 h-8">
          <Plane className="w-3.5 h-3.5" />Vuelo
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => openAddModal('TOUR')} className="gap-1.5 h-8">
          <MapPin className="w-3.5 h-3.5" />Tour
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => openAddModal('TRANSFER')} className="gap-1.5 h-8">
          <Bus className="w-3.5 h-3.5" />Transporte
        </Button>
      </div>

      {/* Empty state */}
      {items.length === 0 && (
        <div className="rounded-lg border border-dashed p-6 text-center">
          <div className="flex justify-center gap-4 mb-2.5 text-muted-foreground/30">
            <Hotel className="w-5 h-5" />
            <Plane className="w-5 h-5" />
            <MapPin className="w-5 h-5" />
            <Bus className="w-5 h-5" />
          </div>
          <p className="text-sm text-muted-foreground">Sin servicios agregados</p>
          <p className="text-xs text-muted-foreground/70 mt-0.5">Usa los botones para agregar hospedaje, vuelos, tours o transporte</p>
        </div>
      )}

      {/* Items list */}
      {items.length > 0 && (
        <div className="space-y-2">
          {items.map((item, index) => (
            <ItemCard
              key={index}
              item={item}
              destinations={destinations}
              suppliers={suppliers}
              trip={trip}
              change={diff.added.has(index) ? 'new' : diff.modified.has(index) ? 'modified' : undefined}
              onEdit={() => openEditModal(index)}
              onDelete={() => removeItem(index)}
            />
          ))}
        </div>
      )}

      {/* Servicios guardados que se quitaron: se eliminan hasta guardar (se pueden recuperar) */}
      {diff.removed.length > 0 && (
        <div className="space-y-1.5 rounded-lg border border-dashed border-amber-300 bg-amber-50/60 p-3 dark:border-amber-500/40 dark:bg-amber-500/10">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
            <Trash2 className="h-3.5 w-3.5" />
            Se eliminará{diff.removed.length === 1 ? '' : 'n'} al guardar
          </p>
          {diff.removed.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 truncate text-muted-foreground line-through">{itemLabel(r)}</span>
              <Button type="button" variant="ghost" size="sm" className="h-7 shrink-0 gap-1 px-2 text-xs" onClick={() => onChange([...items, r])}>
                <Undo2 className="h-3.5 w-3.5" /> Deshacer
              </Button>
            </div>
          ))}
        </div>
      )}

      {/* Total */}
      {items.length > 0 && (
        <div className="rounded-lg bg-muted/50 p-3 mt-1 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-muted-foreground">Costo neto total</span>
            <span className="font-semibold text-lg">{formatCurrency(totalCost)}</span>
          </div>
          {servicesTotal !== null && (
            <>
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Venta total</span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">{formatCurrency(servicesTotal)}</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Ganancia total</span>
                <span className={cn('font-semibold', servicesTotal - totalCost < 0 ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400')}>
                  {formatCurrency(servicesTotal - totalCost)}
                  {marginLabel(servicesTotal - totalCost, totalCost)}
                </span>
              </div>
            </>
          )}
        </div>
      )}

      {/* ─── Modal ─── */}
      <Dialog open={modalOpen} onOpenChange={(open) => { if (!open) { setModalOpen(false); setDraftItem(null); } }}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {draftItem?.type === 'HOTEL' && (
                <><Hotel className="w-4 h-4 text-blue-500" />{editingIndex === null ? 'Agregar habitación' : 'Editar habitación'}</>
              )}
              {draftItem?.type === 'FLIGHT' && (
                <><Plane className="w-4 h-4 text-cyan-500" />{editingIndex === null ? 'Agregar vuelo' : 'Editar vuelo'}</>
              )}
              {draftItem?.type === 'TOUR' && (
                <><MapPin className="w-4 h-4 text-amber-500" />{editingIndex === null ? 'Agregar tour' : 'Editar tour'}</>
              )}
              {draftItem?.type === 'TRANSFER' && (
                <><Bus className="w-4 h-4 text-emerald-500" />{editingIndex === null ? 'Agregar transporte' : 'Editar transporte'}</>
              )}
            </DialogTitle>
          </DialogHeader>

          {draftItem && (
            <div className="space-y-4 py-1">
              {draftItem.type === 'HOTEL' && (
                <HotelForm
                  item={draftItem}
                  destinations={destinations}
                  onDestinationCreated={(d) => setCreatedDestinations((prev) => [...prev, d])}
                  trip={trip}
                  otherHotels={items.filter((it, i) => it.type === 'HOTEL' && i !== editingIndex)}
                  suppliers={suppliers}
                  onChange={updateDraft}
                  isSale={isSale}
                />
              )}
              {draftItem.type === 'FLIGHT' && (
                <FlightForm item={draftItem} suppliers={suppliers} onChange={updateDraft} trip={trip} />
              )}
              {draftItem.type === 'TOUR' && (
                <TourForm item={draftItem} suppliers={suppliers} onChange={updateDraft} trip={trip} />
              )}
              {draftItem.type === 'TRANSFER' && (
                <TransportForm item={draftItem} suppliers={suppliers} onChange={updateDraft} trip={trip} />
              )}
              <SalePriceSection item={draftItem} isNew={editingIndex === null} onChange={updateDraft} />
            </div>
          )}

          {/* Pie fijo: el total del servicio siempre a la vista mientras se captura.
              -bottom-6 tapa el relleno inferior del dialogo para que el contenido no se asome por debajo */}
          <div className="sticky -bottom-6 z-10 -mx-4 -mb-6 mt-2 border-t bg-card px-4 pb-6 pt-3 shadow-[0_-8px_16px_-12px_rgba(0,0,0,0.25)] md:-mx-6 md:px-6">
            {draftItem && <DraftTotals item={draftItem} isNew={editingIndex === null} />}
            <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => { setModalOpen(false); setDraftItem(null); }}>
                Cancelar
              </Button>
              <Button onClick={handleConfirm} className="sm:min-w-[9rem]">
                <Check className="mr-1.5 h-4 w-4" />
                {editingIndex === null ? 'Agregar al paquete' : 'Guardar cambios'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─── Internacional Toggle (shared) ───────────────────

function InternacionalToggle({
  value,
  onChange,
}: {
  value?: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between rounded-lg border p-3 bg-muted/30">
      <div className="flex items-center gap-2">
        <Globe className="w-4 h-4 text-blue-500" />
        <div className="space-y-0.5">
          <Label className="text-sm font-medium">Internacional</Label>
          <p className="text-xs text-muted-foreground">Marcar si este servicio es internacional</p>
        </div>
      </div>
      <Switch checked={!!value} onCheckedChange={onChange} />
    </div>
  );
}

// ─── Supplier Section (shared by all forms) ──────────

function SupplierSection({
  item,
  suppliers,
  onChange,
}: {
  item: BookingItemData;
  suppliers: Supplier[];
  onChange: (updates: Partial<BookingItemData>) => void;
}) {
  const [supplierOpen, setSupplierOpen] = useState(false);
  const selectedSupplier = suppliers.find((s) => s.id === item.supplierId);

  return (
    <div className="space-y-3 pt-3 border-t">
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
        <Truck className="w-3.5 h-3.5" /> Proveedor
      </p>
      <div className="space-y-1.5">
        <Label className="flex items-center gap-1.5">Proveedor <FormHint k="supplier" /></Label>
        <Popover open={supplierOpen} onOpenChange={setSupplierOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" role="combobox" className="w-full justify-between font-normal">
              {selectedSupplier ? `${selectedSupplier.name} (${selectedSupplier.serviceType})` : 'Sin proveedor'}
              <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
            <Command>
              <CommandInput placeholder="Buscar proveedor..." />
              <CommandList>
                <CommandEmpty>No se encontraron proveedores.</CommandEmpty>
                <CommandGroup>
                  <CommandItem value="__none__" onSelect={() => { onChange({ supplierId: undefined, supplierDeadline: null }); setSupplierOpen(false); }}>
                    <Check className={cn('mr-2 h-4 w-4', !item.supplierId ? 'opacity-100' : 'opacity-0')} />
                    Sin proveedor
                  </CommandItem>
                  {suppliers.map((s) => (
                    <CommandItem
                      key={s.id}
                      value={`${s.name} ${s.serviceType}`}
                      onSelect={() => { onChange({ supplierId: s.id }); setSupplierOpen(false); }}
                    >
                      <Check className={cn('mr-2 h-4 w-4', item.supplierId === s.id ? 'opacity-100' : 'opacity-0')} />
                      {s.name} ({s.serviceType})
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </div>
      {item.supplierId && (
        <div className="space-y-1.5">
          <Label className="flex items-center gap-1.5">Fecha límite del proveedor <FormHint k="supplierDeadline" /></Label>
          <DatePicker
            value={item.supplierDeadline || undefined}
            onChange={(date) => onChange({ supplierDeadline: date || null })}
          />
        </div>
      )}
    </div>
  );
}

// ─── Catalog Picker (FLIGHT / TOUR / TRANSFER) ───────

const CATALOG_LABELS: Record<CatalogService['type'], { plural: string; placeholder: string; add: string }> = {
  FLIGHT: { plural: 'vuelos', placeholder: 'Buscar vuelo...', add: 'Nuevo vuelo en el catálogo' },
  TOUR: { plural: 'tours', placeholder: 'Buscar tour...', add: 'Nuevo tour en el catálogo' },
  TRANSFER: { plural: 'transportes', placeholder: 'Buscar transporte...', add: 'Nuevo transporte en el catálogo' },
};

/** "HH:MM" del catalogo -> Date (el TimePicker solo usa horas y minutos). */
function hhmmToDate(value: string | null): Date | null {
  if (!value) return null;
  const [h, m] = value.split(':').map(Number);
  if (isNaN(h) || isNaN(m)) return null;
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d;
}

/** Copia los datos del servicio al item; el costo queda editable despues. */
function serviceToItem(s: CatalogService): Partial<BookingItemData> {
  const common: Partial<BookingItemData> = {
    serviceId: s.id,
    isInternational: s.isInternational,
    supplierId: s.supplierId || undefined,
  };
  if (s.type === 'TOUR') {
    return { ...common, tourName: s.name, pricePerPerson: s.cost };
  }
  const route: Partial<BookingItemData> = {
    origin: s.origin || '',
    flightDestination: s.destination || '',
    direction: s.direction || 'IDA',
    departureTime: hhmmToDate(s.departureTime),
    arrivalTime: hhmmToDate(s.arrivalTime),
    returnDepartureTime: hhmmToDate(s.returnDepartureTime),
    returnArrivalTime: hhmmToDate(s.returnArrivalTime),
  };
  if (s.type === 'FLIGHT') {
    return {
      ...common,
      ...route,
      airline: s.airline || '',
      flightNumber: s.flightNumber || '',
      flightClass: s.flightClass || 'ECONOMICA',
      returnFlightNumber: s.returnFlightNumber || '',
      cost: s.cost,
    };
  }
  return { ...common, ...route, transportType: s.transportType || '', pricePerPerson: s.cost };
}

/** Boton "+" junto a un selector: da de alta en el catalogo sin salir de la venta / cotizacion. */
function QuickAddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button type="button" variant="outline" size="icon" className="shrink-0" onClick={onClick} title={label} aria-label={label}>
      <Plus className="h-4 w-4" />
    </Button>
  );
}

function CatalogPicker({
  type,
  item,
  onChange,
}: {
  type: CatalogService['type'];
  item: BookingItemData;
  onChange: (updates: Partial<BookingItemData>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [services, setServices] = useState<CatalogService[]>([]);
  const [loading, setLoading] = useState(true);
  const labels = CATALOG_LABELS[type];
  const canCreateCatalog = useCan()('destinos', 'create');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/services?type=${type}`)
      .then((r) => (r.ok ? r.json() : []))
      .then(setServices)
      .catch(() => setServices([]))
      .finally(() => setLoading(false));
  }, [type]);

  const selected = services.find((s) => s.id === item.serviceId);

  const serviceDetail = (s: CatalogService) =>
    [
      s.type === 'FLIGHT' && s.flightNumber,
      s.type !== 'TOUR' && (s.origin || s.destination) && `${s.origin || '?'} → ${s.destination || '?'}`,
      s.supplier?.name,
      formatCurrency(s.cost) + (s.type === 'FLIGHT' ? '' : ' / persona'),
    ]
      .filter(Boolean)
      .join(' · ');

  return (
    <div className="space-y-1.5 rounded-lg border border-dashed p-3 bg-muted/20">
      <Label className="flex items-center gap-1.5">
        <BookOpen className="w-3.5 h-3.5 text-muted-foreground" />
        Del catálogo
        <span className="text-xs font-normal text-muted-foreground">(opcional — llena los datos)</span>
      </Label>
      {loading ? (
        <p className="text-xs text-muted-foreground">Cargando {labels.plural}...</p>
      ) : services.length === 0 ? (
        <div className="flex items-center gap-2">
          <p className="flex-1 text-xs text-muted-foreground">
            Aún no hay {labels.plural} en el catálogo. {canCreateCatalog ? 'Captúralo abajo o agrégalo con el botón +.' : 'Captúralo abajo.'}
          </p>
          {canCreateCatalog && <QuickAddButton label={labels.add} onClick={() => setCreating(true)} />}
        </div>
      ) : (
        <div className="flex gap-2">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" role="combobox" className="min-w-0 flex-1 justify-between font-normal">
              <span className="truncate">{selected ? selected.name : 'Captura manual'}</span>
              <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
            <Command>
              <CommandInput placeholder={labels.placeholder} />
              <CommandList>
                <CommandEmpty>No se encontraron {labels.plural}.</CommandEmpty>
                <CommandGroup>
                  <CommandItem
                    value="__none__"
                    onSelect={() => { onChange({ serviceId: undefined }); setOpen(false); }}
                  >
                    <Check className={cn('mr-2 h-4 w-4', !item.serviceId ? 'opacity-100' : 'opacity-0')} />
                    Captura manual
                  </CommandItem>
                  {services.map((s) => (
                    <CommandItem
                      key={s.id}
                      value={`${s.name} ${s.airline || ''} ${s.origin || ''} ${s.destination || ''} ${s.supplier?.name || ''}`}
                      onSelect={() => { onChange(serviceToItem(s)); setOpen(false); }}
                    >
                      <Check className={cn('mr-2 h-4 w-4 shrink-0', item.serviceId === s.id ? 'opacity-100' : 'opacity-0')} />
                      <div className="flex flex-col min-w-0">
                        <span className="truncate">{s.name}</span>
                        <span className="text-xs text-muted-foreground truncate">{serviceDetail(s)}</span>
                      </div>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
        {canCreateCatalog && <QuickAddButton label={labels.add} onClick={() => setCreating(true)} />}
        </div>
      )}
      {canCreateCatalog && (
        <ServiceFormDialog
          open={creating}
          onOpenChange={setCreating}
          type={type}
          onSaved={(s) => {
            // Aparece en la lista y llena el servicio que se esta capturando
            setServices((prev) => [...prev, s].sort((a, b) => a.name.localeCompare(b.name, 'es')));
            onChange(serviceToItem(s));
          }}
        />
      )}
    </div>
  );
}

// ─── Item Card (compact summary) ─────────────────────

function ItemCard({
  item,
  destinations,
  suppliers,
  trip,
  change,
  onEdit,
  onDelete,
}: {
  item: BookingItemData;
  destinations: Destination[];
  suppliers: Supplier[];
  trip: TripRange;
  /** Agregado o modificado sin guardar (al editar una venta / cotizacion). */
  change?: 'new' | 'modified';
  onEdit: () => void;
  onDelete: () => void;
}) {
  // Si se movieron las fechas del viaje, el servicio que quedo fuera se marca en rojo
  const dateProblems = itemDateProblems(item, trip);
  const routeDate = (value: Date | string | null | undefined) => (toDate(value) ? `${shortDate(value)} · ` : '');
  const selectedDestination = destinations.find((d) => d.id === item.destinationId);
  const selectedSupplier = suppliers.find((s) => s.id === item.supplierId);

  const borderColor = {
    HOTEL: 'border-l-blue-400',
    FLIGHT: 'border-l-cyan-400',
    TOUR: 'border-l-amber-400',
    TRANSFER: 'border-l-emerald-400',
    OTHER: 'border-l-gray-400',
  }[item.type] ?? 'border-l-gray-400';

  const iconColor = {
    HOTEL: 'text-blue-500',
    FLIGHT: 'text-cyan-500',
    TOUR: 'text-amber-500',
    TRANSFER: 'text-emerald-500',
    OTHER: 'text-muted-foreground',
  }[item.type] ?? 'text-muted-foreground';

  const directionLabel = item.direction === 'IDA' ? 'Ida' : item.direction === 'REGRESO' ? 'Regreso' : 'Ida y Vuelta';

  return (
    <div
      className={cn(
        'relative flex items-start gap-3 rounded-lg border border-l-4 bg-card p-3',
        borderColor,
        change && 'ring-2 ring-amber-400 ring-offset-1 ring-offset-background',
        dateProblems.length > 0 && 'border-red-400 bg-red-50/40 dark:border-red-500/60 dark:bg-red-950/20'
      )}
    >
      {change && (
        <span className="absolute -top-2 right-3 rounded-md bg-amber-400 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-amber-950 shadow-sm">
          {change === 'new' ? 'Nuevo' : 'Modificado'} · sin guardar
        </span>
      )}
      {/* Icon */}
      <div className={cn('mt-0.5 shrink-0', iconColor)}>
        {item.type === 'HOTEL' && <Hotel className="w-4 h-4" />}
        {item.type === 'FLIGHT' && <Plane className="w-4 h-4" />}
        {item.type === 'TOUR' && <MapPin className="w-4 h-4" />}
        {item.type === 'TRANSFER' && <Bus className="w-4 h-4" />}
      </div>

      {/* Summary */}
      <div className="flex-1 min-w-0 space-y-0.5">
        {item.type === 'HOTEL' && (
          <>
            <p className="text-sm font-medium leading-tight truncate flex items-center gap-1.5">
              {item.roomType || 'Habitación'}
              {item.isInternational && (
                <span className="inline-flex items-center gap-0.5 text-xs bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 rounded px-1.5 py-0.5 font-medium">
                  <Globe className="w-2.5 h-2.5" />Internacional
                </span>
              )}
            </p>
            {selectedDestination && (
              <p className="text-xs text-muted-foreground">{selectedDestination.name}</p>
            )}
            {(item.roomType || item.plan) && (
              <p className="text-xs text-muted-foreground">
                {[item.roomType, item.plan].filter(Boolean).join(' · ')}
              </p>
            )}
            {toDate(item.checkIn) && toDate(item.checkOut) && (
              <p className="text-xs font-medium text-foreground/80">
                {shortDate(item.checkIn)} → {shortDate(item.checkOut)}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {item.numNights || 0} noche{(item.numNights || 0) !== 1 ? 's' : ''} · {item.numAdults || 0} adulto{(item.numAdults || 0) !== 1 ? 's' : ''}
              {(item.numChildren || 0) > 0 && ` · ${item.numChildren} menor${(item.numChildren || 0) !== 1 ? 'es' : ''}`}
            </p>
          </>
        )}
        {item.type === 'FLIGHT' && (
          <>
            <p className="text-sm font-medium leading-tight flex items-center gap-1.5">
              {item.airline || 'Aerolínea'}{item.flightNumber ? ` · ${item.flightNumber}` : ''}
              {item.isInternational && (
                <span className="inline-flex items-center gap-0.5 text-xs bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 rounded px-1.5 py-0.5 font-medium">
                  <Globe className="w-2.5 h-2.5" />Internacional
                </span>
              )}
            </p>
            <p className="text-xs text-muted-foreground">
              {item.origin || '?'} → {item.flightDestination || '?'}
            </p>
            <p className="text-xs text-muted-foreground flex items-center gap-1">
              {item.direction === 'IDA_Y_VUELTA' && <ArrowLeftRight className="w-3 h-3" />}
              {directionLabel} · {item.flightClass || 'Economica'}
            </p>
            {(item.departureTime || toDate(item.serviceDate)) && (
              <p className="text-xs text-muted-foreground">
                Salida: {routeDate(item.serviceDate)}
                {item.departureTime && formatTime(item.departureTime)}
                {item.arrivalTime && ` → Llegada: ${formatTime(item.arrivalTime)}`}
              </p>
            )}
            {item.direction === 'IDA_Y_VUELTA' && (item.returnDepartureTime || toDate(item.returnServiceDate)) && (
              <p className="text-xs text-muted-foreground">
                Regreso: {routeDate(item.returnServiceDate)}
                {item.returnDepartureTime && formatTime(item.returnDepartureTime)}
                {item.returnArrivalTime && ` → ${formatTime(item.returnArrivalTime)}`}
              </p>
            )}
          </>
        )}
        {item.type === 'TOUR' && (
          <>
            <p className="text-sm font-medium leading-tight flex items-center gap-1.5">
              {item.tourName || 'Tour'}
              {item.isInternational && (
                <span className="inline-flex items-center gap-0.5 text-xs bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 rounded px-1.5 py-0.5 font-medium">
                  <Globe className="w-2.5 h-2.5" />Internacional
                </span>
              )}
            </p>
            <p className="text-xs text-muted-foreground">
              {item.numPeople || 0} persona{(item.numPeople || 0) !== 1 ? 's' : ''} × {formatCurrency(item.pricePerPerson || 0)}
            </p>
            {item.tourDate && (
              <p className="text-xs text-muted-foreground">
                {new Date(item.tourDate).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}
              </p>
            )}
          </>
        )}
        {item.type === 'TRANSFER' && (
          <>
            <p className="text-sm font-medium leading-tight flex items-center gap-1.5">
              {item.transportType || 'Transporte'}
              {item.isInternational && (
                <span className="inline-flex items-center gap-0.5 text-xs bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 rounded px-1.5 py-0.5 font-medium">
                  <Globe className="w-2.5 h-2.5" />Internacional
                </span>
              )}
            </p>
            {(item.origin || item.flightDestination) && (
              <p className="text-xs text-muted-foreground">
                {item.origin || '?'} → {item.flightDestination || '?'}
              </p>
            )}
            <p className="text-xs text-muted-foreground flex items-center gap-1">
              {item.direction === 'IDA_Y_VUELTA' && <ArrowLeftRight className="w-3 h-3" />}
              {directionLabel} · {item.numPeople || 0} pasajero{(item.numPeople || 0) !== 1 ? 's' : ''}
            </p>
            {(item.departureTime || toDate(item.serviceDate)) && (
              <p className="text-xs text-muted-foreground">
                Salida: {routeDate(item.serviceDate)}
                {item.departureTime && formatTime(item.departureTime)}
                {item.arrivalTime && ` → Llegada: ${formatTime(item.arrivalTime)}`}
              </p>
            )}
            {item.direction === 'IDA_Y_VUELTA' && (item.returnDepartureTime || toDate(item.returnServiceDate)) && (
              <p className="text-xs text-muted-foreground">
                Regreso: {routeDate(item.returnServiceDate)}
                {item.returnDepartureTime && formatTime(item.returnDepartureTime)}
                {item.returnArrivalTime && ` → ${formatTime(item.returnArrivalTime)}`}
              </p>
            )}
          </>
        )}
        {selectedSupplier && (
          <p className="text-xs text-muted-foreground/80 flex items-center gap-1 mt-0.5">
            <Truck className="w-3 h-3" /> {selectedSupplier.name}
          </p>
        )}
        {dateProblems.length > 0 && (
          <p className="mt-1 text-xs font-medium text-red-600 dark:text-red-400">⚠ {dateProblems[0]}. Edítalo para corregirlo.</p>
        )}
      </div>

      {/* Cost + Actions */}
      <div className="flex flex-col items-end gap-1.5 shrink-0">
        {hasSalePrice(item) ? (
          <div className="text-right leading-tight">
            <p className="text-sm font-semibold">{formatCurrency(itemSalePrice(item))}</p>
            <p className="text-[11px] text-muted-foreground">Costo {formatCurrency(item.cost || 0)}</p>
            <p className={cn('text-[11px] font-medium', itemSalePrice(item) - (item.cost || 0) < 0 ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400')}>
              Gana {formatCurrency(itemSalePrice(item) - (item.cost || 0))}
              {marginLabel(itemSalePrice(item) - (item.cost || 0), item.cost || 0)}
            </p>
          </div>
        ) : (
          <span className="text-sm font-semibold" title="Costo neto (sin precio de venta)">{formatCurrency(item.cost || 0)}</span>
        )}
        <div className="flex gap-0.5">
          <Button
            type="button" variant="ghost" size="icon"
            className="h-7 w-7 text-muted-foreground hover:text-foreground"
            onClick={onEdit}
          >
            <Pencil className="w-3.5 h-3.5" />
          </Button>
          <Button
            type="button" variant="ghost" size="icon"
            className="h-7 w-7 text-red-400 hover:text-red-600"
            onClick={onDelete}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}

// ─── Hotel Form (inside modal) ────────────────────────

type HotelPricingMode = 'noche' | 'persona' | 'total' | 'combinado';

const HOTEL_PRICING_MODES: { id: HotelPricingMode; label: string; hint: string }[] = [
  { id: 'noche', label: 'Por noche', hint: 'precio × noches' },
  { id: 'persona', label: 'Por persona', hint: 'adultos y menores' },
  { id: 'total', label: 'Precio total', hint: 'un solo monto' },
  { id: 'combinado', label: 'Combinado', hint: 'varios conceptos' },
];

/** Modo segun lo que ya trae el servicio (al editar uno guardado). */
function detectHotelPricingMode(item: BookingItemData): HotelPricingMode {
  const night = (item.pricePerNight || 0) > 0;
  const person = (item.priceAdult || 0) > 0 || (item.priceChild || 0) > 0;
  const total = (item.pricePackage || 0) > 0;
  const used = [night, person, total].filter(Boolean).length;
  if (used > 1) return 'combinado';
  if (person) return 'persona';
  if (total) return 'total';
  return 'noche';
}

/** Con fechas de viaje (o si la habitacion ya trae fechas) se capturan entrada y salida en vez de noches. */
const usesStayDates = (item: BookingItemData, trip: TripRange) => !!toDate(trip.start) || !!toDate(item.checkIn) || !!toDate(item.checkOut);

const shortDate = (value: Date | string | null | undefined) =>
  toDate(value)?.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' }) ?? '';

function HotelStayDates({
  item,
  trip,
  otherHotels,
  onChange,
}: {
  item: BookingItemData;
  trip: TripRange;
  otherHotels: BookingItemData[];
  onChange: (updates: Partial<BookingItemData>) => void;
}) {
  if (!usesStayDates(item, trip)) return null;
  const start = toDate(trip.start);
  const end = toDate(trip.end);
  const checkIn = toDate(item.checkIn);
  const checkOut = toDate(item.checkOut);
  const nights = nightsBetween(checkIn, checkOut);

  // Al mover la entrada se conservan las noches (sin pasarse del regreso)
  const changeCheckIn = (d: Date | undefined) => {
    if (!d) return onChange({ checkIn: null });
    const keep = nights && nights > 0 ? nights : 1;
    let out = checkOut && nightsBetween(d, checkOut)! > 0 ? checkOut : addDays(d, keep);
    if (end && nightsBetween(out, end)! < 0) out = end;
    onChange({ checkIn: d, checkOut: out });
  };

  // Atajos con la habitacion anterior que ya tiene fechas
  const prev = [...otherHotels].reverse().find((h) => toDate(h.checkIn) && toDate(h.checkOut));
  const prevIn = toDate(prev?.checkIn);
  const prevOut = toDate(prev?.checkOut);
  const sameAsPrev = prevIn && prevOut && nightsBetween(prevIn, checkIn) === 0 && nightsBetween(prevOut, checkOut) === 0;
  const afterPrev = prevOut && nightsBetween(prevOut, checkIn) === 0;
  const followPrev = () => {
    if (!prevOut) return;
    const keep = nights && nights > 0 ? nights : 1;
    let out = addDays(prevOut, keep);
    if (end && nightsBetween(out, end)! < 0) out = end;
    onChange({ checkIn: prevOut, checkOut: out });
  };

  return (
    <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label>Entrada *</Label>
          <DatePicker
            value={checkIn}
            onChange={changeCheckIn}
            minDate={start}
            maxDate={end ? addDays(end, -1) : null}
            clearable={false}
            compact
            placeholder="Entrada"
            aria-label="Fecha de entrada"
          />
        </div>
        <div className="space-y-1.5">
          <Label>Salida *</Label>
          <DatePicker
            value={checkOut}
            onChange={(d) => onChange({ checkOut: d ?? null })}
            minDate={checkIn ? addDays(checkIn, 1) : start ? addDays(start, 1) : null}
            maxDate={end}
            clearable={false}
            compact
            placeholder="Salida"
            aria-label="Fecha de salida"
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        {nights && nights > 0
          ? `${nights} noche${nights !== 1 ? 's' : ''}: ${shortDate(checkIn)} → ${shortDate(checkOut)}`
          : 'Elige la entrada y la salida.'}
        {start && (
          <span className="block">
            Viaje: {shortDate(start)}
            {end ? ` → ${shortDate(end)}` : ''}
          </span>
        )}
      </p>
      {prev && (!sameAsPrev || !afterPrev) && (
        <div className="flex flex-wrap gap-1.5">
          {!sameAsPrev && (
            <button
              type="button"
              onClick={() => onChange({ checkIn: prevIn, checkOut: prevOut })}
              className="rounded-full border bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Mismas fechas que la anterior
            </button>
          )}
          {!afterPrev && (
            <button
              type="button"
              onClick={followPrev}
              className="rounded-full border bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Después de la anterior (desde {shortDate(prevOut)})
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function HotelForm({
  item,
  destinations,
  onDestinationCreated,
  trip,
  otherHotels,
  suppliers,
  onChange,
  isSale = false,
}: {
  item: BookingItemData;
  destinations: Destination[];
  onDestinationCreated: (destination: Destination) => void;
  trip: TripRange;
  /** Las demas habitaciones del viaje (para "mismas fechas" / "despues de la anterior"). */
  otherHotels: BookingItemData[];
  suppliers: Supplier[];
  onChange: (updates: Partial<BookingItemData>) => void;
  isSale?: boolean;
}) {
  const [newPassengerName, setNewPassengerName] = useState('');
  const [newPassengerType, setNewPassengerType] = useState<'ADULT' | 'MINOR'>('ADULT');
  const [newPassengerAge, setNewPassengerAge] = useState('');

  const passengers = item.passengers || [];

  const addPassenger = () => {
    if (!newPassengerName.trim()) return;
    const newP: RoomPassenger = {
      name: newPassengerName.trim(),
      type: newPassengerType,
      age: newPassengerType === 'MINOR' ? (parseInt(newPassengerAge) || null) : null,
      isHolder: passengers.length === 0,
    };
    onChange({ passengers: [...passengers, newP] });
    setNewPassengerName('');
    setNewPassengerAge('');
  };

  const removePassenger = (idx: number) => {
    const updated = passengers.filter((_, i) => i !== idx);
    // Re-assign isHolder to first
    if (updated.length > 0 && !updated.some(p => p.isHolder)) updated[0].isHolder = true;
    onChange({ passengers: updated });
  };
  // Como cobra el hotel: solo cambia que campos se ven. Al cambiarlo se limpian los
  // que ya no aplican, para que un precio oculto no se siga sumando al costo.
  const [pricingMode, setPricingMode] = useState<HotelPricingMode>(() => detectHotelPricingMode(item));
  const changePricingMode = (mode: HotelPricingMode) => {
    setPricingMode(mode);
    if (mode === 'noche') onChange({ priceAdult: 0, priceChild: 0, pricePackage: 0 });
    if (mode === 'persona') onChange({ pricePerNight: 0, pricePackage: 0 });
    if (mode === 'total') onChange({ pricePerNight: 0, priceAdult: 0, priceChild: 0 });
  };
  const [destOpen, setDestOpen] = useState(false);
  const [hotelOpen, setHotelOpen] = useState(false);
  const [hotels, setHotels] = useState<HotelOption[]>([]);
  const [loadingHotels, setLoadingHotels] = useState(false);
  // Alta rapida en el catalogo sin salir de la venta / cotizacion (solo con permiso)
  const canCreateCatalog = useCan()('destinos', 'create');
  const [newDestOpen, setNewDestOpen] = useState(false);
  const [newHotelOpen, setNewHotelOpen] = useState(false);

  const selectedDestination = destinations.find((d) => d.id === item.destinationId);
  const selectedHotel = hotels.find((h) => h.id === item.hotelId);

  // Load hotels when destination changes
  useEffect(() => {
    if (item.destinationId) {
      setLoadingHotels(true);
      fetch(`/api/hotels?destinationId=${item.destinationId}&all=true`)
        .then(r => r.ok ? r.json() : [])
        .then(setHotels)
        .catch(() => setHotels([]))
        .finally(() => setLoadingHotels(false));
    } else {
      setHotels([]);
    }
  }, [item.destinationId]);

  return (
    <div className="space-y-4">
      {/* Internacional toggle */}
      <InternacionalToggle value={item.isInternational} onChange={(v) => onChange({ isInternational: v })} />

      {/* Destination selector */}
      <div className="space-y-1.5">
        <Label>Destino *</Label>
        <div className="flex gap-2">
        <Popover open={destOpen} onOpenChange={setDestOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" role="combobox" data-empty={!item.destinationId} className="min-w-0 flex-1 justify-between font-normal">
              {selectedDestination ? (
                <span className="flex items-center gap-2">
                  {selectedDestination.name}
                  {selectedDestination.season && (
                    <span className="inline-block w-2 h-2 rounded-full" style={{ backgroundColor: selectedDestination.season.color }} />
                  )}
                </span>
              ) : 'Selecciona un destino'}
              <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
            <Command>
              <CommandInput placeholder="Buscar destino..." />
              <CommandList>
                <CommandEmpty>No se encontraron destinos.</CommandEmpty>
                <CommandGroup>
                  {destinations.map((d) => (
                    <CommandItem
                      key={d.id}
                      value={d.name}
                      onSelect={() => {
                        onChange({ destinationId: d.id, hotelId: undefined });
                        setDestOpen(false);
                      }}
                    >
                      <Check className={cn('mr-2 h-4 w-4', item.destinationId === d.id ? 'opacity-100' : 'opacity-0')} />
                      <span className="flex items-center gap-2">
                        {d.name}
                        {d.season && <span className="inline-block w-2 h-2 rounded-full" style={{ backgroundColor: d.season.color }} />}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
        {canCreateCatalog && <QuickAddButton label="Nuevo destino" onClick={() => setNewDestOpen(true)} />}
        </div>
      </div>

      {/* Hotel selector */}
      {item.destinationId && (
        <div className="space-y-1.5">
          <Label>Hotel (opcional)</Label>
          {loadingHotels ? (
            <p className="text-xs text-muted-foreground">Cargando hoteles...</p>
          ) : (
            <div className="flex gap-2">
            <Popover open={hotelOpen} onOpenChange={setHotelOpen}>
              <PopoverTrigger asChild>
                <Button variant="outline" role="combobox" className="min-w-0 flex-1 justify-between font-normal">
                  {selectedHotel ? selectedHotel.name : 'Sin hotel'}
                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                <Command>
                  <CommandInput placeholder="Buscar hotel..." />
                  <CommandList>
                    <CommandEmpty>No se encontraron hoteles.</CommandEmpty>
                    <CommandGroup>
                      <CommandItem value="__none__" onSelect={() => { onChange({ hotelId: undefined, hotelName: undefined, plan: undefined }); setHotelOpen(false); }}>
                        <Check className={cn('mr-2 h-4 w-4', !item.hotelId ? 'opacity-100' : 'opacity-0')} />
                        Sin hotel específico
                      </CommandItem>
                      {hotels.map((h) => (
                        <CommandItem
                          key={h.id}
                          value={h.name}
                          onSelect={() => {
                            onChange({ hotelId: h.id, hotelName: h.name, plan: h.plan || undefined, roomType: h.roomType || undefined });
                            setHotelOpen(false);
                          }}
                        >
                          <Check className={cn('mr-2 h-4 w-4', item.hotelId === h.id ? 'opacity-100' : 'opacity-0')} />
                          <div className="flex flex-col">
                            <span>{h.name}</span>
                            <span className="text-xs text-muted-foreground">
                              {h.stars > 0 && `${h.stars}★`}{h.diamonds > 0 && ` ${h.diamonds}◆`}{h.plan && ` · ${h.plan}`}
                            </span>
                          </div>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            {canCreateCatalog && <QuickAddButton label="Nuevo hotel" onClick={() => setNewHotelOpen(true)} />}
            </div>
          )}
        </div>
      )}

      {canCreateCatalog && (
        <>
          <DestinationFormDialog
            open={newDestOpen}
            onOpenChange={setNewDestOpen}
            onSaved={(d) => {
              onDestinationCreated({ id: d.id, name: d.name, description: d.description, season: d.season });
              // Queda elegido para esta habitacion
              onChange({ destinationId: d.id, hotelId: undefined });
            }}
          />
          <HotelFormDialog
            open={newHotelOpen}
            onOpenChange={setNewHotelOpen}
            destinations={destinations}
            defaultDestinationId={item.destinationId || ''}
            onSaved={(h) => {
              const option: HotelOption = { id: h.id, name: h.name, stars: h.stars, diamonds: h.diamonds, plan: h.plan, roomType: h.roomType };
              const picked = { hotelId: h.id, hotelName: h.name, plan: h.plan || undefined, roomType: h.roomType || undefined };
              if (h.destinationId === item.destinationId) {
                setHotels((prev) => [...prev, option].sort((a, b) => a.name.localeCompare(b.name, 'es')));
                onChange(picked);
              } else {
                // Lo dieron de alta en otro destino: se cambia la habitacion a ese destino
                onChange({ destinationId: h.destinationId, ...picked });
              }
            }}
          />
        </>
      )}

      {/* Room type + Plan */}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label>Tipo de habitación</Label>
          <Input
            value={item.roomType || ''}
            onChange={(e) => onChange({ roomType: e.target.value })}
            placeholder="Ej: Suite, Doble"
          />
        </div>
        <div className="space-y-1.5">
          <Label>Plan</Label>
          <Select value={item.plan || 'none'} onValueChange={(v) => onChange({ plan: v === 'none' ? undefined : v })}>
            <SelectTrigger><SelectValue placeholder="Plan" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Sin plan</SelectItem>
              <SelectItem value="All Inclusive">All Inclusive</SelectItem>
              <SelectItem value="EP">EP (Solo hospedaje)</SelectItem>
              <SelectItem value="MAP">MAP (Media pensión)</SelectItem>
              <SelectItem value="AP">AP (Pensión completa)</SelectItem>
              <SelectItem value="BB">BB (Desayuno)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Entrada y salida: dentro del viaje; las noches salen solas */}
      <HotelStayDates item={item} trip={trip} otherHotels={otherHotels} onChange={onChange} />

      {/* Ocupacion: siempre visible (vouchers y pasajeros la usan) */}
      <div className="grid grid-cols-3 gap-3">
        <div className="space-y-1.5">
          <Label>Noches</Label>
          {usesStayDates(item, trip) ? (
            <div
              className="flex h-10 items-center rounded-md border border-dashed bg-muted/30 px-3 text-sm font-medium"
              title="Se calculan con la entrada y la salida"
            >
              {item.numNights || 0}
            </div>
          ) : (
            <Input
              type="number" min={1} inputMode="numeric"
              value={item.numNights || ''}
              onChange={(e) => onChange({ numNights: Math.max(1, parseInt(e.target.value) || 1) })}
            />
          )}
        </div>
        <div className="space-y-1.5">
          <Label>Adultos</Label>
          <Input
            type="number" min={1} inputMode="numeric"
            value={item.numAdults || ''}
            onChange={(e) => onChange({ numAdults: Math.max(1, parseInt(e.target.value) || 1) })}
          />
        </div>
        <div className="space-y-1.5">
          <Label>Menores</Label>
          <Input
            type="number" min={0} inputMode="numeric"
            value={item.numChildren ?? ''}
            onChange={(e) => onChange({ numChildren: Math.max(0, parseInt(e.target.value) || 0) })}
          />
        </div>
      </div>

      {/* Free children toggle */}
      {(item.numChildren || 0) > 0 && (
        <div className="flex items-center justify-between rounded-lg border p-3 bg-muted/30">
          <div className="space-y-0.5">
            <Label className="text-sm font-medium">Niños gratis</Label>
            <p className="text-xs text-muted-foreground">Menores que no pagan</p>
          </div>
          <div className="flex items-center gap-3">
            {(item.freeChildren || 0) > 0 && (
              <Input
                type="number"
                min={1}
                max={item.numChildren}
                value={item.freeChildren || 1}
                onChange={(e) => {
                  const v = Math.min(item.numChildren || 1, Math.max(1, parseInt(e.target.value) || 1));
                  onChange({ freeChildren: v });
                }}
                className="w-20 h-8 text-center"
              />
            )}
            <Switch
              checked={(item.freeChildren || 0) > 0}
              onCheckedChange={(checked) => {
                onChange({ freeChildren: checked ? Math.min(1, item.numChildren || 1) : 0 });
              }}
            />
          </div>
        </div>
      )}

      {/* Costo: primero como cobra el hotel, luego solo esos campos */}
      <div className="space-y-3 rounded-xl border p-3">
        <div>
          <Label className="text-sm">¿Cómo te cobra el hotel?</Label>
          <p className="text-xs text-muted-foreground">Es tu costo neto. El precio al cliente va más abajo.</p>
        </div>
        <div role="radiogroup" aria-label="Cómo cobra el hotel" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {HOTEL_PRICING_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={pricingMode === m.id}
              onClick={() => changePricingMode(m.id)}
              className={cn(
                'rounded-lg border px-2 py-2 text-center text-xs font-medium transition-all',
                pricingMode === m.id ? 'border-primary bg-primary/10 text-primary shadow-sm' : 'text-muted-foreground hover:border-primary/40 hover:text-foreground'
              )}
            >
              <span className="block text-sm">{m.label}</span>
              <span className="block text-[10px] font-normal opacity-80">{m.hint}</span>
            </button>
          ))}
        </div>

        {(pricingMode === 'noche' || pricingMode === 'combinado') && (
          <div className="space-y-1.5">
            <Label>Precio por noche ($)</Label>
            <Input
              type="number" min={0} inputMode="decimal"
              value={item.pricePerNight || ''}
              onChange={(e) => onChange({ pricePerNight: parseFloat(e.target.value) || 0 })}
              placeholder="0"
            />
          </div>
        )}
        {(pricingMode === 'persona' || pricingMode === 'combinado') && (
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Por adulto ($)</Label>
              <Input
                type="number" min={0} inputMode="decimal"
                value={item.priceAdult || ''}
                onChange={(e) => onChange({ priceAdult: parseFloat(e.target.value) || 0 })}
                placeholder="0"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Por menor ($)</Label>
              <Input
                type="number" min={0} inputMode="decimal"
                value={item.priceChild || ''}
                onChange={(e) => onChange({ priceChild: parseFloat(e.target.value) || 0 })}
                placeholder="0"
                disabled={(item.numChildren || 0) === 0}
              />
            </div>
          </div>
        )}
        {(pricingMode === 'total' || pricingMode === 'combinado') && (
          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5">
              {pricingMode === 'total' ? 'Precio total de la habitación ($)' : 'Cargo fijo / paquete ($)'}
              {pricingMode === 'combinado' && <span className="text-xs font-normal text-muted-foreground">(se suma a lo anterior)</span>}
            </Label>
            <Input
              type="number" min={0} inputMode="decimal"
              value={item.pricePackage || ''}
              onChange={(e) => onChange({ pricePackage: parseFloat(e.target.value) || 0 })}
              placeholder="Ej: 6000"
            />
          </div>
        )}
      </div>

      {/* Número de Reservación (solo ventas) */}
      {isSale && (
        <div className="space-y-1.5">
          <Label className="flex items-center gap-1.5">
            <Hash className="w-3.5 h-3.5 text-muted-foreground" />
            Número de reservación
          </Label>
          <Input
            value={item.reservationNumber || ''}
            onChange={(e) => onChange({ reservationNumber: e.target.value })}
            placeholder="Ej: RES-2026-001"
          />
        </div>
      )}

      {/* Cost preview */}
      <div className="rounded-lg bg-muted/50 px-4 py-3 space-y-1">
        {(item.pricePackage || 0) > 0 && (
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Precio paquete</span>
            <span>{formatCurrency(item.pricePackage || 0)}</span>
          </div>
        )}
        {(item.pricePerNight || 0) > 0 && (
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>{item.numNights || 0} noche{(item.numNights || 0) !== 1 ? 's' : ''} × {formatCurrency(item.pricePerNight || 0)}</span>
            <span>{formatCurrency((item.pricePerNight || 0) * (item.numNights || 0))}</span>
          </div>
        )}
        {(item.priceAdult || 0) > 0 && (
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>{item.numAdults || 0} adulto{(item.numAdults || 0) !== 1 ? 's' : ''} × {formatCurrency(item.priceAdult || 0)}</span>
            <span>{formatCurrency((item.priceAdult || 0) * (item.numAdults || 0))}</span>
          </div>
        )}
        {(item.priceChild || 0) > 0 && (item.numChildren || 0) > 0 && (
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>
              {Math.max(0, (item.numChildren || 0) - (item.freeChildren || 0))} menor{Math.max(0, (item.numChildren || 0) - (item.freeChildren || 0)) !== 1 ? 'es' : ''} × {formatCurrency(item.priceChild || 0)}
              {(item.freeChildren || 0) > 0 && ` (${item.freeChildren} gratis)`}
            </span>
            <span>{formatCurrency((item.priceChild || 0) * Math.max(0, (item.numChildren || 0) - (item.freeChildren || 0)))}</span>
          </div>
        )}
        <div className="flex items-center justify-between pt-1 border-t">
          <span className="text-sm font-medium">Costo de la habitación</span>
          <span className="font-semibold text-lg">{formatCurrency(item.cost || 0)}</span>
        </div>
      </div>

      {/* Pasajeros por habitación */}
      <div className="space-y-3 pt-3 border-t">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
          <UserPlus className="w-3.5 h-3.5" /> Pasajeros
          <span className="normal-case font-normal text-muted-foreground/70">
            ({passengers.length} de {item.numAdults || 0} adultos
            {(item.numChildren || 0) > 0 ? ` + ${item.numChildren} menores` : ''})
          </span>
        </p>

        {/* Lista de pasajeros */}
        {passengers.map((p, idx) => (
          <div key={idx} className="flex items-center gap-2 bg-muted/30 rounded-lg px-3 py-2">
            <span className="flex-1 text-sm font-medium">
              {p.isHolder && (
                <span className="inline-flex items-center rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-400 text-xs px-1.5 py-0.5 mr-2">Titular</span>
              )}
              {p.name}
            </span>
            <span className={`text-xs px-2 py-0.5 rounded-full ${p.type === 'ADULT' ? 'bg-muted text-muted-foreground' : 'bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400'}`}>
              {p.type === 'ADULT' ? 'Adulto' : `Menor${p.age ? ` (${p.age} años)` : ''}`}
            </span>
            <button
              type="button"
              onClick={() => removePassenger(idx)}
              className="text-red-400 hover:text-red-600 p-0.5 rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}

        {/* Agregar pasajero */}
        <div className="flex flex-wrap gap-2">
          <Input
            value={newPassengerName}
            onChange={(e) => setNewPassengerName(e.target.value)}
            placeholder="Nombre del pasajero"
            className="flex-1 min-w-[150px] h-9"
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addPassenger(); } }}
          />
          <Select value={newPassengerType} onValueChange={(v: 'ADULT' | 'MINOR') => setNewPassengerType(v)}>
            <SelectTrigger className="w-[100px] h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ADULT">Adulto</SelectItem>
              <SelectItem value="MINOR">Menor</SelectItem>
            </SelectContent>
          </Select>
          {newPassengerType === 'MINOR' && (
            <Input
              type="number" min={0} max={17}
              value={newPassengerAge}
              onChange={(e) => setNewPassengerAge(e.target.value)}
              placeholder="Edad"
              className="w-[70px] h-9"
            />
          )}
          <Button type="button" variant="outline" size="sm" className="h-9" onClick={addPassenger}>
            <Plus className="w-4 h-4" />
          </Button>
        </div>
        {passengers.length === 0 && (
          <p className="text-xs text-muted-foreground">El primer pasajero será marcado como titular</p>
        )}
      </div>

      {/* Supplier */}
      <SupplierSection item={item} suppliers={suppliers} onChange={onChange} />
    </div>
  );
}

// ─── Flight Form (inside modal) ───────────────────────

/** Fecha de un servicio: el calendario solo deja elegir dias dentro del viaje. */
function TripDatePicker({
  value,
  trip,
  min,
  onChange,
  label,
}: {
  value: Date | string | null | undefined;
  trip: TripRange;
  /** Minimo extra (p. ej. el regreso no puede ser antes de la ida). */
  min?: Date | string | null;
  onChange: (date: Date | null) => void;
  label: string;
}) {
  const start = toDate(trip.start);
  const extra = toDate(min);
  const minDate = extra && (!start || extra > start) ? extra : start;
  return (
    <DatePicker
      value={toDate(value)}
      onChange={(d) => onChange(d ?? null)}
      minDate={minDate}
      maxDate={toDate(trip.end)}
      compact
      placeholder="Elige la fecha"
      aria-label={label}
    />
  );
}

function FlightForm({
  item,
  suppliers,
  onChange,
  trip,
}: {
  item: BookingItemData;
  suppliers: Supplier[];
  onChange: (updates: Partial<BookingItemData>) => void;
  trip: TripRange;
}) {
  const isRoundTrip = item.direction === 'IDA_Y_VUELTA';

  return (
    <div className="space-y-4">
      <CatalogPicker type="FLIGHT" item={item} onChange={onChange} />

      {/* Internacional toggle */}
      <InternacionalToggle value={item.isInternational} onChange={(v) => onChange({ isInternational: v })} />

      {/* Direction + Class */}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label>Direccion</Label>
          <Select value={item.direction || 'IDA'} onValueChange={(v) => onChange({ direction: v as BookingItemData['direction'] })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="IDA">Ida</SelectItem>
              <SelectItem value="REGRESO">Regreso</SelectItem>
              <SelectItem value="IDA_Y_VUELTA">Ida y Vuelta</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Clase</Label>
          <Select value={item.flightClass || 'ECONOMICA'} onValueChange={(v) => onChange({ flightClass: v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ECONOMICA">Economica</SelectItem>
              <SelectItem value="BUSINESS">Business</SelectItem>
              <SelectItem value="PRIMERA">Primera</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Airline */}
      <div className="space-y-1.5">
        <Label>Aerolínea</Label>
        <Input
          value={item.airline || ''}
          onChange={(e) => onChange({ airline: e.target.value })}
          placeholder="Ej: Aeromexico"
        />
      </div>

      {/* Origin + Destination */}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label>Origen</Label>
          <Input
            value={item.origin || ''}
            onChange={(e) => onChange({ origin: e.target.value })}
            placeholder="Ej: CDMX"
          />
        </div>
        <div className="space-y-1.5">
          <Label>Destino</Label>
          <Input
            value={item.flightDestination || ''}
            onChange={(e) => onChange({ flightDestination: e.target.value })}
            placeholder="Ej: CUN"
          />
        </div>
      </div>

      {/* ── Vuelo de Ida ── */}
      <div className={cn('space-y-3 rounded-lg p-3', isRoundTrip ? 'border bg-muted/20' : '')}>
        {isRoundTrip && (
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
            <Plane className="w-3.5 h-3.5" /> Vuelo de Ida
          </p>
        )}

        {/* Flight Number + Departure/Arrival Times (outbound) */}
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Fecha</Label>
              <TripDatePicker value={item.serviceDate} trip={trip} onChange={(d) => onChange({ serviceDate: d })} label="Fecha del vuelo" />
            </div>
            <div className="space-y-1.5">
              <Label>No. Vuelo</Label>
              <Input
                value={item.flightNumber || ''}
                onChange={(e) => onChange({ flightNumber: e.target.value })}
                placeholder="Ej: AM123"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Hora de salida</Label>
              <TimePicker
                value={item.departureTime}
                onChange={(d) => onChange({ departureTime: d })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Hora de llegada</Label>
              <TimePicker
                value={item.arrivalTime}
                onChange={(d) => onChange({ arrivalTime: d })}
              />
            </div>
          </div>
        </div>
      </div>

      {/* ── Vuelo de Regreso (only when IDA_Y_VUELTA) ── */}
      {isRoundTrip && (
        <div className="space-y-3 rounded-lg border border-cyan-200 dark:border-cyan-800 bg-cyan-50/30 dark:bg-cyan-950/20 p-3">
          <p className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 uppercase tracking-wider flex items-center gap-1.5">
            <ArrowLeftRight className="w-3.5 h-3.5" /> Vuelo de Regreso
          </p>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Fecha de regreso</Label>
              <TripDatePicker
                value={item.returnServiceDate}
                trip={trip}
                min={item.serviceDate}
                onChange={(d) => onChange({ returnServiceDate: d })}
                label="Fecha del vuelo de regreso"
              />
            </div>
            <div className="space-y-1.5">
              <Label>No. Vuelo Regreso</Label>
              <Input
                value={item.returnFlightNumber || ''}
                onChange={(e) => onChange({ returnFlightNumber: e.target.value })}
                placeholder="Ej: AM456"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Hora de salida (regreso)</Label>
              <TimePicker
                value={item.returnDepartureTime}
                onChange={(d) => onChange({ returnDepartureTime: d })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Hora de llegada (regreso)</Label>
              <TimePicker
                value={item.returnArrivalTime}
                onChange={(d) => onChange({ returnArrivalTime: d })}
              />
            </div>
          </div>
        </div>
      )}

      {/* Cost */}
      <div className="space-y-1.5">
        <Label>Costo del Vuelo ($)</Label>
        <Input
          type="number" min={0}
          value={item.cost || ''}
          onChange={(e) => onChange({ cost: parseFloat(e.target.value) || 0 })}
          placeholder="0"
        />
      </div>

      {/* Supplier */}
      <SupplierSection item={item} suppliers={suppliers} onChange={onChange} />
    </div>
  );
}

// ─── Tour Form (inside modal) ─────────────────────────

function TourForm({
  item,
  suppliers,
  onChange,
  trip,
}: {
  item: BookingItemData;
  suppliers: Supplier[];
  onChange: (updates: Partial<BookingItemData>) => void;
  trip: TripRange;
}) {
  return (
    <div className="space-y-4">
      <CatalogPicker type="TOUR" item={item} onChange={onChange} />

      {/* Internacional toggle */}
      <InternacionalToggle value={item.isInternational} onChange={(v) => onChange({ isInternational: v })} />

      {/* Tour Name */}
      <div className="space-y-1.5">
        <Label>Nombre del Tour</Label>
        <Input
          value={item.tourName || ''}
          onChange={(e) => onChange({ tourName: e.target.value })}
          placeholder="Ej: Chichen Itza, Xcaret"
        />
      </div>

      {/* Date + People */}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label>Fecha del Tour</Label>
          <TripDatePicker value={item.tourDate} trip={trip} onChange={(d) => onChange({ tourDate: d })} label="Fecha del tour" />
        </div>
        <div className="space-y-1.5">
          <Label>Personas</Label>
          <Input
            type="number" min={1}
            value={item.numPeople || ''}
            onChange={(e) => onChange({ numPeople: Math.max(1, parseInt(e.target.value) || 1) })}
          />
        </div>
      </div>

      {/* Price per person */}
      <div className="space-y-1.5">
        <Label>Precio por persona ($)</Label>
        <Input
          type="number" min={0}
          value={item.pricePerPerson || ''}
          onChange={(e) => onChange({ pricePerPerson: parseFloat(e.target.value) || 0 })}
          placeholder="0"
        />
      </div>

      {/* Cost preview */}
      <div className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-3">
        <span className="text-sm text-muted-foreground">
          {item.numPeople || 0} persona{(item.numPeople || 0) !== 1 ? 's' : ''} × {formatCurrency(item.pricePerPerson || 0)}
        </span>
        <span className="font-semibold text-lg">{formatCurrency(item.cost || 0)}</span>
      </div>

      {/* Supplier */}
      <SupplierSection item={item} suppliers={suppliers} onChange={onChange} />
    </div>
  );
}

// ─── Transport Form (inside modal) ────────────────────

function TransportForm({
  item,
  suppliers,
  onChange,
  trip,
}: {
  item: BookingItemData;
  suppliers: Supplier[];
  onChange: (updates: Partial<BookingItemData>) => void;
  trip: TripRange;
}) {
  const isRoundTrip = item.direction === 'IDA_Y_VUELTA';

  return (
    <div className="space-y-4">
      <CatalogPicker type="TRANSFER" item={item} onChange={onChange} />

      {/* Internacional toggle */}
      <InternacionalToggle value={item.isInternational} onChange={(v) => onChange({ isInternational: v })} />

      {/* Tipo de unidad */}
      <div className="space-y-1.5">
        <Label>Tipo de Unidad</Label>
        <Input
          value={item.transportType || ''}
          onChange={(e) => onChange({ transportType: e.target.value })}
          placeholder="Ej: Sprinter, Bus, Combi, Sedan"
        />
      </div>

      {/* Direction */}
      <div className="space-y-1.5">
        <Label>Direccion</Label>
        <Select value={item.direction || 'IDA'} onValueChange={(v) => onChange({ direction: v as BookingItemData['direction'] })}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="IDA">Ida</SelectItem>
            <SelectItem value="REGRESO">Regreso</SelectItem>
            <SelectItem value="IDA_Y_VUELTA">Ida y Vuelta</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Origin + Destination */}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label>Origen</Label>
          <Input
            value={item.origin || ''}
            onChange={(e) => onChange({ origin: e.target.value })}
            placeholder="Ej: CDMX"
          />
        </div>
        <div className="space-y-1.5">
          <Label>Destino</Label>
          <Input
            value={item.flightDestination || ''}
            onChange={(e) => onChange({ flightDestination: e.target.value })}
            placeholder="Ej: Cancun"
          />
        </div>
      </div>

      {/* ── Transporte de Ida ── */}
      <div className={cn('space-y-3 rounded-lg p-3', isRoundTrip ? 'border bg-muted/20' : '')}>
        {isRoundTrip && (
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
            <Bus className="w-3.5 h-3.5" /> Transporte de Ida
          </p>
        )}
        <div className="space-y-1.5">
          <Label>Fecha</Label>
          <TripDatePicker value={item.serviceDate} trip={trip} onChange={(d) => onChange({ serviceDate: d })} label="Fecha del transporte" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>Hora de salida</Label>
            <TimePicker
              value={item.departureTime}
              onChange={(d) => onChange({ departureTime: d })}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Hora de llegada</Label>
            <TimePicker
              value={item.arrivalTime}
              onChange={(d) => onChange({ arrivalTime: d })}
            />
          </div>
        </div>
      </div>

      {/* ── Transporte de Regreso (only when IDA_Y_VUELTA) ── */}
      {isRoundTrip && (
        <div className="space-y-3 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/30 dark:bg-emerald-950/20 p-3">
          <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
            <ArrowLeftRight className="w-3.5 h-3.5" /> Transporte de Regreso
          </p>
          <div className="space-y-1.5">
            <Label>Fecha de regreso</Label>
            <TripDatePicker
              value={item.returnServiceDate}
              trip={trip}
              min={item.serviceDate}
              onChange={(d) => onChange({ returnServiceDate: d })}
              label="Fecha del transporte de regreso"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Hora de salida (regreso)</Label>
              <TimePicker
                value={item.returnDepartureTime}
                onChange={(d) => onChange({ returnDepartureTime: d })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Hora de llegada (regreso)</Label>
              <TimePicker
                value={item.returnArrivalTime}
                onChange={(d) => onChange({ returnArrivalTime: d })}
              />
            </div>
          </div>
        </div>
      )}

      {/* Passengers + Price per person */}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label>Pasajeros</Label>
          <Input
            type="number" min={1}
            value={item.numPeople || ''}
            onChange={(e) => onChange({ numPeople: Math.max(1, parseInt(e.target.value) || 1) })}
          />
        </div>
        <div className="space-y-1.5">
          <Label>Precio por Pasajero ($)</Label>
          <Input
            type="number" min={0}
            value={item.pricePerPerson || ''}
            onChange={(e) => onChange({ pricePerPerson: parseFloat(e.target.value) || 0 })}
            placeholder="0"
          />
        </div>
      </div>

      {/* Cost preview */}
      <div className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-3">
        <span className="text-sm text-muted-foreground">
          {item.numPeople || 0} pasajero{(item.numPeople || 0) !== 1 ? 's' : ''} × {formatCurrency(item.pricePerPerson || 0)}
        </span>
        <span className="font-semibold text-lg">{formatCurrency(item.cost || 0)}</span>
      </div>

      {/* Supplier */}
      <SupplierSection item={item} suppliers={suppliers} onChange={onChange} />
    </div>
  );
}

/** Costo, precio de venta y ganancia del servicio (comun a todos los tipos). */
/** Costo, venta y ganancia del servicio que se esta capturando (pie del modal). */
function DraftTotals({ item, isNew }: { item: BookingItemData; isNew: boolean }) {
  const cost = item.cost || 0;
  // Nuevo sin precio de venta: se agrega a costo (igual que handleConfirm)
  const sale = hasSalePrice(item) ? Number(item.salePrice) || 0 : isNew ? cost : null;
  const profit = sale !== null ? sale - cost : null;
  return (
    <div className="grid grid-cols-3 gap-2 text-center">
      <div className="rounded-lg bg-muted/50 px-2 py-1.5">
        <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Costo</p>
        <p className="truncate text-sm font-semibold tabular-nums">{formatCurrency(cost)}</p>
      </div>
      <div className="rounded-lg bg-muted/50 px-2 py-1.5">
        <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Venta</p>
        <p className="truncate text-sm font-semibold tabular-nums">{sale !== null ? formatCurrency(sale) : '—'}</p>
      </div>
      <div
        className={cn(
          'rounded-lg px-2 py-1.5',
          profit === null ? 'bg-muted/50' : profit < 0 ? 'bg-red-50 text-red-600 dark:bg-red-950/30 dark:text-red-400' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400'
        )}
      >
        <p className="text-[10px] font-medium uppercase tracking-wide opacity-80">Ganancia</p>
        <p className="truncate text-sm font-semibold tabular-nums">
          {profit !== null ? formatCurrency(profit) : '—'}
          {profit !== null && cost > 0 && <span className="ml-1 text-[10px] font-medium">{((profit / cost) * 100).toFixed(0)}%</span>}
        </p>
      </div>
    </div>
  );
}

function SalePriceSection({
  item,
  isNew,
  onChange,
}: {
  item: BookingItemData;
  isNew: boolean;
  onChange: (updates: Partial<BookingItemData>) => void;
}) {
  const cost = item.cost || 0;
  const priced = hasSalePrice(item);
  const sale = priced ? Number(item.salePrice) || 0 : null;
  const profit = sale !== null ? sale - cost : null;
  const margin = profit !== null && cost > 0 ? (profit / cost) * 100 : null;
  return (
    <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Costo neto (agencia)</Label>
          <p className="h-9 flex items-center font-semibold">{formatCurrency(cost)}</p>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Precio de venta (cliente)</Label>
          <Input
            type="number"
            min={0}
            step="0.01"
            value={priced ? String(item.salePrice) : ''}
            onChange={(e) => onChange({ salePrice: e.target.value === '' ? null : parseFloat(e.target.value) })}
            placeholder={isNew ? String(cost) : 'Sin precio'}
            className="font-semibold"
          />
        </div>
      </div>
      {profit !== null ? (
        <p className={cn('text-xs font-medium', profit < 0 ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400')}>
          Ganancia: {formatCurrency(profit)}
          {margin !== null && ` (${margin.toFixed(1)}%)`}
          {profit < 0 && ' · se vende por debajo del costo'}
        </p>
      ) : (
        <p className="text-[11px] text-muted-foreground">
          {isNew ? 'Si lo dejas vacío se vende a costo (ganancia $0).' : 'Sin precio de venta: el total de la venta se captura a mano.'}
        </p>
      )}
    </div>
  );
}
