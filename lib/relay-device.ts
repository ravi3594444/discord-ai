import { createPublicKey, verify, type KeyObject } from 'node:crypto';

export const RELAY_DEVICE_MAX_SKEW_SECONDS = 60;
const TOKEN = /^[A-Za-z0-9_-]+$/;

function canonicalBase64Url(value: unknown, minLength: number, maxLength = minLength): Buffer | null {
  if (typeof value !== 'string' || value.length > Math.ceil(maxLength * 4 / 3) || !TOKEN.test(value)) return null;
  const bytes = Buffer.from(value, 'base64url');
  return bytes.length >= minLength && bytes.length <= maxLength && bytes.toString('base64url') === value
    ? bytes
    : null;
}

function parseDevicePublicKey(value: unknown): KeyObject | null {
  // RFC 8410 Ed25519 SPKI uses a canonical 44-byte DER encoding.
  const der = canonicalBase64Url(value, 44);
  if (!der) return null;
  try {
    const key = createPublicKey({ key: der, type: 'spki', format: 'der' });
    return key.asymmetricKeyType === 'ed25519' && key.export({ type: 'spki', format: 'der' }).equals(der)
      ? key
      : null;
  } catch {
    return null;
  }
}

export function validRelayDevicePublicKey(value: unknown): value is string {
  return parseDevicePublicKey(value) !== null;
}

export function relayDeviceTicketMessage(agentId: string, seconds: string, nonce: string): string {
  return ['relay-device-v1', 'GET', '/api/live/ticket', agentId, seconds, nonce].join('\n');
}

// This binds a live ticket to proof of key possession and limits its lifetime.
// The nonce is signed but is not server-side tracked; this is not one-time replay prevention.
export function verifyRelayDeviceTicket(
  publicKey: string | undefined,
  agentId: string,
  headers: Headers,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  if (publicKey === undefined) return true;
  const seconds = headers.get('x-relay-device-time');
  const nonce = headers.get('x-relay-device-nonce');
  const signature = canonicalBase64Url(headers.get('x-relay-device-signature'), 64);
  if (!seconds || !/^(0|[1-9][0-9]{0,11})$/.test(seconds)
      || Math.abs(nowSeconds - Number(seconds)) > RELAY_DEVICE_MAX_SKEW_SECONDS
      || !nonce || !canonicalBase64Url(nonce, 16, 32)
      || !signature) return false;
  const key = parseDevicePublicKey(publicKey);
  if (!key) return false;
  return verify(null, Buffer.from(relayDeviceTicketMessage(agentId, seconds, nonce), 'utf8'), key, signature);
}
