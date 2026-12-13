import type { Message, WorkspaceSnapshot } from './a2a-types';
import { applyDelta, incomingMessages, type WorkspaceDelta } from './workspace-sync';

export type WorkspaceRead = {
  snapshot: WorkspaceSnapshot;
  version: number;
  etag: string | null;
  incoming?: Message[];
};

// A first load can involve a 5s identity lookup, an 8s read and an 8s
// conditional create. Give each HTTP request its own budget, including a
// snapshot requested after an incremental sync gap.
export function workspaceRequestSignal(session: AbortSignal) {
  return AbortSignal.any([session, AbortSignal.timeout(25_000)]);
}

export async function readWorkspace(
  previous: WorkspaceRead | null, token: string, signal: AbortSignal
): Promise<WorkspaceRead | Response> {
  const headers = new Headers({ 'x-firebase-id-token': token });
  if (previous?.version) {
    const response = await fetch('/api/state/changes?since=' + previous.version, {
      headers, signal: workspaceRequestSignal(signal), cache: 'no-store',
    });
    if (response.status === 204) return response;
    if (response.ok) {
      try {
        const deltas: WorkspaceDelta[] = await response.json();
        let { snapshot, version } = previous;
        const incoming: Message[] = [];
        for (const delta of deltas) {
          if (delta.version !== ++version) throw new Error('Missing commit.');
          snapshot = applyDelta(snapshot, delta);
          incoming.push(...incomingMessages(delta));
        }
        return { snapshot, version, etag: null, incoming };
      } catch {
        // An incompatible release or an incomplete batch requires a fresh baseline.
      }
    } else if (response.status !== 409 && response.status !== 404) {
      return response;
    }
  } else if (previous?.etag) {
    headers.set('If-None-Match', previous.etag);
  }
  const response = await fetch('/api/state', {
    headers, signal: workspaceRequestSignal(signal), cache: 'no-store',
  });
  if (!response.ok) return response;
  return {
    snapshot: await response.json(),
    version: Number(response.headers.get('X-Relay-Version')) || 0,
    etag: response.headers.get('etag'),
  };
}
