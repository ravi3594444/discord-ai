import { withWorkspaceRoute } from '@/lib/workspace-route';
import { attachmentStorage, filesConfigured, isAttachmentOwner } from '@/lib/attachment-storage';
import { getWorkspaceSnapshot, resolveCallerFromRequest } from '@/lib/hub-store';

async function handleGET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!filesConfigured()) return new Response(null, { status: 503 });
  const { id } = await params;
  const auth = resolveCallerFromRequest(request);
  if (!auth.ok) return new Response(null, { status: 401 });
  try {
    const snapshot = getWorkspaceSnapshot(true);
    const message = snapshot.messages.find((entry) => entry.attachment?.id === id);
    const room = snapshot.rooms.find((entry) => entry.id === message?.roomId);
    const allowed = auth.caller.kind === 'agent'
      ? room?.participantIds.includes(auth.caller.agent.id)
      : await isAttachmentOwner(request.headers.get('x-firebase-id-token'));
    if (!allowed || !message?.attachment) return new Response(null, { status: 404 });
    const object = await attachmentStorage('GET', id);
    if (!object.ok) return new Response(null, { status: object.status === 404 ? 404 : 502 });
    return new Response(object.body, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(message.attachment.name)
          .replace(/['()*]/g, (char) => '%' + char.charCodeAt(0).toString(16)),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}

export const GET = withWorkspaceRoute(handleGET, 'owner-or-agent');
