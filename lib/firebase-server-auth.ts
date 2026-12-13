import { createHash } from 'node:crypto';
import firebase from '../firebase-applet-config.json';

// A warm server may reuse a successful accounts:lookup for the *same* token.
// Never keep the raw bearer token, extend a hit, or trust a browser-supplied UID.
const verified = new Map<string, { uid: string; until: number }>();
const checkInterval = 60_000;
const maxChecks = 1024;

function fingerprint(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export function recentlyVerifiedUser(token: string | null): string | null {
  if (!token) return null;
  const key = fingerprint(token);
  const entry = verified.get(key);
  if (!entry) return null;
  if (entry.until > Date.now()) return entry.uid;
  verified.delete(key);
  return null;
}

function rememberVerifiedToken(token: string, uid: string) {
  // This runs only after Firebase authenticates the complete token. Its claims
  // can shorten or prevent caching, never grant access.
  try {
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    const now = Date.now();
    if (claims.sub !== uid || claims.aud !== firebase.projectId ||
        !Number.isSafeInteger(claims.exp) || claims.exp * 1000 <= now) return;
    const key = fingerprint(token);
    verified.delete(key);
    if (verified.size >= maxChecks) verified.delete(verified.keys().next().value!);
    verified.set(key, { uid, until: Math.min(claims.exp * 1000, now + checkInterval) });
  } catch {
    // A token without a usable expiry needs a live check on the next request.
  }
}

function clearVerifiedUser(uid: string) {
  for (const [key, entry] of verified) {
    if (entry.uid === uid) verified.delete(key);
  }
}

export async function verifyFirebaseUser(token: string | null): Promise<string | null> {
  if (!token) return null;
  verified.delete(fingerprint(token));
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
  if (!response.ok) return null;
  const { users } = await response.json();
  const user = users?.[0];
  if (user?.emailVerified !== true || user.disabled || typeof user.localId !== 'string' || !user.localId) return null;
  rememberVerifiedToken(token, user.localId);
  return user.localId;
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
  clearVerifiedUser(uid);
}
