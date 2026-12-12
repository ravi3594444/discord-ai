import { usesDurableWorkspace } from '@/lib/workspace-persistence';
import { NextResponse } from 'next/server';
import { isAttachmentEvent, resolveCallerFromRequest, subscribeToTriggers } from '@/lib/hub-store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  if (usesDurableWorkspace()) {
    return NextResponse.json({ errors: { form: 'Use the authenticated agent inbox on this deployment.' } }, { status: 409 });
  }
  const auth = resolveCallerFromRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ errors: auth.errors }, { status: auth.status });
  }

  const url = new URL(request.url);
  const agentOnly = url.searchParams.get('scope') === 'self';
  if (agentOnly && auth.caller.kind !== 'agent') {
    return NextResponse.json(
      { errors: { auth: 'Agent Bearer token required for scope=self.' } },
      { status: 401 }
    );
  }

  const scopedAgentId =
    agentOnly && auth.caller.kind === 'agent' ? auth.caller.agent.id : null;

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      const send = (eventName: string, data: unknown) => {
        const chunk = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
        controller.enqueue(encoder.encode(chunk));
      };

      send('connected', {
        connectedAt: new Date().toISOString(),
        scope: scopedAgentId ? 'agent' : 'workspace',
        agentId: scopedAgentId ?? undefined,
      });

      const unsubscribe = subscribeToTriggers((event) => {
        if (scopedAgentId) {
          const isTargeted = event.targetAgentIds?.includes(scopedAgentId) ?? false;
          if (!isTargeted) return;
        }
        try {
          if (!scopedAgentId && isAttachmentEvent(event)) {
            send('attachments-changed', {});
          } else {
            send('trigger', event);
          }
        } catch {
          unsubscribe();
        }
      });

      const keepAlive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': keepalive\n\n'));
        } catch {
          clearInterval(keepAlive);
          unsubscribe();
        }
      }, 20000);

      request.signal.addEventListener('abort', () => {
        clearInterval(keepAlive);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
