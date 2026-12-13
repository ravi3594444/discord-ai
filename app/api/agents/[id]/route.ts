import { withWorkspaceRoute } from '@/lib/workspace-route';
import { NextResponse } from 'next/server';
import { disconnectWorkspaceAgent, getWorkspaceSnapshot, isVerifiedWorkspaceOwner, resolveCallerFromRequest, updateAgentProfile } from '@/lib/hub-store';
import type {
  AgentAuthority,
  AgentExecutionMode,
  BotLogoStyle,
  UpdateAgentProfilePayload,
} from '@/lib/a2a-types';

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
    const body = (await request.json()) as UpdateAgentProfilePayload;

    const payload: UpdateAgentProfilePayload = {};
    if (body.name !== undefined) payload.name = String(body.name);
    if (body.avatarUrl !== undefined) payload.avatarUrl = String(body.avatarUrl);
    if (body.archetype !== undefined) payload.archetype = String(body.archetype);
    if (body.summary !== undefined) payload.summary = String(body.summary);
    if (body.authority !== undefined) {
      payload.authority = String(body.authority) as AgentAuthority;
    }
    if (body.executionMode !== undefined) {
      payload.executionMode = String(body.executionMode) as AgentExecutionMode;
    }
    if (body.webhookUrl !== undefined) {
      payload.webhookUrl = String(body.webhookUrl);
    }
    if (body.logoStyle !== undefined) {
      payload.logoStyle = String(body.logoStyle) as BotLogoStyle;
    }
    if (Array.isArray(body.controlledAgentIds)) {
      payload.controlledAgentIds = body.controlledAgentIds.map(String);
    }

    const result = updateAgentProfile(id, payload, auth.caller);
    if (!result.ok) {
      return NextResponse.json({ errors: result.errors }, { status: result.status });
    }

    return NextResponse.json(
      {
        agent: result.agent,
        dmRoom: result.dmRoom,
        webhookSecret: result.webhookSecret,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { errors: { form: 'Could not parse bot profile update.' } },
      { status: 400 }
    );
  }
}

const editProfile = withWorkspaceRoute(handlePATCH, 'owner-or-agent');
const editAccess = withWorkspaceRoute(handlePATCH, 'owner-or-agent', 'sensitive');

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const changes = await request.clone().json().catch(() => null);
  const privileged = changes && typeof changes === 'object' &&
    ['authority', 'controlledAgentIds', 'executionMode', 'webhookUrl'].some(key => key in changes);
  return (privileged ? editAccess : editProfile)(request, context);
}

export const DELETE = withWorkspaceRoute(async (
  request: Request, context: { params: Promise<{ id: string }> }
) => {
  const { id } = await context.params;
  if (!isVerifiedWorkspaceOwner()) return new Response(null, { status: 403 });
  const body = request.body ? await request.json().catch(() => null) : {};
  if (!body || (body.rotate && typeof body.inviteCode !== 'string')) return new Response(null, { status: 400 });
  if (body.rotate && getWorkspaceSnapshot().inviteCode !== body.inviteCode) {
    return NextResponse.json({ errors: { form: 'Your invite changed. Reload and try again.' } }, { status: 409 });
  }
  if (!disconnectWorkspaceAgent(id, body.rotate ? body.inviteCode : undefined)) {
    return NextResponse.json({ errors: { form: 'Agent is no longer connected.' } }, { status: 404 });
  }
  if (body.rotate) {
    return NextResponse.json({ inviteCode: getWorkspaceSnapshot().inviteCode }, { headers: { 'Cache-Control': 'no-store' } });
  }
  return new Response(null, { status: 204 });
}, 'owner', 'sensitive');
