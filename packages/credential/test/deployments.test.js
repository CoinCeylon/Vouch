import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pointFromWire } from '../src/index.js';
import testKeys from '../fixtures/test-issuer-keys.json' with { type: 'json' };

const p3 = JSON.parse(readFileSync(new URL('../deployments/preprod-p3.json', import.meta.url)));

test('P3 deployment file: Preprod, A\'s public keys on the curve, not the test keys, no secrets', () => {
  assert.equal(p3.network, 'preprod');
  for (const c of ['email', 'sms']) {
    assert.doesNotThrow(() => pointFromWire(p3.issuerPublicKeys[c]), c);
    assert.notEqual(p3.issuerPublicKeys[c].x, testKeys[c].publicKey.x, `${c} must not be the TEST-ONLY key`);
  }
  assert.notEqual(p3.issuerPublicKeys.email.x, p3.issuerPublicKeys.sms.x, 'email and sms keys differ');
  assert.ok(p3.contractAddress === null || /^[0-9a-f]{64}$/.test(p3.contractAddress));
  assert.doesNotMatch(JSON.stringify(p3), /secret|private_?key|"sk"/i);
});
