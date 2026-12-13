import { NextResponse } from 'next/server';
import { extractBearerToken } from './a2a-security';
import { recentlyVerifiedUser, verifyFirebaseUser } from './firebase-server-auth';
import { authenticateAgentToken, runInWorkspace, WorkspaceUnavailable } from './hub-store';
import { workspaceForAgentToken, workspaceForInvite, workspaceForUser } from './workspace-identity';
import { usesDurableWorkspace, WorkspaceConflict, WorkspaceDeleting } from './workspace-persistence';
import { WorkspaceServiceError } from './workspace-errors';

type Access = 'owner' | 'owner-or-agent' | 'invite';
type Verification = 'fresh' | 'cached-read';

function deny(message: string, status: number, field = 'auth') {
  return NextResponse.json({ errors: { [field]: message } }, {
    status, headers: { 'Cache-Control': 'no-store' },
  });
}

async function verifyOwner(token: string | null) {
  try {
    return await verifyFirebaseUser(token);
  } catch {
    throw new WorkspaceServiceError('FIREBASE_UNAVAILABLE');
  }
}

// Only opt-in owner reads can reuse Firebase verification. Resolve the
// workspace and enforce its current deletion/permission state on every call.
async function runAsOwner(
  request: Request, verification: Verification, showErrorCode: boolean,
  handle: (owner: { uid: string; id: string; token: string }, cached: boolean) => Promise<Response>,
) {
  const token = request.headers.get('x-firebase-id-token');
  if (!token) return deny('Sign in with a verified Firebase account.', 401);
  const started = performance.now();
  const reusable = verification === 'cached-read' && request.method === 'GET';
  const cached = reusable ? recentlyVerifiedUser(token) : null;
  let verifiedAt: number | undefined;
  let response: Response;
  try {
    const uid = cached ?? await verifyOwner(token);
    if (!uid) return deny('Sign in with a verified Firebase account.', 401);
    verifiedAt = performance.now();
    response = await handle({ uid, id: workspaceForUser(uid), token }, Boolean(cached));
  } catch (error) {
    if (error instanceof WorkspaceUnavailable) return deny('Sign in with a verified Firebase account.', 401);
    response = workspaceError(error, showErrorCode);
  }
  if (reusable) {
    const end = performance.now();
    const auth = (cached ? 'auth_cache' : 'firebase') + ';dur=' + Math.round((verifiedAt ?? end) - started);
    const storage = verifiedAt === undefined ? '' : ', workspace;dur=' + Math.round(end - verifiedAt);
    response.headers.set('Server-Timing', auth + storage);
  }
  return response;
}

function workspaceError(error: unknown, owner: boolean) {
  if (error instanceof WorkspaceDeleting) {
    return NextResponse.json({ deleting: error.scope }, { status: 423, headers: { 'Cache-Control': 'no-store' } });
  }
  if (error instanceof WorkspaceConflict) {
    return NextResponse.json({ errors: { form: 'Workspace changed. Retry the request.' } }, {
      status: 409, headers: { 'Retry-After': '1' },
    });
  }
  const code = error instanceof WorkspaceServiceError ? error.code : 'WORKSPACE_ERROR';
  const headers = new Headers({ 'Retry-After': '3', 'Cache-Control': 'private, no-store' });
  // Never expose provider failures through the public invite or agent routes.
  if (owner) {
    headers.set('X-Relay-Error', code);
    console.error('Relay workspace request failed', {
      code, upstreamStatus: error instanceof WorkspaceServiceError ? error.upstreamStatus : undefined,
    });
  }
  return NextResponse.json({ errors: { form: 'Workspace storage is unavailable.' } }, {
    status: 503, headers,
  });
}

// Owner operations that work directly with storage must not hydrate a hub or
// create a workspace as a side effect (in particular during deletion).
export function withHostedOwner(
  handler: (request: Request, owner: { uid: string; id: string; token: string }) => Promise<Response>,
  verification: Verification = 'fresh',
) {
  return async (request: Request) => {
    if (!usesDurableWorkspace()) return deny('Requires a hosted workspace.', 404);
    const token = request.headers.get('x-firebase-id-token');
    if (!token || request.headers.has('authorization')) return deny('Workspace owner required.', 401);
    return runAsOwner(request, verification, true, owner => handler(request, owner));
  };
}

export function withWorkspaceRoute<Args extends unknown[]>(
  handler: (request: Request, ...args: Args) => Promise<Response>,
  access: Access = 'owner-or-agent',
  verification: Verification = 'fresh',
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

      return await runAsOwner(request, verification, access === 'owner', ({ uid, id, token }, cached) =>
        runInWorkspace(handle, {
          id, owner: true,
          confirmBeforeCreate: cached ? async () => await verifyOwner(token) === uid : undefined,
        }));
    } catch (error) {
      if (error instanceof WorkspaceUnavailable) {
        return access === 'invite'
          ? deny('Invalid or expired workspace invite code.', 403, 'inviteCode')
          : deny('Invalid or revoked agent Bearer token.', 401);
      }
      return workspaceError(error, access === 'owner');
    }
  };
}
