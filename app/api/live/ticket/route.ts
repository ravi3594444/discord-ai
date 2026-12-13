import { extractBearerToken, hashSecret } from '@/lib/a2a-security';
import { activeWorkspaceId, resolveCallerFromRequest } from '@/lib/hub-store';
import { createWorkspaceLiveConnection, usesCloudflareWorkspace } from '@/lib/workspace-cloudflare';
import { withWorkspaceRoute } from '@/lib/workspace-route';

function browserOrigin(request: Request) {
  const origin = new URL(request.url);
  // Next can normalize the incoming hostname (e.g. 127.0.0.1 to localhost).
  // Only use a browser-supplied origin when it matches the actual HTTP Host.
  const source = request.headers.get('origin') || request.headers.get('referer');
  if (source) {
    try {
      const browser = new URL(source);
      if (browser.host === request.headers.get('host') &&
          (browser.protocol === 'https:' || browser.protocol === origin.protocol)) return browser.origin;
    } catch { /* Use the server origin for malformed headers. */ }
  }
  return origin.origin;
}

const connection = withWorkspaceRoute(async (request: Request) => {
  const id = activeWorkspaceId();
  const auth = resolveCallerFromRequest(request);
  if (!id || !auth.ok) return new Response(null, { status: 401 });
  const principal = auth.caller.kind === 'agent'
    ? { agentId: auth.caller.agent.id, tokenHash: hashSecret(extractBearerToken(request.headers.get('Authorization'))!) }
    : { origin: browserOrigin(request) };
  return Response.json(await createWorkspaceLiveConnection(id, principal), { headers: { 'Cache-Control': 'no-store' } });
}, 'owner-or-agent', 'cached-read');

export const dynamic = 'force-dynamic';
export const maxDuration = 30;
export const GET = (request: Request) => usesCloudflareWorkspace()
  ? connection(request)
  : new Response(null, { status: 404 });
