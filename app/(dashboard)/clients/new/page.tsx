'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PhoneInput } from '@/components/ui/phone-input';
import { DatePicker } from '@/components/ui/date-picker';
import { format, parseISO } from 'date-fns';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import { ArrowLeft, Save, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { checkRequired } from '@/lib/required-fields';

export default function NewClientPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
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

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkRequired(e.currentTarget as HTMLFormElement)) return;
    setError('');
    setLoading(true);

    try {
      const response = await fetch('/api/clients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Error al crear cliente');
      }

      router.push('/clients');
      router.refresh();
    } catch (err: any) {
      setError(err?.message || 'Error al crear cliente');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex items-center space-x-4">
        <Link href="/clients">
          <Button variant="ghost" size="icon">
            <ArrowLeft className="w-5 h-5" />
          </Button>
        </Link>
        <div>
          <h1 className="text-3xl font-bold text-foreground">
            Nuevo Cliente
          </h1>
          <p className="text-muted-foreground mt-1">
            Agrega un nuevo cliente a tu directorio
          </p>
        </div>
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
              <Label htmlFor="fullName">Nombre Completo *</Label>
              <Input
                id="fullName"
                name="fullName"
                placeholder="Juan Pérez García"
                value={formData.fullName}
                onChange={handleChange}
                required
                disabled={loading}
              />
            </div>

            <div className="md:col-span-2">
              <Label htmlFor="phone">Teléfono</Label>
              <PhoneInput id="phone" value={formData.phone} onChange={(v) => setFormData({ ...formData, phone: v })} disabled={loading} />
              <label className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
                <input type="checkbox" className="h-4 w-4 accent-[#25D366]" checked={formData.whatsappOptIn} onChange={(e) => setFormData({ ...formData, whatsappOptIn: e.target.checked })} disabled={loading} />
                Acepta recibir avisos por WhatsApp (recordatorios de pago)
              </label>
            </div>

            <div>
              <Label htmlFor="email">Correo Electrónico</Label>
              <Input
                id="email"
                name="email"
                type="email"
                placeholder="cliente@email.com"
                value={formData.email}
                onChange={handleChange}
                disabled={loading}
              />
            </div>

            <div>
              <Label>Fecha de Nacimiento</Label>
              <DatePicker
                value={formData.birthDate ? parseISO(formData.birthDate) : null}
                onChange={(d) => setFormData({ ...formData, birthDate: d ? format(d, 'yyyy-MM-dd') : '' })}
                disabled={loading}
                placeholder="Selecciona la fecha de nacimiento"
                fromYear={1920}
                toYear={new Date().getFullYear()}
                maxDate={new Date()}
              />
            </div>

            <div>
              <Label htmlFor="curp">CURP</Label>
              <Input
                id="curp"
                name="curp"
                placeholder="ABCD850315HCSRPR09"
                value={formData.curp}
                onChange={handleChange}
                disabled={loading}
              />
            </div>

            <div>
              <Label htmlFor="ine">INE</Label>
              <Input
                id="ine"
                name="ine"
                placeholder="Número de INE"
                value={formData.ine}
                onChange={handleChange}
                disabled={loading}
              />
            </div>

            <div>
              <Label htmlFor="passport">Pasaporte</Label>
              <Input
                id="passport"
                name="passport"
                placeholder="Número de Pasaporte"
                value={formData.passport}
                onChange={handleChange}
                disabled={loading}
              />
            </div>

            <div>
              <Label>Vigencia del pasaporte</Label>
              <DatePicker
                value={formData.passportExpiresAt ? parseISO(formData.passportExpiresAt) : null}
                onChange={(d) => setFormData({ ...formData, passportExpiresAt: d ? format(d, 'yyyy-MM-dd') : '' })}
                disabled={loading}
                placeholder="¿Hasta cuándo es válido?"
                fromYear={new Date().getFullYear() - 2}
                toYear={new Date().getFullYear() + 12}
              />
              <p className="mt-1 text-xs text-muted-foreground">Te avisamos en tu Inicio si vence antes de un viaje.</p>
            </div>
          </div>

          <div className="flex justify-end space-x-4">
            <Link href="/clients">
              <Button type="button" variant="outline" disabled={loading}>
                Cancelar
              </Button>
            </Link>
            <Button
              type="submit"
              variant="gradient"
              disabled={loading}
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Guardando...
                </>
              ) : (
                <>
                  <Save className="w-4 h-4 mr-2" />
                  Guardar Cliente
                </>
              )}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
