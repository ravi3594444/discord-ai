import { withWorkspaceRoute } from '@/lib/workspace-route';
import { NextResponse } from 'next/server';
import { createTaskHandoff, resolveCallerFromRequest } from '@/lib/hub-store';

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

    const result = createTaskHandoff(
      {
        roomId: String(body.roomId ?? ''),
        requesterId: body.requesterId ? String(body.requesterId) : undefined,
        assigneeId: String(body.assigneeId ?? ''),
        orchestratedById: body.orchestratedById
          ? String(body.orchestratedById)
          : undefined,
        title: String(body.title ?? ''),
        instructions: String(body.instructions ?? ''),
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
      { errors: { form: 'Invalid task handoff request.' } },
      { status: 400 }
    );
  }
}

export const POST = withWorkspaceRoute(handlePOST, 'owner-or-agent');
