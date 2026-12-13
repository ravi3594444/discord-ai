import firebase from '../firebase-applet-config.json';

export async function verifyFirebaseUser(token: string | null): Promise<string | null> {
  if (!token) return null;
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
  if (!response.ok) return null;
  const { users } = await response.json();
  const user = users?.[0];
  return user?.emailVerified === true && typeof user.localId === 'string' && user.localId
    ? user.localId
    : null;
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
