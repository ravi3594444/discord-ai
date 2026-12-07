import { withWorkspaceRoute } from '@/lib/workspace-route';
import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { attachmentStorage, filesConfigured, isAttachmentOwner } from '@/lib/attachment-storage';
import {
  ATTACHMENT_FILE_HINT, MAX_ATTACHMENT_BYTES, matchesAttachmentSignature, validAttachment,
} from '@/lib/attachment-policy';
import { readBoundedBody, RequestBodyTooLarge } from '@/lib/request-body-limit';
import { findAttachmentReplay, getWorkspaceSnapshot, onWorkspaceRollback, postRoomMessage, resolveCallerFromRequest } from '@/lib/hub-store';
import { validateMessageInput } from '@/lib/a2a-engine';

function reject(body: string, status: number) {
  return NextResponse.json({ errors: { body } }, { status });
}

async function handleGET(request: Request) {
  if (!filesConfigured()) return reject('Private attachment storage is not configured.', 503);
  try {
    if (!(await isAttachmentOwner(request.headers.get('x-firebase-id-token')))) {
      return reject('Sign in as the workspace owner to see attachments.', 403);
    }
    const { messages } = getWorkspaceSnapshot(true);
    return NextResponse.json(messages.filter((message) => message.attachment), {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch {
    return reject('Could not load attachments.', 502);
  }
}

async function handlePOST(request: Request) {
  if (!filesConfigured()) return reject('Private attachment storage is not configured.', 503);
  try {
    const auth = resolveCallerFromRequest(request);
    if (!auth.ok) return NextResponse.json({ errors: auth.errors }, { status: auth.status });
    const { caller } = auth;
    if (caller.kind === 'human' && !(await isAttachmentOwner(request.headers.get('x-firebase-id-token')))) {
      return reject('Sign in as the workspace owner to send attachments.', 403);
    }

    let form: FormData;
    try {
      const blob = await readBoundedBody(request, MAX_ATTACHMENT_BYTES + 16 * 1024);
      form = await new Response(blob, {
        headers: { 'Content-Type': request.headers.get('content-type') ?? '' },
      }).formData();
    } catch (error) {
      if (error instanceof RequestBodyTooLarge) {
        return reject('Attachments must be 3 MiB or smaller.', 413);
      }
      return reject('Send the attachment as multipart form data.', 400);
    }
    const file = form.get('file');
    const body = String(form.get('body') ?? '').trim();
    const roomId = String(form.get('roomId') ?? '');
    const replyToMessageId = String(form.get('replyToMessageId') ?? '') || undefined;
    const correlationId = String(form.get('correlationId') ?? '') || undefined;
    const hop = form.get('hopDepth');
    const hopDepth = typeof hop === 'string' && hop !== '' ? Number(hop) : undefined;
    if (hopDepth !== undefined && (!Number.isSafeInteger(hopDepth) || hopDepth < 0)) {
      return reject('Invalid reply hop depth.', 400);
    }
    if (!(file instanceof File) || !validAttachment(file) || !(await matchesAttachmentSignature(file))) {
      return reject(ATTACHMENT_FILE_HINT, 400);
    }
    if (body && !validateMessageInput(body).valid) return reject('Caption is too long.', 400);
    const { rooms, participants, messages } = getWorkspaceSnapshot(true);
    const room = rooms.find((entry) => entry.id === roomId);
    const agent = room?.participantIds.length === 2 && room.participantIds.includes('human-you')
      ? participants.find((entry) => room.participantIds.includes(entry.id) &&
        entry.kind === 'agent' && entry.executionMode === 'external')
      : undefined;
    if (room?.kind !== 'dm' || !agent || (caller.kind === 'agent' && caller.agent.id !== agent.id)) {
      return reject('Send the file in your direct chat between the workspace owner and agent.', 403);
    }

    const idempotencyKey = request.headers.get('idempotency-key')?.trim().slice(0, 128);
    const replay = findAttachmentReplay(room.id, caller, idempotencyKey);
    if (replay) return NextResponse.json(replay);

    if (replyToMessageId && !messages.some((message) => message.id === replyToMessageId && message.roomId === roomId)) {
      return reject('The message you are replying to is unavailable in this chat.', 400);
    }

    const id = randomUUID();
    const uploaded = await attachmentStorage('POST', id, file);
    if (!uploaded.ok) return reject('Could not upload the attachment.', 502);
    let keepObject = false;
    try {
      const result = postRoomMessage({
        roomId,
        body,
        replyToMessageId,
        correlationId,
        hopDepth,
        idempotencyKey,
        attachment: {
          id,
          name: file.name.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 180).toWellFormed() || 'Attachment',
          type: file.type,
          size: file.size,
          downloadPath: `/api/attachments/${id}`,
        },
      }, caller);
      if (!result.ok) {
        const headers = result.retryAfterSec ? { 'Retry-After': String(result.retryAfterSec) } : undefined;
        return NextResponse.json({ errors: result.errors }, { status: result.status ?? 400, headers });
      }
      if (result.deduplicated) return NextResponse.json(result);
      keepObject = true;
      onWorkspaceRollback(async () => { await attachmentStorage('DELETE', id); });
      return NextResponse.json(result, { status: 201 });
    } finally {
      if (!keepObject) await attachmentStorage('DELETE', id).catch(() => undefined);
    }
  } catch {
    return reject('Could not process the attachment.', 502);
  }
}

export const POST = withWorkspaceRoute(handlePOST, 'owner-or-agent');

export const GET = withWorkspaceRoute(handleGET, 'owner');
