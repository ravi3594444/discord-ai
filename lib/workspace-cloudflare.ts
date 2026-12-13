import { createLiveTicket, LIVE_PROTOCOL, validLiveWorkspace, type LivePrincipal } from './relay-live-protocol';
import { WorkspaceServiceError } from './workspace-errors';

export function usesCloudflareWorkspace(): boolean {
  return process.env.RELAY_WORKSPACE_BACKEND === 'cloudflare';
}

function configuration(workspaceId: string) {
  // Cloudflare displays its production workers.dev hostname without a scheme.
  const address = process.env.RELAY_CLOUDFLARE_URL?.trim() ?? '';
  const bareWorkerHost = /^[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev\/?$/i.test(address);
  let base: URL;
  try {
    base = new URL(bareWorkerHost ? 'https://' + address : address);
  } catch {
    throw new WorkspaceServiceError('WORKER_URL');
  }
  const local = process.env.NODE_ENV !== 'production' && ['127.0.0.1', 'localhost'].includes(base.hostname);
  if ((base.protocol !== 'https:' && !(local && base.protocol === 'http:')) ||
      base.username || base.password || base.hostname.includes('*')) {
    throw new WorkspaceServiceError('WORKER_URL');
  }
  const secret = process.env.RELAY_CLOUDFLARE_SECRET?.trimEnd();
  if (!secret || secret.length < 32 || /[\r\n]/.test(secret)) throw new WorkspaceServiceError('WORKER_SECRET');
  const workspace = (process.env.RELAY_WORKSPACE_KEY || 'default').trim() + ':' + workspaceId;
  if (!validLiveWorkspace(workspace)) throw new WorkspaceServiceError('WORKSPACE_KEY');
  return { base, secret, workspace };
}

export async function cloudflareWorkspaceRequest(
  workspaceId: string, resource: 'state' | 'webhook-claim' | 'changes' | 'replace' | 'invite', body?: unknown
): Promise<Response> {
  const { base, secret, workspace } = configuration(workspaceId);
  const signal = AbortSignal.timeout(8000);
  const response = await fetch(new URL('/internal/' + workspace + '/' + resource, base), {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    redirect: 'manual',
    signal,
  }).catch(() => {
    throw new WorkspaceServiceError(signal.aborted ? 'WORKER_TIMEOUT' : 'WORKER_NETWORK');
  });
  // The caller handles version conflicts and a missing changes route during rollout.
  const status = response.status;
  const conflict = status === 409 && body !== undefined && (resource === 'state' || resource === 'replace');
  if (response.ok || conflict || (resource === 'changes' && status === 404)) return response;
  if (status === 401) throw new WorkspaceServiceError('WORKER_AUTH', status);
  if (status === 403 || (status >= 300 && status < 400)) throw new WorkspaceServiceError('WORKER_ACCESS', status);
  if (status === 404) throw new WorkspaceServiceError('WORKER_ROUTE', status);
  throw new WorkspaceServiceError(body === undefined || resource === 'changes' ? 'WORKER_READ' : 'WORKER_WRITE', status);
}

export async function createWorkspaceLiveConnection(workspaceId: string, principal: LivePrincipal) {
  const { base, secret, workspace } = configuration(workspaceId);
  const url = new URL('/live/' + workspace, base);
  url.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
  return { url: url.href, protocol: LIVE_PROTOCOL, ticket: await createLiveTicket(workspace, principal, secret) };
}
