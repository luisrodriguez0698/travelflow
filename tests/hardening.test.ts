// Endurecimiento: servidores de archivos permitidos, clave del cron y topes de intentos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAFE_IMAGE_TYPES, isAllowedFileUrl } from '../lib/file-hosts';
import { cronAuthorized } from '../lib/cron-auth';
import { rateLimit, rateLimitPeek } from '../lib/rate-limit';

test('archivos: solo https y servidores conocidos', () => {
  process.env.R2_PUBLIC_URL = 'https://files.ejemplo.com';
  assert.equal(isAllowedFileUrl('https://files.ejemplo.com/tenants/a/logo.png'), true);
  assert.equal(isAllowedFileUrl('https://gsxw2i31kz.ufs.sh/f/abc'), true);
  assert.equal(isAllowedFileUrl('http://files.ejemplo.com/logo.png'), false); // sin https
  assert.equal(isAllowedFileUrl('https://evil.com/logo.png'), false);
  assert.equal(isAllowedFileUrl('https://files.ejemplo.com.evil.com/x'), false);
  assert.equal(isAllowedFileUrl('javascript:alert(1)'), false);
  assert.equal(isAllowedFileUrl('no es url'), false);
});

test('archivos: SVG no es imagen segura', () => {
  assert.equal(SAFE_IMAGE_TYPES.has('image/png'), true);
  assert.equal(SAFE_IMAGE_TYPES.has('image/svg+xml'), false);
  assert.equal(SAFE_IMAGE_TYPES.has('text/html'), false);
});

test('cron: solo con la clave exacta en el encabezado', () => {
  process.env.CRON_SECRET = 'clave-de-prueba-123';
  assert.equal(cronAuthorized(new Headers({ 'x-cron-secret': 'clave-de-prueba-123' })), true);
  assert.equal(cronAuthorized(new Headers({ 'x-cron-secret': 'clave-de-prueba-124' })), false);
  assert.equal(cronAuthorized(new Headers({ 'x-cron-secret': 'clave' })), false);
  assert.equal(cronAuthorized(new Headers()), false);
  delete process.env.CRON_SECRET;
  // Sin clave configurada nadie entra (ni con encabezado vacio)
  assert.equal(cronAuthorized(new Headers({ 'x-cron-secret': '' })), false);
});

test('limite: rateLimitPeek consulta sin contar', () => {
  const key = `prueba-peek-${Date.now()}`;
  for (let i = 0; i < 10; i++) assert.equal(rateLimitPeek(key, 3).allowed, true); // consultar no gasta
  rateLimit(key, 3, 60_000);
  rateLimit(key, 3, 60_000);
  assert.equal(rateLimitPeek(key, 3).allowed, true);
  rateLimit(key, 3, 60_000);
  const blocked = rateLimitPeek(key, 3);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0);
});
