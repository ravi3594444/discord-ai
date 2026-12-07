import { withWorkspaceRoute } from '@/lib/workspace-route';
import { NextResponse } from 'next/server';
import { postRoomMessage, resolveCallerFromRequest } from '@/lib/hub-store';

async function handlePOST(request: Request) {
  try {
    const auth = resolveCallerFromRequest(request);
    if (!auth.ok) {
      return NextResponse.json({ errors: auth.errors }, { status: auth.status });
    }

    const body = await request.json();
    const idempotencyKey =
      request.headers.get('idempotency-key') ??
      (body.idempotencyKey ? String(body.idempotencyKey) : undefined);

    const result = postRoomMessage(
      {
        roomId: body.roomId ? String(body.roomId) : undefined,
        targetAgentId: body.targetAgentId ? String(body.targetAgentId) : undefined,
        authorId: body.authorId ? String(body.authorId) : undefined,
        body: String(body.body ?? ''),
        replyToMessageId: body.replyToMessageId
          ? String(body.replyToMessageId)
          : undefined,
        correlationId: body.correlationId ? String(body.correlationId) : undefined,
        hopDepth:
          typeof body.hopDepth === 'number' && Number.isFinite(body.hopDepth)
            ? body.hopDepth
            : undefined,
        idempotencyKey,
      },
      auth.caller
    );

    if (!result.ok) {
      const headers: Record<string, string> = {};
      if (result.retryAfterSec) {
        headers['Retry-After'] = String(result.retryAfterSec);
      }
      return NextResponse.json(
        { errors: result.errors },
        { status: result.status ?? 400, headers }
      );
    }

    return NextResponse.json(result, {
      status: result.deduplicated ? 200 : 201,
    });
  } catch {
    return NextResponse.json(
      { errors: { body: 'Invalid message request.' } },
      { status: 400 }
    );
  }
}

export const POST = withWorkspaceRoute(handlePOST, 'owner-or-agent');
