import { extractBearerToken, hashSecret } from '@/lib/a2a-security';
import { activeWorkspaceId, resolveCallerFromRequest } from '@/lib/hub-store';
import { createWorkspaceLiveConnection, usesCloudflareWorkspace } from '@/lib/workspace-cloudflare';
import { withWorkspaceRoute } from '@/lib/workspace-route';

const connection = withWorkspaceRoute(async (request: Request) => {
  const id = activeWorkspaceId();
  const auth = resolveCallerFromRequest(request);
  if (!id || !auth.ok) return new Response(null, { status: 401 });
  const principal = auth.caller.kind === 'agent'
    ? { agentId: auth.caller.agent.id, tokenHash: hashSecret(extractBearerToken(request.headers.get('Authorization'))!) }
    : { origin: new URL(request.url).origin };
  return Response.json(await createWorkspaceLiveConnection(id, principal), { headers: { 'Cache-Control': 'no-store' } });
});

export const dynamic = 'force-dynamic';
export const GET = (request: Request) => usesCloudflareWorkspace()
  ? connection(request)
  : new Response(null, { status: 404 });
