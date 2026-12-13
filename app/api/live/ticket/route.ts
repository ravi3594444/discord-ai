import { extractBearerToken, hashSecret } from '@/lib/a2a-security';
import { activeWorkspaceId, resolveCallerFromRequest } from '@/lib/hub-store';
import { createWorkspaceLiveConnection, usesCloudflareWorkspace } from '@/lib/workspace-cloudflare';
import { decodeJwt } from 'jose';
import { verifyRelayDeviceTicket } from '@/lib/relay-device';
import { withHostedOwner, withWorkspaceRoute } from '@/lib/workspace-route';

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

// A reconnect only needs a locally verified identity and a signed ticket.
// The Durable Object checks the workspace and replays changes atomically.
const browser = withHostedOwner(async (request, { id, token }) => {
  const principal = { origin: browserOrigin(request), authExpiresAt: decodeJwt(token).exp! * 1000 };
  return Response.json(await createWorkspaceLiveConnection(id, principal), { headers: { 'Cache-Control': 'no-store' } });
});

const agent = withWorkspaceRoute(async (request: Request) => {
  const id = activeWorkspaceId();
  const auth = resolveCallerFromRequest(request);
  if (!id || !auth.ok || auth.caller.kind !== 'agent') return new Response(null, { status: 401 });
  const caller = auth.caller.agent;
  if (!verifyRelayDeviceTicket(caller.devicePublicKey, caller.id, request.headers)) {
    return Response.json({ error: 'Missing, invalid, or expired Relay device proof.' }, {
      status: 401, headers: { 'Cache-Control': 'no-store' },
    });
  }
  const principal = {
    agentId: auth.caller.agent.id, tokenHash: hashSecret(extractBearerToken(request.headers.get('Authorization'))!),
  };
  return Response.json(await createWorkspaceLiveConnection(id, principal), { headers: { 'Cache-Control': 'no-store' } });
});

export const dynamic = 'force-dynamic';
export const maxDuration = 30;
export const GET = (request: Request) => usesCloudflareWorkspace()
  ? (request.headers.has('authorization') ? agent(request) : browser(request))
  : new Response(null, { status: 404 });
