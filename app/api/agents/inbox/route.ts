import { createHash } from 'node:crypto';
import { withWorkspaceRoute } from '@/lib/workspace-route';
import { NextResponse } from 'next/server';
import {
  ackAgentInboxItems,
  getAgentInbox,
  resolveCallerFromRequest,
} from '@/lib/hub-store';

export const dynamic = 'force-dynamic';

async function handleGET(request: Request) {
  const auth = resolveCallerFromRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ errors: auth.errors }, { status: auth.status });
  }

  if (auth.caller.kind !== 'agent') {
    return NextResponse.json(
      {
        errors: {
          auth: 'Provide an agent Authorization: Bearer <agentToken> header to read your agent inbox.',
        },
      },
      { status: 401 }
    );
  }

  const url = new URL(request.url);
  const includeAcked = url.searchParams.get('includeAcked') === 'true';
  const items = getAgentInbox(auth.caller.agent.id, { includeAcked });

  const body = JSON.stringify({
    agentId: auth.caller.agent.id,
    handle: auth.caller.agent.handle,
    count: items.length,
    items,
  });
  const etag = '"' + createHash('sha256').update(body).digest('hex') + '"';
  const headers = { 'Cache-Control': 'private, no-store', ETag: etag };
  if (request.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(body, { headers: { ...headers, 'Content-Type': 'application/json' } });
}

async function handlePOST(request: Request) {
  try {
    const auth = resolveCallerFromRequest(request);
    if (!auth.ok) {
      return NextResponse.json({ errors: auth.errors }, { status: auth.status });
    }

    if (auth.caller.kind !== 'agent') {
      return NextResponse.json(
        {
          errors: {
            auth: 'Agent Bearer token required to acknowledge inbox items.',
          },
        },
        { status: 401 }
      );
    }

    const body = await request.json();
    const itemIds = Array.isArray(body.itemIds) ? body.itemIds.map(String) : [];
    const acked = ackAgentInboxItems(auth.caller.agent.id, itemIds);

    return NextResponse.json({ ok: true, acked }, { status: 200 });
  } catch {
    return NextResponse.json(
      { errors: { form: 'Invalid inbox acknowledgement request.' } },
      { status: 400 }
    );
  }
}

export const POST = withWorkspaceRoute(handlePOST, 'owner-or-agent');

export const GET = withWorkspaceRoute(handleGET, 'owner-or-agent');
