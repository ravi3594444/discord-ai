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

type StoredObject = { name: string; generation: string };
const legacyFile = /^relay-attachments\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function listAttachmentBatch(workspaceId: string) {
  const bucket = encodeURIComponent(process.env.RELAY_ATTACHMENT_BUCKET!);
  const endpoint = 'https://storage.googleapis.com/storage/v1/b/' + bucket + '/o';
  const legacy = workspaceId === LEGACY_WORKSPACE;
  const prefix = 'relay-attachments/' + (legacy ? '' : workspaceId + '/');
  const token = await getStorageAuth().getAccessToken();
  if (!token) throw new Error('Storage credentials unavailable.');
  const url = new URL(endpoint);
  url.search = new URLSearchParams({
    prefix, versions: 'true', maxResults: '24', fields: 'nextPageToken,items(name,generation)',
    // Legacy objects were UUIDs at the root. Never delete a nested workspace.
    ...(legacy && { matchGlob: prefix + '????????-????-????-????-????????????' }),
  }).toString();
  const headers = { Authorization: 'Bearer ' + token };
  let items: StoredObject[];
  for (;;) {
    const response = await fetch(url, {
      method: 'GET', headers, cache: 'no-store', signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error('Could not list attachments.');
    const page = await response.json() as { items?: StoredObject[]; nextPageToken?: string };
    items = (page.items ?? []).filter(({ name }) => legacy ? legacyFile.test(name) : name.startsWith(prefix));
    if (items.length || !page.nextPageToken) break;
    url.searchParams.set('pageToken', page.nextPageToken);
  }
  return {
    count: items.length,
    async remove() {
      for (let i = 0; i < items.length; i += 6) {
        await Promise.all(items.slice(i, i + 6).map(async ({ name, generation }) => {
          if (!/^\d+$/.test(generation)) throw new Error('Missing object generation.');
          const object = new URL(endpoint + '/' + encodeURIComponent(name));
          object.searchParams.set('generation', generation);
          const result = await fetch(object, {
            method: 'DELETE', headers, cache: 'no-store', signal: AbortSignal.timeout(8000),
          });
          if (!result.ok && result.status !== 404) throw new Error('Could not delete attachment.');
        }));
      }
    },
  };
}
