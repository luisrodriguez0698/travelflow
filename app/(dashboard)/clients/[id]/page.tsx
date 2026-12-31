'use client';

import { useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PhoneInput } from '@/components/ui/phone-input';
import { DatePicker } from '@/components/ui/date-picker';
import { format, parseISO } from 'date-fns';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import { Save, Loader2, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { PageSkeleton } from '@/components/skeletons';
import { BackButton, useCrumbLabel } from '@/components/nav-trail';
import { EntityIcon } from '@/components/entity-link';
import { ClientPrivacyCard } from '@/components/clients/client-privacy-card';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { checkRequired } from '@/lib/required-fields';
import { cn } from '@/lib/utils';
import { UnsavedCount, UnsavedMark, dirtyRing, useDirty } from '@/components/ui/unsaved';
import { useUnsavedGuard } from '@/hooks/use-unsaved-guard';

export default function EditClientPage() {
  const router = useRouter();
  const params = useParams();
  const clientId = params?.id as string;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [clientName, setClientName] = useState('');
  useCrumbLabel(clientName || null);
  const [formData, setFormData] = useState({
    fullName: '',
    ine: '',
    passport: '',
    passportExpiresAt: '',
    curp: '',
    phone: '',
    email: '',
    birthDate: '',
    whatsappOptIn: false,
  });

  // Como esta guardado: lo cambiado se marca en amarillo hasta guardar
  const [saved, setSaved] = useState<typeof formData | null>(null);
  const d = useDirty(saved, formData);
  const { dialog: unsavedDialog } = useUnsavedGuard(d.any && !saving && !deleting);
  const mark = (k: keyof typeof formData) => <UnsavedMark show={d.is(k)} before={d.before(k)} />;

  useEffect(() => {
    fetchClient();
  }, [clientId]);

  const fetchClient = async () => {
    try {
      const response = await fetch(`/api/clients/${clientId}`);
      if (!response.ok) throw new Error('Error al cargar cliente');
      const client = await response.json();
      setClientName(client.fullName || '');
      const loaded = {
        fullName: client.fullName || '',
        ine: client.ine || '',
        passport: client.passport || '',
        passportExpiresAt: client.passportExpiresAt ? new Date(client.passportExpiresAt).toISOString().split('T')[0] : '',
        curp: client.curp || '',
        phone: client.phone || '',
        email: client.email || '',
        birthDate: client.birthDate ? new Date(client.birthDate).toISOString().split('T')[0] : '',
        whatsappOptIn: !!client.whatsappOptIn,
      };
      setFormData(loaded);
      setSaved(loaded);
    } catch (err: any) {
      setError(err?.message || 'Error al cargar cliente');
    } finally {
      setLoading(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkRequired(e.currentTarget as HTMLFormElement)) return;
    setError('');
    setSaving(true);

    try {
      const response = await fetch(`/api/clients/${clientId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Error al actualizar cliente');
      }

      router.push('/clients');
      router.refresh();
    } catch (err: any) {
      setError(err?.message || 'Error al actualizar cliente');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      const response = await fetch(`/api/clients/${clientId}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Error al eliminar cliente');
      }

      router.push('/clients');
      router.refresh();
    } catch (err: any) {
      setError(err?.message || 'Error al eliminar cliente');
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <PageSkeleton variant="detail" />
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-4">
          <BackButton fallback="/clients" fallbackLabel="Clientes" />
          <div>
            <h1 className="flex items-center gap-2 text-3xl font-bold text-foreground">
              <EntityIcon kind="client" className="h-8 w-8 rounded-lg [&>svg]:h-4 [&>svg]:w-4" />
              Editar Cliente
            </h1>
            <p className="text-muted-foreground mt-1">
              Actualiza la información del cliente
            </p>
          </div>
        </div>

        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="destructive" disabled={deleting}>
              <Trash2 className="w-4 h-4 mr-2" />
              Eliminar
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>¿Estás seguro?</AlertDialogTitle>
              <AlertDialogDescription>
                Esta acción no se puede deshacer. Se eliminará permanentemente este cliente
                y toda su información.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction onClick={handleDelete} className="bg-red-600 hover:bg-red-700">
                {deleting ? 'Eliminando...' : 'Eliminar'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>

      <Card className="p-6">
        <form noValidate onSubmit={handleSubmit} className="space-y-6">
          {error && (
            <div className="bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 px-4 py-3 rounded-lg text-sm">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="md:col-span-2">
              <Label htmlFor="fullName" className="flex items-center gap-1.5">Nombre Completo *{mark('fullName')}</Label>
              <Input
                id="fullName"
                className={dirtyRing(d.is('fullName'))}
                name="fullName"
                placeholder="Juan Pérez García"
                value={formData.fullName}
                onChange={handleChange}
                required
                disabled={saving}
              />
            </div>

            <div className="md:col-span-2">
              <Label htmlFor="phone" className="flex items-center gap-1.5">Teléfono{mark('phone')}</Label>
              <PhoneInput id="phone" className={cn('rounded-md', dirtyRing(d.is('phone')))} value={formData.phone} onChange={(v) => setFormData({ ...formData, phone: v })} disabled={saving} />
              <label className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
                <input type="checkbox" className="h-4 w-4 accent-[#25D366]" checked={formData.whatsappOptIn} onChange={(e) => setFormData({ ...formData, whatsappOptIn: e.target.checked })} disabled={saving} />
                Acepta recibir avisos y promociones por WhatsApp
                {mark('whatsappOptIn')}
              </label>
            </div>

            <div>
              <Label htmlFor="email" className="flex items-center gap-1.5">Correo Electrónico{mark('email')}</Label>
              <Input
                id="email"
                className={dirtyRing(d.is('email'))}
                name="email"
                type="email"
                placeholder="cliente@email.com"
                value={formData.email}
                onChange={handleChange}
                disabled={saving}
              />
            </div>

            <div>
              <Label className="flex items-center gap-1.5">Fecha de Nacimiento{mark('birthDate')}</Label>
              <DatePicker
                className={dirtyRing(d.is('birthDate'))}
                value={formData.birthDate ? parseISO(formData.birthDate) : null}
                onChange={(d) => setFormData({ ...formData, birthDate: d ? format(d, 'yyyy-MM-dd') : '' })}
                disabled={saving}
                placeholder="Selecciona la fecha de nacimiento"
                fromYear={1920}
                toYear={new Date().getFullYear()}
                maxDate={new Date()}
              />
            </div>

            <div>
              <Label htmlFor="curp" className="flex items-center gap-1.5">CURP{mark('curp')}</Label>
              <Input
                id="curp"
                className={dirtyRing(d.is('curp'))}
                name="curp"
                placeholder="ABCD850315HCSRPR09"
                value={formData.curp}
                onChange={handleChange}
                disabled={saving}
              />
            </div>

            <div>
              <Label htmlFor="ine" className="flex items-center gap-1.5">INE{mark('ine')}</Label>
              <Input
                id="ine"
                className={dirtyRing(d.is('ine'))}
                name="ine"
                placeholder="Número de INE"
                value={formData.ine}
                onChange={handleChange}
                disabled={saving}
              />
            </div>

            <div>
              <Label htmlFor="passport" className="flex items-center gap-1.5">Pasaporte{mark('passport')}</Label>
              <Input
                id="passport"
                className={dirtyRing(d.is('passport'))}
                name="passport"
                placeholder="Número de Pasaporte"
                value={formData.passport}
                onChange={handleChange}
                disabled={saving}
              />
            </div>

            <div>
              <Label className="flex items-center gap-1.5">Vigencia del pasaporte{mark('passportExpiresAt')}</Label>
              <DatePicker
                className={dirtyRing(d.is('passportExpiresAt'))}
                value={formData.passportExpiresAt ? parseISO(formData.passportExpiresAt) : null}
                onChange={(d) => setFormData({ ...formData, passportExpiresAt: d ? format(d, 'yyyy-MM-dd') : '' })}
                disabled={saving}
                placeholder="¿Hasta cuándo es válido?"
                fromYear={new Date().getFullYear() - 2}
                toYear={new Date().getFullYear() + 12}
              />
              <p className="mt-1 text-xs text-muted-foreground">Te avisamos en tu Inicio si vence antes de un viaje.</p>
            </div>
          </div>

          {unsavedDialog}
          <div className="flex flex-wrap items-center justify-end gap-3">
            <UnsavedCount count={d.count} className="mr-auto" />
            <Link href="/clients">
              <Button type="button" variant="outline" disabled={saving}>
                Cancelar
              </Button>
            </Link>
            <Button
              type="submit"
              variant="gradient"
              disabled={saving}
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Guardando...
                </>
              ) : (
                <>
                  <Save className="w-4 h-4 mr-2" />
                  Guardar Cambios
                </>
              )}
            </Button>
          </div>
        </form>
      </Card>

      {clientName && <ClientPrivacyCard clientId={clientId} clientName={clientName} onErased={fetchClient} />}
    </div>
  );
}
