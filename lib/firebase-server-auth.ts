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
