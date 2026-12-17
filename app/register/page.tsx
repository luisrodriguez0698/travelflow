'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { signIn } from 'next-auth/react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Plane, Loader2, Gift, Clock, Eye, EyeOff } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { clearPrivateCache } from '@/lib/clear-private-cache';
import { AuthShell, AuthFields, AuthItem, AuthError } from '@/components/auth/auth-shell';
import { PASSWORD_MIN_LENGTH, PASSWORD_MIN_MESSAGE } from '@/lib/password';
import { PlanPicker } from '@/components/auth/plan-picker';
import type { PublicPlan } from '@/lib/public-plans';
import { discounted, discountText, type DiscountType } from '@/lib/offer-math';
import { checkRequired } from '@/lib/required-fields';

interface OfferInfo {
  discountType: DiscountType;
  discountValue: number;
  trialDays: number | null;
  discountMonths: number | null;
  expiresAt: string;
  label: string | null;
  emailLocked: boolean;
  planLocked: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
function countdown(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

export default function RegisterPage() {
  const router = useRouter();
  const [formData, setFormData] = useState({
    agencyName: '',
    email: '',
    phone: '',
    address: '',
    password: '',
    confirmPassword: '',
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);
  // Planes a la venta (si no hay ninguno, el registro funciona como antes)
  const [plans, setPlans] = useState<PublicPlan[]>([]);
  const [planId, setPlanId] = useState('');
  const [yearly, setYearly] = useState(false);
  // Enlace con descuento: /register?oferta=<token>
  const [offerToken, setOfferToken] = useState<string | null>(null);
  const [offer, setOffer] = useState<OfferInfo | null>(null);
  const [offerError, setOfferError] = useState('');
  const [now, setNow] = useState(() => Date.now());

  // Salir de la demo termina aqui: borra lo que guardo la app
  useEffect(() => {
    void clearPrivateCache();
  }, []);

  useEffect(() => {
    // Viene de la pagina de precios: /register?plan=<id>&periodo=anual
    const params = new URLSearchParams(window.location.search);
    const wanted = params.get('plan');
    const token = params.get('oferta');
    if (params.get('periodo') === 'anual') setYearly(true);

    const pick = (list: PublicPlan[]) => {
      setPlans(list);
      const pre = list.find((p) => p.id === wanted) ?? list.find((p) => p.highlighted) ?? list[0];
      if (pre) setPlanId(pre.id);
    };
    const loadPlans = () =>
      fetch(`/api/public/plans${wanted ? `?plan=${encodeURIComponent(wanted)}` : ''}`)
        .then((r) => (r.ok ? r.json() : { plans: [] }))
        .then((d: { plans: PublicPlan[] }) => pick(d.plans))
        .catch(() => {});

    if (!token) {
      loadPlans();
      return;
    }
    fetch(`/api/public/offer?token=${encodeURIComponent(token)}`)
      .then((r) => r.json())
      .then((d: { valid?: boolean; error?: string; offer?: OfferInfo; plans?: PublicPlan[] }) => {
        if (d.valid && d.offer && d.plans) {
          setOfferToken(token);
          setOffer(d.offer);
          pick(d.plans);
        } else {
          // Enlace vencido o invalido: puede registrarse igual, a precio normal
          setOfferError(d.error || 'El enlace no es válido.');
          loadPlans();
        }
      })
      .catch(() => {
        setOfferError('No se pudo revisar el enlace.');
        loadPlans();
      });
  }, []);

  // Cuenta regresiva del enlace
  useEffect(() => {
    if (!offer) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [offer]);
  const msLeft = offer ? new Date(offer.expiresAt).getTime() - now : 0;
  const offerExpired = Boolean(offer) && msLeft <= 0;

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkRequired(e.currentTarget as HTMLFormElement)) return;
    setError('');

    if (formData.password !== formData.confirmPassword) {
      setError('Las contraseñas no coinciden');
      return;
    }

    if (formData.password.length < PASSWORD_MIN_LENGTH) {
      setError(PASSWORD_MIN_MESSAGE);
      return;
    }

    if (!acceptTerms) {
      setError('Acepta los términos y el aviso de privacidad para continuar');
      return;
    }

    if (plans.length > 0 && !planId) {
      setError('Elige un plan para tu agencia');
      return;
    }

    setLoading(true);

    try {
      const response = await fetch('/api/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          ...(planId ? { planId, interval: yearly ? 'YEARLY' : 'MONTHLY' } : {}),
          ...(offer && offerToken && !offerExpired ? { offerToken } : {}),
          acceptTerms,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error || 'Error al registrar la agencia');
        setLoading(false);
        return;
      }

      // Auto login after signup
      const signInResult = await signIn('credentials', {
        email: formData.email,
        password: formData.password,
        redirect: false,
      });

      if (signInResult?.error) {
        router.push('/login');
      } else {
        router.push('/dashboard');
      }
    } catch (err) {
      setError('Error al registrar la agencia');
      setLoading(false);
    }
  };

  return (
    <AuthShell mode="register" title="Registra tu agencia" subtitle="Comienza a gestionar tus ventas">
      <form noValidate onSubmit={handleSubmit}>
        <AuthFields className="space-y-4">
          <AuthError message={error} />

          {offer && (
            <AuthItem>
              <div
                className={
                  offerExpired
                    ? 'flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200'
                    : 'flex items-start gap-3 rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-teal-50 p-3 text-sm text-emerald-900 dark:border-emerald-500/30 dark:from-emerald-500/10 dark:to-teal-500/10 dark:text-emerald-100'
                }
              >
                <Gift className="mt-0.5 h-5 w-5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {offerExpired ? 'Este enlace ya venció' : `Tienes ${discountText(offer)}`}
                    {offer.trialDays ? ` · ${offer.trialDays} días de prueba` : ''}
                  </p>
                  <p className="text-xs opacity-80">
                    {offerExpired
                      ? 'Pide un enlace nuevo para conservar el descuento, o regístrate con el precio normal.'
                      : offer.emailLocked
                        ? 'Usa el correo al que te enviaron este enlace.'
                        : 'Termina tu registro antes de que venza.'}
                  </p>
                </div>
                {!offerExpired && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/70 px-2 py-1 font-mono text-xs font-semibold tabular-nums dark:bg-black/20">
                    <Clock className="h-3 w-3" />
                    {countdown(msLeft)}
                  </span>
                )}
              </div>
            </AuthItem>
          )}

          {offerError && (
            <AuthItem>
              <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                {offerError} Puedes registrarte con el precio normal.
              </p>
            </AuthItem>
          )}

          {plans.length > 0 && (
            <AuthItem>
              <PlanPicker
                plans={plans}
                value={planId}
                onChange={setPlanId}
                yearly={yearly}
                onYearlyChange={setYearly}
                disabled={loading}
                priceFor={offer && !offerExpired ? (price) => discounted(price, offer) : undefined}
                trialDays={offer && !offerExpired ? offer.trialDays : null}
              />
            </AuthItem>
          )}

          <AuthItem className="space-y-2">
            <Label htmlFor="agencyName">Nombre de la agencia *</Label>
            <Input
              id="agencyName"
              name="agencyName"
              placeholder="Mi Agencia de Viajes"
              required
              value={formData.agencyName}
              onChange={handleChange}
              disabled={loading}
            />
          </AuthItem>
          <AuthItem className="space-y-2">
            <Label htmlFor="email">Correo electrónico *</Label>
            <Input
              id="email"
              name="email"
              type="email"
              placeholder="contacto@agencia.com"
              required
              value={formData.email}
              onChange={handleChange}
              disabled={loading}
            />
          </AuthItem>
          <AuthItem className="space-y-2">
            <Label htmlFor="phone">Teléfono *</Label>
            <Input
              id="phone"
              name="phone"
              placeholder="9611234567"
              required
              value={formData.phone}
              onChange={handleChange}
              disabled={loading}
            />
          </AuthItem>
          <AuthItem className="space-y-2">
            <Label htmlFor="address">Dirección</Label>
            <Textarea
              id="address"
              name="address"
              placeholder="Calle, número, colonia, ciudad"
              rows={2}
              value={formData.address}
              onChange={handleChange}
              disabled={loading}
            />
          </AuthItem>

          <AuthItem className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="password">Contraseña *</Label>
              <div className="relative">
                <Input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="••••••••"
                  value={formData.password}
                  onChange={handleChange}
                  required
                  disabled={loading}
                  autoComplete="new-password"
                  className="pr-10"
                />
                <button
                  type="button"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirmPassword">Confirmar *</Label>
              <div className="relative">
                <Input
                  id="confirmPassword"
                  name="confirmPassword"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="••••••••"
                  value={formData.confirmPassword}
                  onChange={handleChange}
                  required
                  disabled={loading}
                  autoComplete="new-password"
                  className="pr-10"
                />
                <button
                  type="button"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </AuthItem>

          <AuthItem>
            <label className="flex items-start gap-2.5 text-sm text-muted-foreground">
              <Checkbox checked={acceptTerms} onCheckedChange={(v) => setAcceptTerms(v === true)} disabled={loading} className="mt-0.5" />
              <span>
                Acepto los{' '}
                <Link href="/terminos" target="_blank" className="font-medium text-blue-600 hover:underline dark:text-blue-400">
                  términos y condiciones
                </Link>{' '}
                y el{' '}
                <Link href="/privacidad" target="_blank" className="font-medium text-blue-600 hover:underline dark:text-blue-400">
                  aviso de privacidad
                </Link>
                .
              </span>
            </label>
          </AuthItem>

          <AuthItem>
            <Button type="submit" variant="gradient" className="group w-full" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Registrando...
                </>
              ) : (
                <>
                  Registrar agencia
                  <Plane className="ml-2 h-4 w-4 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-1" />
                </>
              )}
            </Button>
          </AuthItem>

          <AuthItem className="pt-1 text-center">
            <p className="text-sm text-gray-600 dark:text-gray-400">
              ¿Ya tienes cuenta?{' '}
              <Link
                href="/login"
                className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
              >
                Inicia sesión
              </Link>
            </p>
          </AuthItem>
        </AuthFields>
      </form>
    </AuthShell>
  );
}
