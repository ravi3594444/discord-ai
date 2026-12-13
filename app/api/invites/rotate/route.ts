import { rotateWorkspaceInvite, isVerifiedWorkspaceOwner } from '@/lib/hub-store';
import { withWorkspaceRoute } from '@/lib/workspace-route';

export const POST = withWorkspaceRoute(async (request: Request) => {
  if (!isVerifiedWorkspaceOwner()) return new Response(null, { status: 403 });
  const body = await request.json().catch(() => null);
  if (typeof body?.inviteCode !== 'string') return new Response(null, { status: 400 });
  const inviteCode = rotateWorkspaceInvite(body.inviteCode);
  if (!inviteCode) return Response.json({ errors: { form: 'This link already changed. Refresh and try again.' } }, { status: 409 });
  return Response.json({ inviteCode }, { headers: { 'Cache-Control': 'private, no-store' } });
}, 'owner', 'sensitive');
