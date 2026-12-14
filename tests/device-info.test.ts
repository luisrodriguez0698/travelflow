import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeDevice } from '../lib/device-info';

test('describeDevice reconoce equipos comunes', () => {
  assert.deepEqual(
    describeDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'),
    { kind: 'desktop', os: 'Windows', browser: 'Chrome' }
  );
  assert.deepEqual(
    describeDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'),
    { kind: 'mobile', os: 'iPhone', browser: 'Safari' }
  );
  assert.deepEqual(
    describeDevice('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'),
    { kind: 'mobile', os: 'Android', browser: 'Chrome' }
  );
  assert.deepEqual(
    describeDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0'),
    { kind: 'desktop', os: 'Windows', browser: 'Edge' }
  );
  assert.deepEqual(describeDevice(null), { kind: 'desktop', os: 'Equipo desconocido', browser: 'Navegador' });
});
