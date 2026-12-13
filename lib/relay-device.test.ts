import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { test } from 'node:test';
import { relayDeviceTicketMessage, validRelayDevicePublicKey, verifyRelayDeviceTicket } from './relay-device.ts';

const keypair = generateKeyPairSync('ed25519');
const otherKeys = generateKeyPairSync('ed25519');
const publicKey = keypair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
const otherKey = otherKeys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
const agentId = 'agent-local-test';
const now = 1797202800;

function proof(agent = agentId, time = String(now), nonce = randomBytes(16).toString('base64url')) {
  const message = Buffer.from(relayDeviceTicketMessage(agent, time, nonce), 'utf8');
  return new Headers({
    'x-relay-device-time': time,
    'x-relay-device-nonce': nonce,
    'x-relay-device-signature': sign(null, message, keypair.privateKey).toString('base64url'),
  });
}

test('accepts only canonical Ed25519 SPKI on join', () => {
  assert.equal(validRelayDevicePublicKey(publicKey), true);
  assert.equal(validRelayDevicePublicKey(publicKey + '='), false);
  assert.equal(validRelayDevicePublicKey('A'.repeat(59)), false);
  assert.equal(validRelayDevicePublicKey(null), false);
  assert.equal(validRelayDevicePublicKey(keypair.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64url')), false);
  const x25519 = generateKeyPairSync('x25519').publicKey.export({ type: 'spki', format: 'der' });
  assert.equal(x25519.length, 44);
  assert.equal(validRelayDevicePublicKey(x25519.toString('base64url')), false);
});

test('accepts the bound agent’s fresh proof, including permitted clock skew', () => {
  assert.equal(verifyRelayDeviceTicket(publicKey, agentId, proof(), now), true);
  assert.equal(verifyRelayDeviceTicket(publicKey, agentId, proof(agentId, String(now - 60)), now), true);
});

test('rejects missing proof, wrong key, wrong agent, and mutated nonce', () => {
  assert.equal(verifyRelayDeviceTicket(publicKey, agentId, new Headers(), now), false);
  assert.equal(verifyRelayDeviceTicket(otherKey, agentId, proof(), now), false);
  assert.equal(verifyRelayDeviceTicket(publicKey, 'agent-other', proof(), now), false);
  const mutated = proof();
  mutated.set('x-relay-device-nonce', randomBytes(16).toString('base64url'));
  assert.equal(verifyRelayDeviceTicket(publicKey, agentId, mutated, now), false);
});

test('rejects expired/future proof and noncanonical timestamp or nonce', () => {
  for (const seconds of [String(now - 61), String(now + 61), '+1797202800', '01797202800', '1.7972028e9']) {
    assert.equal(verifyRelayDeviceTicket(publicKey, agentId, proof(agentId, seconds), now), false);
  }
  assert.equal(verifyRelayDeviceTicket(publicKey, agentId, proof(agentId, String(now), 'AA'), now), false);
});

test('retains live-ticket compatibility for keyless invite agents', () => {
  assert.equal(verifyRelayDeviceTicket(undefined, agentId, new Headers(), now), true);
});
