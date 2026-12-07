import { withWorkspaceRoute } from '@/lib/workspace-route';
import { NextResponse } from 'next/server';
import {
  listMeetings,
  resolveCallerFromRequest,
  startAgentMeeting,
} from '@/lib/hub-store';

export const dynamic = 'force-dynamic';

async function handleGET(request: Request) {
  const auth = resolveCallerFromRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ errors: auth.errors }, { status: auth.status });
  }

  const url = new URL(request.url);
  const roomId = url.searchParams.get('roomId') ?? undefined;
  return NextResponse.json({ meetings: listMeetings(roomId) });
}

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

    const result = startAgentMeeting(
      {
        roomId: String(body.roomId ?? ''),
        topic: String(body.topic ?? ''),
        agenda: body.agenda ? String(body.agenda) : undefined,
        moderatorId: body.moderatorId ? String(body.moderatorId) : '',
        participantIds: Array.isArray(body.participantIds)
          ? body.participantIds.map(String)
          : undefined,
        maxRounds:
          typeof body.maxRounds === 'number' && Number.isFinite(body.maxRounds)
            ? body.maxRounds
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
      { errors: { form: 'Invalid meeting creation request.' } },
      { status: 400 }
    );
  }
}

export const POST = withWorkspaceRoute(handlePOST, 'owner-or-agent');

export const GET = withWorkspaceRoute(handleGET, 'owner-or-agent');
