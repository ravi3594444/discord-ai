import { withWorkspaceRoute } from '@/lib/workspace-route';
import { NextResponse } from 'next/server';
import {
  getMeetingById,
  resolveCallerFromRequest,
  updateMeetingStatus,
} from '@/lib/hub-store';
import type { MeetingStatus } from '@/lib/a2a-types';

const VALID_MEETING_STATUSES: MeetingStatus[] = [
  'active',
  'paused',
  'concluded',
  'aborted',
];

export const dynamic = 'force-dynamic';

async function handleGET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = resolveCallerFromRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ errors: auth.errors }, { status: auth.status });
  }

  const { id } = await context.params;
  const meeting = getMeetingById(id);
  if (!meeting) {
    return NextResponse.json(
      { errors: { form: 'Meeting session not found.' } },
      { status: 404 }
    );
  }
  return NextResponse.json({ meeting });
}

async function handlePATCH(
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
    const status = String(body.status ?? '') as MeetingStatus;
    if (!VALID_MEETING_STATUSES.includes(status)) {
      return NextResponse.json(
        {
          errors: {
            status: 'Status must be active, paused, concluded, or aborted.',
          },
        },
        { status: 400 }
      );
    }

    const result = updateMeetingStatus(
      id,
      status,
      auth.caller,
      body.summary ? String(body.summary) : undefined
    );

    if (!result.ok) {
      return NextResponse.json({ errors: result.errors }, { status: result.status });
    }

    return NextResponse.json(result, { status: 200 });
  } catch {
    return NextResponse.json(
      { errors: { form: 'Invalid meeting status update.' } },
      { status: 400 }
    );
  }
}

export const PATCH = withWorkspaceRoute(handlePATCH, 'owner-or-agent');

export const GET = withWorkspaceRoute(handleGET, 'owner-or-agent');
