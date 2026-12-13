import { safeEqualString } from '@/lib/a2a-security';
import { listAttachmentBatch } from '@/lib/attachment-storage';
import { deleteFirebaseAccount, recentlyAuthenticated } from '@/lib/firebase-server-auth';
import { emptyWorkspaceFields } from '@/lib/hub-store';
import { LEGACY_WORKSPACE } from '@/lib/workspace-identity';
import { loadWorkspace, replaceWorkspace, WorkspaceConflict } from '@/lib/workspace-persistence';
import { withHostedOwner } from '@/lib/workspace-route';

export const maxDuration = 60;

function failure(status: number, message: string, deleting?: string) {
  return Response.json({ errors: { form: message }, deleting }, { status, headers: { 'Cache-Control': 'no-store' } });
}

export const DELETE = withHostedOwner(async (request, { uid, token, id }) => {
  const body = await request.json().catch(() => null);
  const scope = body?.scope;
  if ((scope !== 'account' && scope !== 'workspace') || body.confirm !== 'DELETE') {
    return failure(400, 'Confirm what you want to delete.');
  }
  if (!recentlyAuthenticated(token, uid)) return failure(403, 'Confirm your Google sign-in again.');

  const fields = await loadWorkspace(id);
  const bucket = process.env.RELAY_ATTACHMENT_BUCKET || '';
  if (fields.deleting) {
    if (fields.deleting !== scope) return failure(409, 'Finish the deletion already in progress.', fields.deleting);
    if (fields.deletingBucket !== bucket) return failure(503, 'Restore the original file storage settings to finish deletion.', scope);
  } else {
    // Bind confirmation to the workspace the owner actually saw. A late
    // continuation or repeated request must never wipe a fresh workspace.
    const invite = fields.inviteCode ? JSON.parse(fields.inviteCode)
      : id === LEGACY_WORKSPACE ? process.env.RELAY_INVITE_CODE?.trim() : null;
    if (!fields.version || body.resume || !invite || typeof body.inviteCode !== 'string' ||
        !safeEqualString(invite, body.inviteCode)) {
      return failure(409, 'Your workspace changed. Reload before trying again.');
    }
    if ((fields.attachmentBucket && JSON.parse(fields.attachmentBucket) !== bucket) ||
        (!bucket && fields.messages?.includes('"attachment":'))) {
      return failure(503, 'Restore the original file storage settings before deleting this workspace.');
    }
  }

  let version = fields.version;
  let locked = Boolean(fields.deleting);
  try {
    // List before erasing anything, including files that aged out of the chat.
    const files = bucket ? await listAttachmentBatch(id) : null;
    if (!locked) {
      await replaceWorkspace(id, version, { deleting: scope, deletingBucket: bucket });
      version = String(Number(version) + 1);
      locked = true;
    } else if ((await loadWorkspace(id)).version !== version) {
      throw new WorkspaceConflict();
    }

    if (files?.count) {
      await files.remove();
      // Bounded work per invocation. Re-listing from the start makes retry
      // safe after a partial batch, a closed tab or a lost HTTP response.
      return Response.json({ deleting: scope, removed: files.count }, {
        status: 202, headers: { 'Cache-Control': 'no-store' },
      });
    }

    if (scope === 'workspace') {
      await replaceWorkspace(id, version, emptyWorkspaceFields(id));
    } else {
      // Keep authentication available for retries until storage is clear.
      await deleteFirebaseAccount(token, uid);
      // All data has already gone. A legacy namespace needs the empty marker
      // so its configured bootstrap invite can never recreate the workspace.
      if (id !== LEGACY_WORKSPACE) {
        await replaceWorkspace(id, version, {}).catch(() => {
          console.warn('Relay could not remove an empty deletion marker.');
        });
      }
    }
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof WorkspaceConflict) throw error;
    return locked
      ? failure(503, 'Deletion paused. Your workspace is locked. Retry to finish removing your data.', scope)
      : failure(503, 'Relay could not verify storage access. Try again or contact support.');
  }
});
