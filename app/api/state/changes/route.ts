import { withHostedOwner } from '@/lib/workspace-route';
import { loadWorkspaceChanges } from '@/lib/workspace-persistence';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export const GET = withHostedOwner(async (request, { id }) => {
  const cursor = new URL(request.url).searchParams.get('since');
  const headers = { 'Cache-Control': 'private, no-store' };
  if (!cursor || !/^[1-9]\d*$/.test(cursor) || !Number.isSafeInteger(Number(cursor))) {
    return new Response(null, { status: 400, headers });
  }
  const changes = await loadWorkspaceChanges(id, Number(cursor));
  if (!changes) return new Response(null, { status: 409, headers });
  if (!changes.length) return new Response(null, { status: 204, headers });
  return Response.json(changes, { headers });
}, 'cached-read');
