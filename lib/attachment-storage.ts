import { GoogleAuth } from 'google-auth-library';
import { verifyFirebaseUser } from './firebase-server-auth';
import { activeWorkspaceId, isVerifiedWorkspaceOwner } from './hub-store';
import { LEGACY_WORKSPACE } from './workspace-identity';
import { usesDurableWorkspace } from './workspace-persistence';

let storageAuth: GoogleAuth | undefined;

function getStorageAuth(): GoogleAuth {
  if (!storageAuth) {
    const configured = process.env.RELAY_GOOGLE_CREDENTIALS_JSON;
    storageAuth = new GoogleAuth({
      credentials: configured ? JSON.parse(configured) : undefined,
      scopes: ['https://www.googleapis.com/auth/devstorage.read_write'],
    });
  }
  return storageAuth;
}

export async function isAttachmentOwner(token: string | null): Promise<boolean> {
  if (usesDurableWorkspace()) return isVerifiedWorkspaceOwner();
  const owner = process.env.RELAY_WORKSPACE_OWNER_UID;
  return Boolean(owner && await verifyFirebaseUser(token) === owner);
}

export function filesConfigured(): boolean {
  return Boolean(process.env.RELAY_ATTACHMENT_BUCKET &&
    (usesDurableWorkspace() || process.env.RELAY_WORKSPACE_OWNER_UID));
}

export async function attachmentStorage(
  method: 'POST' | 'GET' | 'DELETE',
  id: string,
  file?: File
): Promise<Response> {
  const bucket = encodeURIComponent(process.env.RELAY_ATTACHMENT_BUCKET ?? '');
  const workspace = activeWorkspaceId();
  const prefix = workspace && workspace !== LEGACY_WORKSPACE ? workspace + '/' : '';
  const name = 'relay-attachments/' + prefix + id;
  const upload = new URL(`https://storage.googleapis.com/upload/storage/v1/b/${bucket}/o`);
  upload.search = new URLSearchParams({ uploadType: 'media', name, ifGenerationMatch: '0' }).toString();
  const object = new URL(`https://storage.googleapis.com/storage/v1/b/${bucket}/o/${encodeURIComponent(name)}`);
  if (method === 'GET') object.searchParams.set('alt', 'media');
  const token = await getStorageAuth().getAccessToken();
  if (!token) throw new Error('Storage credentials unavailable.');
  return fetch(method === 'POST' ? upload : object, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(file && { 'Content-Type': 'application/octet-stream' }),
    },
    body: file,
    signal: AbortSignal.timeout(15000),
  });
}
