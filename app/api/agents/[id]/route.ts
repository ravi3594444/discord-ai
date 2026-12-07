import { withWorkspaceRoute } from '@/lib/workspace-route';
import { NextResponse } from 'next/server';
import { resolveCallerFromRequest, updateAgentProfile } from '@/lib/hub-store';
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

export const PATCH = withWorkspaceRoute(handlePATCH, 'owner-or-agent');
