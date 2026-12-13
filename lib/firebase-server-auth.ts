import { createRemoteJWKSet, decodeProtectedHeader, errors, jwtVerify } from 'jose';
import firebase from '../firebase-applet-config.json';

// Only public keys are cached. jose coalesces simultaneous cold starts and
// limits refreshes for unknown key IDs. Every request verifies its own JWT.
const keys = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
  { cacheMaxAge: 3600_000, cooldownDuration: 30_000, timeoutDuration: 5000 },
);

export async function verifyFirebaseUser(token: string | null): Promise<string | null> {
  if (!token || token.length > 16384) return null;
  try {
    const { kid, alg } = decodeProtectedHeader(token);
    if (!kid || typeof kid !== 'string' || alg !== 'RS256') return null;
  } catch {
    return null;
  }
  try {
    const { payload } = await jwtVerify(token, keys, {
      algorithms: ['RS256'],
      issuer: 'https://securetoken.google.com/' + firebase.projectId,
      audience: firebase.projectId,
      requiredClaims: ['sub', 'iat', 'exp', 'auth_time'],
    });
    const now = Math.floor(Date.now() / 1000);
    const { sub, iat, exp, auth_time: signedIn } = payload;
    if (typeof sub !== 'string' || !sub.length || sub.length > 128 ||
        payload.aud !== firebase.projectId || payload.email_verified !== true ||
        (payload.user_id !== undefined && payload.user_id !== sub) ||
        !Number.isSafeInteger(iat) || iat! > now + 30 ||
        !Number.isSafeInteger(exp) || exp! <= iat! ||
        typeof signedIn !== 'number' || !Number.isSafeInteger(signedIn) || signedIn > iat! + 30 || signedIn < 0) return null;
    return sub;
  } catch (error) {
    if (error instanceof errors.JWTInvalid || error instanceof errors.JWTClaimValidationFailed ||
        error instanceof errors.JWTExpired || error instanceof errors.JWSInvalid ||
        error instanceof errors.JWSSignatureVerificationFailed || error instanceof errors.JWKSNoMatchingKey ||
        error instanceof errors.JOSEAlgNotAllowed || error instanceof errors.JOSENotSupported) return null;
    // A failed key download is a temporary service failure, not a sign-out.
    throw error;
  }
}

// Called only for sensitive owner actions after local signature verification.
export async function confirmFirebaseUser(token: string, uid: string): Promise<boolean> {
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebase.apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: token }),
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    }
  );
  if (response.status >= 500 || response.status === 429) throw new Error('Firebase lookup unavailable.');
  if (!response.ok) return false;
  const user = (await response.json()).users?.[0];
  return user?.emailVerified === true && !user.disabled && user.localId === uid &&
    (!user.validSince || JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).auth_time >= Number(user.validSince));
}

// Only inspect the exact ID token already authenticated by accounts:lookup.
// A refreshed ID token alone does not advance the original sign-in time.
export function recentlyAuthenticated(token: string, uid: string): boolean {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    const age = Math.floor(Date.now() / 1000) - payload.auth_time;
    return payload.sub === uid && payload.aud === firebase.projectId &&
      Number.isSafeInteger(payload.auth_time) && age >= -30 && age <= 300;
  } catch {
    return false;
  }
}

export async function deleteFirebaseAccount(token: string, uid: string) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) throw new Error('Invalid profile identifier.');
  const database = 'projects/' + firebase.projectId + '/databases/' + firebase.firestoreDatabaseId;
  const profile = database + '/documents/users/' + uid;
  // Use the owner's ID token with the same Firestore rules as the browser.
  // Deleting a parent document does not cascade to the private subcollection.
  const documents = await fetch('https://firestore.googleapis.com/v1/' + database + '/documents:commit', {
    method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(8000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: [{ delete: profile + '/private/account' }, { delete: profile }] }),
  });
  if (!documents.ok) throw new Error('Could not remove profile documents.');
  const identity = await fetch(
    'https://identitytoolkit.googleapis.com/v1/accounts:delete?key=' + encodeURIComponent(firebase.apiKey),
    {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: token }),
    }
  );
  if (!identity.ok) throw new Error('Could not delete Relay sign-in.');
}
