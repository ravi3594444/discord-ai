import type { WorkspaceRead } from './workspace-client';

const store = 'snapshots';
let database: Promise<IDBDatabase> | undefined;

function open() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('relay-chat-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(store);
    request.onsuccess = () => resolve(request.result);
    request.onerror = request.onblocked = () => reject(new Error('Cache unavailable.'));
  });
}

export async function cachedWorkspace(uid: string): Promise<WorkspaceRead | null> {
  try {
    const db = await open();
    return await new Promise<WorkspaceRead | null>((resolve, reject) => {
      const get = db.transaction(store).objectStore(store).get(uid);
      get.onsuccess = () => {
        const read = get.result;
        resolve(read?.snapshot?.rooms?.length && Number.isSafeInteger(read.version) ? read : null);
      };
      get.onerror = () => reject(get.error);
    });
  } catch { return null; }
}

// Store a consistent snapshot and cursor together, without bearer tokens,
// join credentials, private webhook endpoints, trigger payloads or file bytes.
export async function cacheWorkspace(uid: string, { snapshot, version }: WorkspaceRead) {
  if (!version) return;
  try {
    const db = await open();
    const items = db.transaction(store, 'readwrite').objectStore(store);
    const current = items.get(uid);
    current.onsuccess = () => {
      if (current.result?.version >= version) return;
      items.put({ version, etag: null, snapshot: {
        ...snapshot, inviteCode: '',
        participants: snapshot.participants.map(({ webhookUrl: _url, inviteCode: _code, ...participant }) => participant),
        triggers: snapshot.triggers.map(event => ({ ...event, payload: null })),
      } }, uid);
    };
  } catch { /* Private mode or quota limits must not interrupt live chat. */ }
}

// A reload hint is never a credential. Only show the read-only preview in a
// tab that previously opened this account and still matches the browser session.
const active = 'relay-active-user';

export function previousWorkspaceUser() {
  try {
    const uid = sessionStorage.getItem(active);
    return uid && localStorage.getItem(active) === uid ? uid : null;
  } catch { return null; }
}

export function markWorkspaceUser(uid: string | null) {
  try {
    const previous = localStorage.getItem(active);
    if (previous && previous !== uid) void forgetWorkspace(previous);
    if (uid) {
      localStorage.setItem(active, uid);
      sessionStorage.setItem(active, uid);
    }
  } catch { /* A blocked cache just disables the preview. */ }
}

export async function forgetWorkspace(uid: string) {
  try {
    if (localStorage.getItem(active) === uid) localStorage.removeItem(active);
    if (sessionStorage.getItem(active) === uid) sessionStorage.removeItem(active);
    localStorage.removeItem('relay-profile:' + uid);
  } catch { /* Storage disabled. */ }
  try {
    const db = await open();
    await new Promise<void>(resolve => {
      const transaction = db.transaction(store, 'readwrite');
      transaction.objectStore(store).delete(uid);
      transaction.oncomplete = transaction.onabort = () => resolve();
    });
  } catch { /* Cache unavailable. */ }
}
