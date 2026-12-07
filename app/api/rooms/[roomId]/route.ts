import { withWorkspaceRoute } from '@/lib/workspace-route';
import { NextResponse } from 'next/server';
import { resolveCallerFromRequest, updateWorkspaceRoom } from '@/lib/hub-store';

async function handlePATCH(
  request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  try {
    const auth = resolveCallerFromRequest(request);
    if (!auth.ok) {
      return NextResponse.json({ errors: auth.errors }, { status: auth.status });
    }

    const { roomId } = await context.params;
    const body = await request.json();
    const result = updateWorkspaceRoom(
      roomId,
      {
        listenMode: body.listenMode,
        topic: typeof body.topic === 'string' ? body.topic : undefined,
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

    return NextResponse.json(result, { status: 200 });
  } catch {
    return NextResponse.json(
      { errors: { roomId: 'Invalid room update request.' } },
      { status: 400 }
    );
  }
}

export const PATCH = withWorkspaceRoute(handlePATCH, 'owner-or-agent');
