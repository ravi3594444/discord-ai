import { safeEqualString } from '@/lib/a2a-security';
import { getWorkspaceSnapshot } from '@/lib/hub-store';
import { workspaceForInvite } from '@/lib/workspace-identity';
import { loadInvite, usesDurableWorkspace } from '@/lib/workspace-persistence';

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const code = typeof body?.inviteCode === 'string' ? body.inviteCode : '';
  const headers = { 'Cache-Control': 'no-store' };
  try {
    const id = workspaceForInvite(code);
    const active = usesDurableWorkspace()
      ? id && await loadInvite(id)
      : getWorkspaceSnapshot().inviteCode;
    const valid = active && safeEqualString(code, active);
    return new Response(null, { status: valid ? 204 : 403, headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
