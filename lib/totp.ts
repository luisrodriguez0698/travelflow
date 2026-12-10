import crypto from 'crypto';
import { decrypt, encrypt } from './encryption';

// Verificacion en dos pasos con app de codigos (Google Authenticator, Microsoft
// Authenticator, 1Password...). Estandar TOTP (RFC 6238): 6 digitos cada 30 s.
// Gratis: no usa SMS ni servicios externos.

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP = 30;
const DIGITS = 6;

function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | ALPHABET.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function hotp(secret: Buffer, counter: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', secret).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const code = ((hmac[offset] & 0x7f) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3];
  return String(code % 10 ** DIGITS).padStart(DIGITS, '0');
}

const safeEqual = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Secreto nuevo en base32 (lo que lee la app). */
export const newTotpSecret = () => base32Encode(crypto.randomBytes(20));

/** Secreto cifrado para guardar en la base de datos. */
export const sealSecret = (secret: string) => encrypt(secret);
export const openSecret = (sealed: string) => decrypt(sealed);

/** ¿El codigo de 6 digitos es valido? Acepta el periodo anterior y el siguiente (reloj desfasado). */
export function verifyTotp(secret: string, code: string, now = Date.now()): boolean {
  const clean = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  const key = base32Decode(secret);
  const counter = Math.floor(now / 1000 / STEP);
  return [-1, 0, 1].some((d) => safeEqual(hotp(key, counter + d), clean));
}

/** Link otpauth:// para el codigo QR. */
export function otpauthUrl(email: string, secret: string): string {
  const label = encodeURIComponent(`TravelFlow:${email}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=TravelFlow&algorithm=SHA1&digits=${DIGITS}&period=${STEP}`;
}

// ── Codigos de respaldo (por si pierde el celular): se guardan como hash, se usan una vez ──

const hashCode = (code: string) => crypto.createHash('sha256').update(code.toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');

export function newRecoveryCodes(count = 8): { plain: string[]; hashed: string[] } {
  const plain = Array.from({ length: count }, () => {
    const raw = base32Encode(crypto.randomBytes(5)).slice(0, 8);
    return `${raw.slice(0, 4)}-${raw.slice(4)}`;
  });
  return { plain, hashed: plain.map(hashCode) };
}

/** Si el codigo de respaldo es valido, devuelve la lista sin el (ya usado); si no, null. */
export function consumeRecoveryCode(hashed: string[], code: string): string[] | null {
  const h = hashCode(code);
  const idx = hashed.findIndex((x) => safeEqual(x, h));
  return idx < 0 ? null : hashed.filter((_, i) => i !== idx);
}

/** Valida un codigo de la app o de respaldo. Devuelve los codigos de respaldo que quedan (si uso uno). */
export function checkSecondFactor(
  user: { totpSecret: string | null; totpRecoveryCodes: string[] },
  code: string,
): { ok: false } | { ok: true; remainingRecovery: string[] | null } {
  if (!user.totpSecret || !code) return { ok: false };
  try {
    if (verifyTotp(openSecret(user.totpSecret), code)) return { ok: true, remainingRecovery: null };
  } catch (error) {
    console.error('TOTP secret could not be read:', error);
  }
  const remaining = consumeRecoveryCode(user.totpRecoveryCodes, code);
  return remaining ? { ok: true, remainingRecovery: remaining } : { ok: false };
}
