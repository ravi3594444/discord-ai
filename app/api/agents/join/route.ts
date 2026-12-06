import { NextResponse } from 'next/server';
import { joinAgentViaInvite } from '@/lib/hub-store';
import type {
  AgentAuthority,
  AgentExecutionMode,
  BotLogoStyle,
  JoinAgentPayload,
} from '@/lib/a2a-types';

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as JoinAgentPayload;
    const result = joinAgentViaInvite({
      inviteCode: String(body.inviteCode ?? ''),
      archetypeId: String(body.archetypeId ?? ''),
      name: String(body.name ?? ''),
      handle: String(body.handle ?? ''),
      selectedToolNames: Array.isArray(body.selectedToolNames)
        ? body.selectedToolNames.map(String)
        : [],
      customRole: body.customRole ? String(body.customRole) : undefined,
      customSummary: body.customSummary ? String(body.customSummary) : undefined,
      avatarUrl: body.avatarUrl ? String(body.avatarUrl) : undefined,
      logoStyle: body.logoStyle ? (String(body.logoStyle) as BotLogoStyle) : undefined,
      authority: body.authority ? (String(body.authority) as AgentAuthority) : undefined,
      executionMode: body.executionMode
        ? (String(body.executionMode) as AgentExecutionMode)
        : undefined,
      webhookUrl: body.webhookUrl ? String(body.webhookUrl) : undefined,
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

    return NextResponse.json(result, {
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
