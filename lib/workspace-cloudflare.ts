import { createLiveTicket, LIVE_PROTOCOL, validLiveWorkspace, type LivePrincipal } from './relay-live-protocol';

export function usesCloudflareWorkspace(): boolean {
  return process.env.RELAY_WORKSPACE_BACKEND === 'cloudflare';
}

function configuration(workspaceId: string) {
  const base = new URL(process.env.RELAY_CLOUDFLARE_URL ?? '');
  const local = process.env.NODE_ENV !== 'production' && ['127.0.0.1', 'localhost'].includes(base.hostname);
  const secret = process.env.RELAY_CLOUDFLARE_SECRET;
  const workspace = (process.env.RELAY_WORKSPACE_KEY || 'default') + ':' + workspaceId;
  if ((base.protocol !== 'https:' && !(local && base.protocol === 'http:')) ||
      base.username || base.password || !secret || secret.length < 32 || !validLiveWorkspace(workspace)) {
    throw new Error('Cloudflare workspace storage is not configured.');
  }
  return { base, secret, workspace };
}

export async function cloudflareWorkspaceRequest(
  workspaceId: string, resource: 'state' | 'webhook-claim' | 'changes' | 'replace' | 'invite', body?: unknown
): Promise<Response> {
  const { base, secret, workspace } = configuration(workspaceId);
  return fetch(new URL('/internal/' + workspace + '/' + resource, base), {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
}

export async function createWorkspaceLiveConnection(workspaceId: string, principal: LivePrincipal) {
  const { base, secret, workspace } = configuration(workspaceId);
  const url = new URL('/live/' + workspace, base);
  url.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
  return { url: url.href, protocol: LIVE_PROTOCOL, ticket: await createLiveTicket(workspace, principal, secret) };
}
