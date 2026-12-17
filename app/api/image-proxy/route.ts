import { NextRequest, NextResponse } from 'next/server';
import { SAFE_IMAGE_TYPES, allowedFileHosts } from '@/lib/file-hosts';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 15 * 1024 * 1024;

export async function GET(request: NextRequest) {
  const src = request.nextUrl.searchParams.get('url');
  if (!src) {
    return NextResponse.json({ error: 'url is required' }, { status: 400 });
  }

  let target: URL;
  try {
    target = new URL(src);
  } catch {
    return NextResponse.json({ error: 'Invalid url' }, { status: 400 });
  }

  // Solo servidores conocidos: evita usarlo de puente hacia otros (SSRF)
  if (target.protocol !== 'https:' || !allowedFileHosts().includes(target.host)) {
    return NextResponse.json({ error: 'Host not allowed' }, { status: 403 });
  }

  // redirect: 'error' → una redireccion no puede llevarlo a otro servidor
  const res = await fetch(target.toString(), { redirect: 'error' }).catch(() => null);
  if (!res || !res.ok || !res.body) {
    return NextResponse.json({ error: 'Failed to fetch image' }, { status: 502 });
  }

  // Solo imagenes normales: un SVG o HTML servido desde nuestro dominio
  // podria ejecutar codigo con la sesion de quien lo abre (XSS)
  const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!SAFE_IMAGE_TYPES.has(type)) {
    return NextResponse.json({ error: 'Unsupported file type' }, { status: 415 });
  }
  const length = Number(res.headers.get('content-length') || 0);
  if (length > MAX_BYTES) {
    return NextResponse.json({ error: 'File too large' }, { status: 413 });
  }

  return new NextResponse(res.body, {
    headers: {
      'Content-Type': type,
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
}
