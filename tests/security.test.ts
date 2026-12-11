// Verificacion en dos pasos e importacion de clientes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyTotp, newRecoveryCodes, consumeRecoveryCode } from '../lib/totp';
import { dateCell, phoneCell, guessMapping, parseCsv } from '../lib/client-import';

// Vector oficial RFC 6238 (secreto ASCII "12345678901234567890")
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

test('2FA: codigos del estandar TOTP', () => {
  assert.equal(verifyTotp(RFC_SECRET, '287082', 59_000), true);
  assert.equal(verifyTotp(RFC_SECRET, '081804', 1111111109_000), true);
  assert.equal(verifyTotp(RFC_SECRET, '123456', 59_000), false);
  assert.equal(verifyTotp(RFC_SECRET, 'abcdef', 59_000), false);
  // Un periodo de 30 s mas tarde ya no sirve (solo se tolera +-1)
  assert.equal(verifyTotp(RFC_SECRET, '287082', 59_000 + 90_000), false);
});

test('2FA: codigos de respaldo de un solo uso', () => {
  const { plain, hashed } = newRecoveryCodes();
  assert.equal(plain.length, 8);
  const left = consumeRecoveryCode(hashed, plain[0].toLowerCase());
  assert.ok(left);
  assert.equal(left!.length, 7);
  assert.equal(consumeRecoveryCode(left!, plain[0]), null);
});

test('importar: fechas de Excel y de Mexico', () => {
  assert.equal(dateCell('15/03/1985'), '1985-03-15');
  assert.equal(dateCell('1985-03-15'), '1985-03-15');
  assert.equal(dateCell('31/02/2020'), '');
  assert.equal(dateCell(new Date(Date.UTC(1990, 5, 1))), '1990-06-01');
  assert.equal(dateCell(''), '');
});

test('importar: telefonos', () => {
  assert.equal(phoneCell('961 123 4567'), '+52 9611234567');
  assert.equal(phoneCell('529611234567'), '+52 9611234567');
  assert.equal(phoneCell(''), '');
  assert.equal(phoneCell('12345'), null);
});

test('importar: columnas y CSV', () => {
  const m = guessMapping(['Nombre completo', 'Celular', 'E-mail', 'Vigencia pasaporte', 'Pasaporte']);
  assert.equal(m.fullName, 0);
  assert.equal(m.phone, 1);
  assert.equal(m.email, 2);
  assert.equal(m.passportExpiresAt, 3);
  assert.equal(m.passport, 4);
  assert.deepEqual(parseCsv('a;b\r\n"x;1";"di ""hola"""\r\n'), [['a', 'b'], ['x;1', 'di "hola"']]);
});
