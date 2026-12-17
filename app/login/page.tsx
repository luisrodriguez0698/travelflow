'use client';

import { useState, useEffect } from 'react';
import { signIn, signOut } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Plane, Loader2, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { clearPrivateCache } from '@/lib/clear-private-cache';
import { AuthShell, AuthFields, AuthItem, AuthError } from '@/components/auth/auth-shell';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // Verificacion en dos pasos: despues de la contraseña se pide el codigo de la app
  const [needCode, setNeedCode] = useState(false);
  const [code, setCode] = useState('');

  // Llega aqui desde el dashboard cuando su usuario fue desactivado o eliminado
  useEffect(() => {
    // Todos los cierres de sesion terminan aqui: borra lo que guardo la app
    void clearPrivateCache();
    const params = new URLSearchParams(window.location.search);
    if (params.get('disabled')) {
      setError('Tu usuario está desactivado. Contacta al administrador de tu agencia.');
      signOut({ redirect: false });
    } else if (params.get('expired')) {
      setError('Tu sesión se cerró (cambio de contraseña o cierre de sesión en todos los equipos). Vuelve a entrar.');
      signOut({ redirect: false });
    } else if (params.get('closed')) {
      setError('Se cerró tu sesión en este equipo desde otro dispositivo. Si no fuiste tú, cambia tu contraseña.');
      signOut({ redirect: false });
    } else if (params.get('changed')) {
      setError('Listo: cerramos tu sesión en todos los equipos. Entra de nuevo.');
      signOut({ redirect: false });
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const result = await signIn('credentials', {
        email,
        password,
        code: needCode ? code : '',
        redirect: false,
      });

      if (result?.error === 'TWO_FACTOR_REQUIRED') {
        setNeedCode(true);
        setCode('');
      } else if (result?.error) {
        // 'CredentialsSignin' = email/contraseña incorrectos; otros son mensajes
        // propios lanzados en authorize (usuario desactivado, rate limit)
        setError(result.error === 'CredentialsSignin' ? 'Credenciales inválidas' : result.error);
      } else {
        router.push('/dashboard');
        router.refresh();
      }
    } catch (err) {
      setError('Error al iniciar sesión');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell mode="login" title="NIIX" subtitle="Inicia sesión en tu agencia">
      <form onSubmit={handleSubmit}>
        <AuthFields className="space-y-5">
          <AuthError message={error} />

          {needCode ? (
            <>
              <AuthItem className="space-y-3 text-center">
                <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
                  <ShieldCheck className="h-6 w-6" />
                </span>
                <div>
                  <p className="font-semibold">Verificación en dos pasos</p>
                  <p className="text-sm text-muted-foreground">Abre tu app de códigos (Google Authenticator u otra) y escribe el código de 6 dígitos de NIIX.</p>
                </div>
                <Input
                  id="code"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 12))}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  placeholder="123 456"
                  className="text-center text-2xl tracking-[0.4em]"
                  disabled={loading}
                  required
                />
                <p className="text-xs text-muted-foreground">¿Perdiste tu celular? Escribe uno de tus códigos de respaldo (como ABCD-EFGH).</p>
              </AuthItem>
              <AuthItem>
                <Button type="submit" variant="gradient" className="w-full" disabled={loading || code.replace(/\s/g, '').length < 6}>
                  {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />}
                  Verificar y entrar
                </Button>
              </AuthItem>
              <AuthItem className="text-center">
                <button type="button" className="text-sm text-blue-600 hover:underline dark:text-blue-400" onClick={() => { setNeedCode(false); setCode(''); setError(''); }}>
                  Usar otra cuenta
                </button>
              </AuthItem>
            </>
          ) : (
          <>
          <AuthItem className="space-y-2">
            <Label htmlFor="email">Correo electrónico</Label>
            <Input
              id="email"
              type="email"
              placeholder="tu@email.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={loading}
            />
          </AuthItem>

          <AuthItem className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="password">Contraseña</Label>
              <Link
                href="/forgot-password"
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
              >
                ¿Olvidaste tu contraseña?
              </Link>
            </div>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? 'text' : 'password'}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                disabled={loading}
                className="pr-10"
              />
              <button
                type="button"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                onClick={() => setShowPassword(!showPassword)}
                tabIndex={-1}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </AuthItem>

          <AuthItem>
            <Button type="submit" variant="gradient" className="group w-full" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Iniciando sesión...
                </>
              ) : (
                <>
                  Iniciar sesión
                  <Plane className="ml-2 h-4 w-4 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-1" />
                </>
              )}
            </Button>
          </AuthItem>

          <AuthItem className="pt-1 text-center">
            <p className="text-sm text-gray-600 dark:text-gray-400">
              ¿No tienes cuenta?{' '}
              <Link
                href="/register"
                className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
              >
                Registra tu agencia
              </Link>
            </p>
          </AuthItem>
          </>
          )}
        </AuthFields>
      </form>
    </AuthShell>
  );
}
