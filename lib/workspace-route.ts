import { NextResponse } from 'next/server';
import { extractBearerToken } from './a2a-security';
import { verifyFirebaseUser } from './firebase-server-auth';
import { authenticateAgentToken, runInWorkspace, WorkspaceUnavailable } from './hub-store';
import { workspaceForAgentToken, workspaceForInvite, workspaceForUser } from './workspace-identity';
import { usesDurableWorkspace, WorkspaceConflict, WorkspaceDeleting } from './workspace-persistence';

type Access = 'owner' | 'owner-or-agent' | 'invite';

function deny(message: string, status: number, field = 'auth') {
  return NextResponse.json({ errors: { [field]: message } }, {
    status, headers: { 'Cache-Control': 'no-store' },
  });
}

function workspaceError(error: unknown) {
  if (error instanceof WorkspaceDeleting) {
    return NextResponse.json({ deleting: error.scope }, { status: 423, headers: { 'Cache-Control': 'no-store' } });
  }
  if (error instanceof WorkspaceConflict) {
    return NextResponse.json({ errors: { form: 'Workspace changed. Retry the request.' } }, {
      status: 409, headers: { 'Retry-After': '1' },
    });
  }
  return NextResponse.json({ errors: { form: 'Workspace storage is unavailable.' } }, {
    status: 503, headers: { 'Retry-After': '3' },
  });
}

// Owner operations that work directly with storage must not hydrate a hub or
// create a workspace as a side effect (in particular during deletion).
export function withHostedOwner(
  handler: (request: Request, owner: { uid: string; id: string; token: string }) => Promise<Response>,
) {
  return async (request: Request) => {
    if (!usesDurableWorkspace()) return deny('Requires a hosted workspace.', 404);
    const token = request.headers.get('x-firebase-id-token');
    if (!token || request.headers.has('authorization')) return deny('Workspace owner required.', 401);
    try {
      const uid = await verifyFirebaseUser(token);
      if (!uid) return deny('Sign in with a verified Firebase account.', 401);
      return await handler(request, { uid, id: workspaceForUser(uid), token });
    } catch (error) {
      return workspaceError(error);
    }
  };
}

export function withWorkspaceRoute<Args extends unknown[]>(
  handler: (request: Request, ...args: Args) => Promise<Response>,
  access: Access = 'owner-or-agent'
): (request: Request, ...args: Args) => Promise<Response> {
  return async (request, ...args) => {
    try {
      const handle = () => handler(request, ...args);
      if (access === 'owner' && request.headers.has('authorization')) return deny('Workspace owner required.', 401);
      if (!usesDurableWorkspace()) return await handle();

      if (access === 'invite') {
        const payload = await request.clone().json().catch(() => null);
        const code = typeof payload?.inviteCode === 'string' ? payload.inviteCode.trim() : '';
        const id = workspaceForInvite(code);
        if (!id) return deny('Invalid or expired workspace invite code.', 403, 'inviteCode');
        return await runInWorkspace(handle, { id });
      }

      if (access === 'owner-or-agent' && request.headers.has('authorization')) {
        const token = extractBearerToken(request.headers.get('authorization'));
        const id = token && workspaceForAgentToken(token);
        if (!id) return deny('Invalid or revoked agent Bearer token.', 401);
        return await runInWorkspace(async () => {
          if (!authenticateAgentToken(token)) return deny('Invalid or revoked agent Bearer token.', 401);
          return handle();
        }, { id });
      }

      const uid = await verifyFirebaseUser(request.headers.get('x-firebase-id-token'));
      if (!uid) return deny('Sign in with a verified Firebase account.', 401);
      return await runInWorkspace(handle, { id: workspaceForUser(uid), owner: true });
    } catch (error) {
      if (error instanceof WorkspaceUnavailable) {
        return access === 'invite'
          ? deny('Invalid or expired workspace invite code.', 403, 'inviteCode')
          : deny('Invalid or revoked agent Bearer token.', 401);
      }
      return workspaceError(error);
    }
  };
}
