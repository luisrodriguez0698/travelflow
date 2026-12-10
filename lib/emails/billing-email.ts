// Correos de la suscripcion (recordatorios de pago y prueba). HTML con tablas y
// estilos en linea porque Gmail/Outlook ignoran casi todo el CSS moderno.

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function appBaseUrl(): string {
  return process.env.NEXTAUTH_URL?.replace(/\/$/, '') || 'http://localhost:3000';
}

interface BillingEmail {
  to: string;
  subject: string;
  heading: string;
  /** Parrafos en texto plano */
  paragraphs: string[];
  ctaLabel: string;
  /** Ruta interna, p. ej. "/cuenta" */
  ctaPath: string;
  tone?: 'info' | 'warn' | 'danger' | 'success';
}

const TONES = {
  info: '#2563eb',
  warn: '#d97706',
  danger: '#dc2626',
  success: '#059669',
};

function buildHtml(e: BillingEmail): string {
  const color = TONES[e.tone ?? 'info'];
  const link = escapeHtml(`${appBaseUrl()}${e.ctaPath}`);
  const body = e.paragraphs.map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#334155;">${escapeHtml(p)}</p>`).join('');
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:Segoe UI,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:32px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;">
        <tr><td style="height:6px;background:${color};"></td></tr>
        <tr><td style="padding:28px 32px 8px;">
          <p style="margin:0 0 18px;font-size:18px;font-weight:700;color:#0f172a;">✈️ TravelFlow</p>
          <h1 style="margin:0 0 16px;font-size:21px;line-height:1.3;color:#0f172a;">${escapeHtml(e.heading)}</h1>
          ${body}
        </td></tr>
        <tr><td style="padding:4px 32px 32px;">
          <a href="${link}" style="display:inline-block;background:${color};color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:10px;">${escapeHtml(e.ctaLabel)}</a>
        </td></tr>
      </table>
      <p style="margin:16px 0 0;font-size:12px;color:#94a3b8;">Recibes este correo porque tu agencia usa TravelFlow.</p>
    </td></tr>
  </table>
</body></html>`;
}

/** Envia el correo por Brevo. Nunca lanza error. */
export async function sendBillingEmail(e: BillingEmail): Promise<void> {
  if (!process.env.BREVO_API_KEY || !e.to) return;
  try {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subject: e.subject,
        htmlContent: buildHtml(e),
        to: [{ email: e.to }],
        sender: { name: 'TravelFlow', email: process.env.BREVO_SENDER_EMAIL || '' },
      }),
    });
    if (!res.ok) console.error('Brevo billing email error:', await res.text());
  } catch (error) {
    console.error('Billing email failed:', error);
  }
}
