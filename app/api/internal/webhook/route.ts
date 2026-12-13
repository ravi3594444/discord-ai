import { LEGACY_WORKSPACE, validWorkspaceId } from '@/lib/workspace-identity';
import { deliverQueuedWebhook, runInWorkspace, WorkspaceUnavailable } from '@/lib/hub-store';
import { usesDurableWorkspace } from '@/lib/workspace-persistence';
import { verifyWebhookJob } from '@/lib/workspace-webhooks';

export async function POST(request: Request) {
  if (!usesDurableWorkspace()) return new Response(null, { status: 404 });
  try {
    const body = await request.text();
    if (!(await verifyWebhookJob(request, body))) return new Response(null, { status: 401 });
    const { deliveryId, workspaceId = LEGACY_WORKSPACE } = JSON.parse(body);
    if (typeof deliveryId !== 'string' || typeof workspaceId !== 'string' || !validWorkspaceId(workspaceId)) {
      return new Response(null, { status: 400 });
    }
    const delivered = await runInWorkspace(() => deliverQueuedWebhook(deliveryId), { id: workspaceId });
    return new Response(null, { status: delivered ? 204 : 503 });
  } catch (error) {
    if (error instanceof WorkspaceUnavailable) return new Response(null, { status: 204 });
    return new Response(null, { status: 503 });
  }
}
