import { generateKeyPairSync, sign } from 'node:crypto';
import firebase from '../firebase-applet-config.json' with { type: 'json' };

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const header = { alg: 'RS256', kid: 'test-key' };
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

export function keyResponse() {
  return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), ...header, use: 'sig' }] });
}

export function testToken(uid: string, overrides: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  const input = encode(header) + '.' + encode({
    sub: uid, aud: firebase.projectId, iss: 'https://securetoken.google.com/' + firebase.projectId,
    auth_time: now, iat: now, exp: now + 3600, email_verified: true, ...overrides,
  });
  return input + '.' + sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url');
}
