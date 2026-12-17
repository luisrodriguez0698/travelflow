import Link from 'next/link';
import { CheckCircle2, XCircle } from 'lucide-react';
import { confirmEmail } from '@/lib/email-verify';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Confirmar correo · NIIX', robots: { index: false } };

export default async function VerifyEmailPage(props: { searchParams: Promise<{ token?: string }> }) {
  const searchParams = await props.searchParams;
  const ok = await confirmEmail(typeof searchParams.token === 'string' ? searchParams.token : '');
  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/50 p-4">
      <div className="w-full max-w-sm space-y-4 rounded-2xl border bg-card p-8 text-center shadow-sm">
        {ok ? (
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
        ) : (
          <XCircle className="mx-auto h-12 w-12 text-red-500" />
        )}
        <h1 className="text-xl font-bold">{ok ? '¡Correo confirmado!' : 'Este link ya no funciona'}</h1>
        <p className="text-sm text-muted-foreground">
          {ok
            ? 'Gracias. Ya podemos avisarte de pagos y recordatorios.'
            : 'Puede que ya lo hayas usado o que pediste uno nuevo. Entra a NIIX y, si aún aparece el aviso, pide que te lo reenviemos.'}
        </p>
        <Link href="/dashboard" className="inline-block rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
          Ir a NIIX
        </Link>
      </div>
    </div>
  );
}
