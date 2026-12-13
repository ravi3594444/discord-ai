import { withWorkspaceRoute } from '@/lib/workspace-route';
import { NextResponse } from 'next/server';
import { joinAgentViaInvite } from '@/lib/hub-store';
import type {
  AgentAuthority,
  AgentExecutionMode,
  BotLogoStyle,
  JoinAgentPayload,
} from '@/lib/a2a-types';

async function handlePOST(request: Request) {
  try {
    const body = (await request.json()) as Partial<JoinAgentPayload>;
    const result = joinAgentViaInvite({
      inviteCode: typeof body.inviteCode === 'string' ? body.inviteCode : '',
      name: typeof body.name === 'string' ? body.name : '',
      handle: typeof body.handle === 'string' ? body.handle : '',
      customRole: body.customRole ? String(body.customRole) : undefined,
      customSummary: body.customSummary ? String(body.customSummary) : undefined,
      avatarUrl: body.avatarUrl ? String(body.avatarUrl) : undefined,
      logoStyle: body.logoStyle ? (String(body.logoStyle) as BotLogoStyle) : undefined,
      authority: body.authority ? (String(body.authority) as AgentAuthority) : undefined,
      executionMode: body.executionMode
        ? (String(body.executionMode) as AgentExecutionMode)
        : undefined,
      webhookUrl: body.webhookUrl,
      devicePublicKey: body.devicePublicKey,
      controlledAgentIds: Array.isArray(body.controlledAgentIds)
        ? body.controlledAgentIds.map(String)
        : undefined,
      customToolNames: Array.isArray(body.customToolNames)
        ? body.customToolNames.map(String)
        : undefined,
    });

    if (!result.ok) {
      return NextResponse.json(
        { errors: result.errors },
        { status: result.status ?? 400 }
      );
    }

    return NextResponse.json({
      ...result,
      mcp: { path: '/api/mcp', transport: 'streamable-http' },
    }, {
      status: 201,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch {
    return NextResponse.json(
      { errors: { form: 'Could not read agent onboarding payload.' } },
      { status: 400 }
    );
  }
}

export const POST = withWorkspaceRoute(handlePOST, 'invite');
