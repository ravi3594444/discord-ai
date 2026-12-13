import { createHash } from 'node:crypto';
import { getWorkspaceSnapshot, workspaceVersion } from '@/lib/hub-store';
import { withWorkspaceRoute } from '@/lib/workspace-route';
import { usesDurableWorkspace } from '@/lib/workspace-persistence';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export const GET = withWorkspaceRoute(async (request: Request) => {
  const snapshot = getWorkspaceSnapshot(usesDurableWorkspace());
  const json = JSON.stringify(snapshot);
  const revision = '"' + createHash('sha256').update(json).digest('hex') + '"';
  const version = workspaceVersion();
  const headers = { ETag: revision, 'Cache-Control': 'private, no-store',
    ...(version && { 'X-Relay-Version': version }) };
  if (request.headers.get('if-none-match') === revision) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(json, { headers: { ...headers, 'Content-Type': 'application/json' } });
}, 'owner', 'cached-read');
