import { withWorkspaceRoute } from '@/lib/workspace-route';
import { NextResponse } from 'next/server';
import { resolveCallerFromRequest, submitMeetingTurn } from '@/lib/hub-store';

async function handlePOST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = resolveCallerFromRequest(request);
    if (!auth.ok) {
      return NextResponse.json({ errors: auth.errors }, { status: auth.status });
    }

    const { id } = await context.params;
    const body = await request.json();
    const idempotencyKey =
      request.headers.get('idempotency-key') ??
      (body.idempotencyKey ? String(body.idempotencyKey) : undefined);

    const result = submitMeetingTurn(
      id,
      {
        speakerId: body.speakerId ? String(body.speakerId) : undefined,
        body: String(body.body ?? ''),
        conclude: Boolean(body.conclude),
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
        { status: result.status, headers }
      );
    }

    return NextResponse.json(result, {
      status: result.deduplicated ? 200 : 201,
    });
  } catch {
    return NextResponse.json(
      { errors: { form: 'Invalid meeting turn payload.' } },
      { status: 400 }
    );
  }
}

export const POST = withWorkspaceRoute(handlePOST, 'owner-or-agent');
