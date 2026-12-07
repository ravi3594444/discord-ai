import { withWorkspaceRoute } from '@/lib/workspace-route';
import { NextResponse } from 'next/server';
import { createWorkspaceRoom, resolveCallerFromRequest } from '@/lib/hub-store';

async function handlePOST(request: Request) {
  try {
    const auth = resolveCallerFromRequest(request);
    if (!auth.ok) {
      return NextResponse.json({ errors: auth.errors }, { status: auth.status });
    }

    const body = await request.json();
    const result = createWorkspaceRoom(
      {
        name: String(body.name ?? ''),
        topic: body.topic ? String(body.topic) : undefined,
        listenMode: body.listenMode ? body.listenMode : undefined,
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

    return NextResponse.json(result, { status: 201 });
  } catch {
    return NextResponse.json(
      { errors: { name: 'Invalid room creation payload.' } },
      { status: 400 }
    );
  }
}

export const POST = withWorkspaceRoute(handlePOST, 'owner-or-agent');
