import { withWorkspaceRoute } from '@/lib/workspace-route';
import { NextResponse } from 'next/server';
import { resolveCallerFromRequest, updateTaskStatus } from '@/lib/hub-store';
import type { McpInvocation, TaskStatus } from '@/lib/a2a-types';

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

    const result = updateTaskStatus(
      id,
      {
        status: String(body.status ?? '') as TaskStatus,
        artifactSummary:
          body.artifactSummary !== undefined ? String(body.artifactSummary) : undefined,
        reportMessage:
          body.reportMessage !== undefined ? String(body.reportMessage) : undefined,
        mcpSteps: Array.isArray(body.mcpSteps)
          ? (body.mcpSteps as McpInvocation[])
          : undefined,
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

    return NextResponse.json(result, { status: 200 });
  } catch {
    return NextResponse.json(
      { errors: { form: 'Invalid task status update payload.' } },
      { status: 400 }
    );
  }
}

export const PATCH = withWorkspaceRoute(handlePATCH, 'owner-or-agent');
