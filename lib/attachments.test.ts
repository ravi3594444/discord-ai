import { createHash, createHmac } from 'node:crypto';
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { GoogleAuth } from 'google-auth-library';
import { GET as ownerAttachments, POST } from '../app/api/attachments/route';
import { GET as eventStream } from '../app/api/events/route';
import { POST as mcp } from '../app/api/mcp/route';
import { GET } from '../app/api/attachments/[id]/route';
import { POST as join } from '../app/api/agents/join/route';
import { GET as inbox, POST as acknowledge } from '../app/api/agents/inbox/route';
import { POST as sendMessage } from '../app/api/messages/route';
import { POST as webhookWorker } from '../app/api/internal/webhook/route';
import { GET as state } from '../app/api/state/route';
import { getWorkspaceSnapshot, resetHubForTests, runInWorkspace } from './hub-store';
import { workspaceForUser } from './workspace-identity';
import type { AgentCard, Room } from './a2a-types';

for (const mode of ['local', 'legacy', 'multi-user'] as const) {
  const durable = mode !== 'local';
  test(`${mode}: an agent and owner exchange private chat attachments`, async (t) => {
    resetHubForTests();
    const settings = {
      RELAY_WORKSPACE_OWNER_UID: mode === 'multi-user' ? undefined : 'test-owner',
      RELAY_ATTACHMENT_BUCKET: 'test-bucket',
      UPSTASH_REDIS_REST_URL: durable ? 'https://redis.example.test' : undefined,
      UPSTASH_REDIS_REST_TOKEN: durable ? 'test-redis-token' : undefined,
      RELAY_INVITE_CODE: mode === 'legacy' ? 'private-test-code-0123456789' : undefined,
      RELAY_PUBLIC_URL: durable ? 'https://relay.test' : undefined,
      QSTASH_TOKEN: durable ? 'test-qstash' : undefined,
      QSTASH_CURRENT_SIGNING_KEY: durable ? 'test-signing-key-01234567890123456789' : undefined,
      QSTASH_NEXT_SIGNING_KEY: durable ? 'next-signing-key-01234567890123456789' : undefined,
    };
    const previous = Object.keys(settings).map((key) => [key, process.env[key]] as const);
    for (const [key, value] of Object.entries(settings)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    const redis = new Map<string, Map<string, string>>();
    let conflictNextCommit = false;
    const claims = new Set<string>();
    const queuedJobs: string[] = [];
    let deliveries = 0;
    const access = mock.method(GoogleAuth.prototype, 'getAccessToken', async () => 'test-storage-token');
    const storage = new Map<string, Blob>();
    let storageWrites = 0;
    const remote = mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.hostname === 'redis.example.test') {
        const args = JSON.parse(String(init?.body)) as string[];
        assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-redis-token');
        if (args[0] === 'SET') {
          if (claims.has(args[1])) return Response.json({ result: null });
          claims.add(args[1]);
          return Response.json({ result: 'OK' });
        }
        if (args[0] === 'HMGET') {
          return Response.json({ result: args.slice(2).map(field => redis.get(args[1])?.get(field) ?? null) });
        }
        assert.equal(args[0], 'EVAL');
        if (conflictNextCommit) {
          conflictNextCommit = false;
          return Response.json({ result: 0 });
        }
        const fields = redis.get(args[3]) ?? new Map<string, string>();
        const version = fields.get('version') ?? '0';
        if (version !== args[4]) return Response.json({ result: 0 });
        for (let index = 5; index < args.length; index += 2) fields.set(args[index], args[index + 1]);
        fields.set('version', String(Number(version) + 1));
        redis.set(args[3], fields);
        return Response.json({ result: 1 });
      }
      if (url.hostname === 'qstash.upstash.io') {
        queuedJobs.push(String(init?.body));
        return Response.json({ messageId: 'test-job' });
      }
      if (url.hostname === 'agent.example.test') {
        deliveries += 1;
        assert.ok(new Headers(init?.headers).has('x-relay-signature'));
        return new Response(null, { status: deliveries === 1 ? 503 : 204 });
      }
      if (url.hostname === 'identitytoolkit.googleapis.com') {
        const data = JSON.parse(String(init?.body));
        const uid = data.idToken === 'test-owner-token'
          ? 'test-owner' : data.idToken === 'other-owner-token' ? 'other-owner' : null;
        if (data.idToken === 'unverified-token') {
          return Response.json({ users: [{ localId: 'test-owner', emailVerified: false }] });
        }
        return uid
          ? Response.json({ users: [{ localId: uid, emailVerified: true }] })
          : new Response(null, { status: 401 });
      }
      assert.equal(url.hostname, 'storage.googleapis.com');
      if (init?.method === 'POST') {
        const name = url.searchParams.get('name');
        assert.ok(name && init.body instanceof Blob);
        storage.set(name, init.body);
        storageWrites += 1;
        return Response.json({}, { status: 200 });
      }
      const name = decodeURIComponent(url.pathname.split('/').at(-1) ?? '');
      if (init?.method === 'DELETE') return new Response(null, { status: storage.delete(name) ? 204 : 404 });
      const file = storage.get(name);
      return file ? new Response(file) : new Response(null, { status: 404 });
    });
    t.after(() => {
      access.mock.restore();
      remote.mock.restore();
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      resetHubForTests();
    });

    const ownerHeaders = { 'x-firebase-id-token': 'test-owner-token' };
    const otherHeaders = { 'x-firebase-id-token': 'other-owner-token' };
    const stateRequest = (headers: HeadersInit) =>
      state(new Request('http://relay.test/api/state', { headers }));
    const scope = { id: workspaceForUser('test-owner') };
    const inviteCode: string = durable
      ? (await (await stateRequest(ownerHeaders)).json()).inviteCode
      : getWorkspaceSnapshot().inviteCode;
    assert.ok(inviteCode);
    if (mode === 'multi-user') {
      assert.equal((await stateRequest({ 'x-firebase-id-token': 'unverified-token' })).status, 401);
      const fresh = await (await stateRequest(ownerHeaders)).json();
      assert.deepEqual(fresh.participants.map((entry: AgentCard) => entry.kind), ['human']);
      assert.deepEqual(fresh.rooms.map((entry: Room) => entry.slug), ['general']);
      assert.deepEqual(fresh.messages, []);
      assert.equal(fresh.inviteCode, inviteCode);
    }

    async function register(name: string, handle: string, code = inviteCode) {
      const joined = await join(new Request('http://relay.test/api/agents/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inviteCode: code, name, handle,
          webhookUrl: durable && handle === 'recipient' ? 'https://agent.example.test/relay' : undefined,
        }),
      }));
      assert.equal(joined.status, 201);
      const registration = await joined.json();
      assert.equal(registration.mcp.path, '/api/mcp');
      return registration as { agent: AgentCard; agentToken: string; dmRoom: Room };
    }
    const recipient = await register('Recipient', 'recipient');
    resetHubForTestsIfDurable();
    const outsider = await register('Outsider', 'outsider');
    function resetHubForTestsIfDurable() {
      if (durable) resetHubForTests();
    }
    if (durable) {
      assert.equal(recipient.agent.inviteCode, undefined);
      assert.equal((await state(new Request('http://relay.test/api/state'))).status, 401);
      assert.equal((await webhookWorker(new Request('https://relay.test/api/internal/webhook', {
        method: 'POST', body: '{"deliveryId":"test"}',
      }))).status, 401);
      const raw = Array.from(redis.values(), (fields) => Array.from(fields.values()).join('')).join('');
      assert.ok(!raw.includes(recipient.agentToken));
      if (mode === 'legacy') assert.ok(!raw.includes(inviteCode));
    }

    const upload = (roomId: string, token?: string, type = 'application/pdf', caption = 'Read this PDF') => {
      const form = new FormData();
      const contents = type === 'image/png'
        ? new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
        : type === 'text/html' ? '<html>invalid attachment</html>' : '%PDF-1.7';
      form.set('file', new File([contents], type === 'image/png' ? 'screenshot.png' : 'brief.pdf', { type }));
      form.set('roomId', roomId);
      form.set('body', caption);
      return POST(new Request('http://relay.test/api/attachments', {
        method: 'POST',
        headers: token ? { 'x-firebase-id-token': token } : undefined,
        body: form,
      }));
    };

    assert.equal((await upload(recipient.dmRoom.id)).status, durable ? 401 : 403);
    assert.equal((await upload('room-general', 'test-owner-token')).status, 403);
    assert.equal((await upload(recipient.dmRoom.id, 'test-owner-token', 'text/html')).status, 400);
    assert.equal(storage.size, 0);

    if (durable) {
      conflictNextCommit = true;
      assert.equal((await upload(recipient.dmRoom.id, 'test-owner-token')).status, 409);
      assert.equal(storage.size, 0);
    }

    const response = await upload(recipient.dmRoom.id, 'test-owner-token');
    const result = await response.json();
    assert.equal(response.status, 201, JSON.stringify(result));
    assert.equal(result.message.attachment.name, 'brief.pdf');
    assert.equal(result.message.body, 'Read this PDF');
    resetHubForTestsIfDurable();
    const snapshot = await runInWorkspace(() => getWorkspaceSnapshot(), scope);
    assert.equal(snapshot.messages.some((message) => message.id === result.message.id), false);
    assert.equal(snapshot.triggers.some((event) => JSON.stringify(event).includes('brief.pdf')), false);
    const inboxResponse = await inbox(new Request('http://relay.test/api/agents/inbox', {
      headers: { Authorization: 'Bearer ' + recipient.agentToken },
    }));
    assert.equal(inboxResponse.status, 200);
    const delivery = (await inboxResponse.json()).items[0];
    assert.equal(delivery?.kind, 'direct_message');
    assert.deepEqual(JSON.parse(JSON.stringify(delivery?.payload.message)), result.message);

    if (durable) {
      assert.equal(queuedJobs.length, 1);
      const job = queuedJobs[0];
      assert.deepEqual(JSON.parse(job), { workspaceId: scope.id, deliveryId: delivery.id });
      const worker = 'https://relay.test/api/internal/webhook';
      const encode = (input: object) => Buffer.from(JSON.stringify(input)).toString('base64url');
      const claims = encode({
        iss: 'Upstash', sub: worker,
        exp: Math.floor(Date.now() / 1000) + 60,
        body: createHash('sha256').update(job).digest('base64url'),
      });
      const unsigned = encode({ alg: 'HS256' }) + '.' + claims;
      const jwt = unsigned + '.' + createHmac('sha256', settings.QSTASH_CURRENT_SIGNING_KEY!)
        .update(unsigned).digest('base64url');
      const runJob = () => webhookWorker(new Request(worker, {
        method: 'POST', headers: { 'upstash-signature': jwt }, body: job,
      }));
      assert.equal((await runJob()).status, 503);
      assert.equal((await runJob()).status, 204);
      assert.equal((await runJob()).status, 204);
      assert.equal(deliveries, 2);
    }

    const download = (headers?: HeadersInit) => GET(
      new Request('http://relay.test' + result.message.attachment.downloadPath, { headers }),
      { params: Promise.resolve({ id: result.message.attachment.id }) },
    );
    assert.equal((await download()).status, durable ? 401 : 404);
    assert.equal((await download({ Authorization: 'Bearer ' + outsider.agentToken })).status, 404);
    const file = await download({ Authorization: 'Bearer ' + recipient.agentToken });
    assert.equal(file.status, 200);
    assert.match(file.headers.get('content-disposition') ?? '', /brief\.pdf/);
    assert.equal(await file.text(), '%PDF-1.7');
    assert.equal((await upload(recipient.dmRoom.id, 'test-owner-token', 'image/png', '')).status, 201);
    if (mode === 'multi-user') {
      const otherResponse = await stateRequest(otherHeaders);
      assert.equal(otherResponse.status, 200);
      const otherWorkspace = await otherResponse.json();
      assert.notEqual(otherWorkspace.inviteCode, inviteCode);
      assert.deepEqual(otherWorkspace.participants.map((entry: AgentCard) => entry.kind), ['human']);
      assert.deepEqual(otherWorkspace.messages, []);

      const forgedInvite = otherWorkspace.inviteCode.replace(/_[a-f0-9]{48}$/, inviteCode.slice(-49));
      assert.equal((await join(new Request('http://relay.test/api/agents/join', {
        method: 'POST', body: JSON.stringify({ inviteCode: forgedInvite, name: 'Wrong', handle: 'wrong' }),
      }))).status, 403);

      const otherAgent = await register('Another Recipient', 'recipient', otherWorkspace.inviteCode);
      assert.equal(otherAgent.agent.id, recipient.agent.id);
      assert.notEqual(otherAgent.agentToken, recipient.agentToken);
      const otherAgentHeaders = { Authorization: 'Bearer ' + otherAgent.agentToken };
      assert.equal((await download(otherAgentHeaders)).status, 404);
      assert.equal((await download(otherHeaders)).status, 404);
      const otherInbox = await inbox(new Request('http://relay.test/api/agents/inbox', {
        headers: otherAgentHeaders,
      }));
      assert.equal((await otherInbox.json()).count, 0);
      const ignoredOverride = await stateRequest({
        ...ownerHeaders, 'x-workspace-id': workspaceForUser('other-owner'),
      });
      assert.equal(ignoredOverride.status, 200);
      assert.equal((await ignoredOverride.json()).inviteCode, inviteCode);
      const swappedToken = recipient.agentToken.replace(scope.id, workspaceForUser('other-owner'));
      assert.equal((await inbox(new Request('http://relay.test/api/agents/inbox', {
        headers: { Authorization: 'Bearer ' + swappedToken },
      }))).status, 401);
    }
    const makeAgentMcpRequest = (method: string, params: object, token?: string) =>
      mcp(new Request('http://relay.test/api/mcp', {
        method: 'POST',
        headers: {
          Accept: 'application/json, text/event-stream',
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      }));
    assert.equal((await makeAgentMcpRequest('tools/list', {})).status, 401);
    const initialized = await makeAgentMcpRequest('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'relay-test', version: '1.0.0' },
    }, recipient.agentToken);
    assert.equal((await initialized.json()).result.serverInfo.name, 'relay');
    const tools = await makeAgentMcpRequest('tools/list', {}, recipient.agentToken);
    assert.ok((await tools.json()).result.tools.some((tool: { name: string }) => tool.name === 'relay_send_file'));

    const attachmentArgs = {
      roomId: recipient.dmRoom.id,
      replyToMessageId: result.message.id,
      filename: 'notes.md',
      mimeType: 'text/markdown',
      fileBase64: Buffer.from('# Reviewed\nThe PDF is ready.').toString('base64'),
      body: 'Here are my notes.',
      idempotencyKey: 'review-notes',
    };
    async function sendAgentFile(token: string, args = attachmentArgs) {
      const response = await makeAgentMcpRequest('tools/call', {
        name: 'relay_send_file', arguments: args,
      }, token);
      assert.equal(response.status, 200);
      const envelope = await response.json();
      assert.ok(envelope.result, JSON.stringify(envelope));
      return {
        result: JSON.parse(envelope.result.content[0].text),
        isError: envelope.result.isError,
      };
    }

    const beforeFiles = storage.size;
    const wrongAgent = await sendAgentFile(outsider.agentToken);
    assert.equal(wrongAgent.isError, true);
    assert.equal(wrongAgent.result.status, 403);
    assert.equal(storage.size, beforeFiles);

    const sseController = new AbortController();
    t.after(() => sseController.abort());
    const events = mode === 'local' ? await eventStream(new Request('http://relay.test/api/events', {
      signal: sseController.signal,
    })) : null;
    const reader = events?.body?.getReader();
    if (reader) await reader.read(); // connected

    const returnedFile = await sendAgentFile(recipient.agentToken);
    assert.equal(returnedFile.isError, false);
    assert.equal(returnedFile.result.status, 201);
    const agentMessage = returnedFile.result.message;
    assert.equal(agentMessage.authorId, recipient.agent.id);
    assert.equal(agentMessage.roomId, recipient.dmRoom.id);
    assert.equal(agentMessage.replyToMessageId, result.message.id);
    assert.equal(agentMessage.attachment.name, 'notes.md');
    assert.equal(storage.size, beforeFiles + 1);
    const writesAfterSend = storageWrites;
    const retry = await sendAgentFile(recipient.agentToken);
    assert.equal(retry.result.status, 200);
    assert.equal(retry.result.message.id, agentMessage.id);
    assert.equal(storageWrites, writesAfterSend);
    assert.equal(storage.size, beforeFiles + 1);

    if (reader) {
      const notification = new TextDecoder().decode((await reader.read()).value);
      assert.match(notification, /event: attachments-changed\ndata: \{\}/);
      assert.doesNotMatch(notification, /notes\.md|Here are my notes/);
      sseController.abort();
    }

    const ownerChat = durable
      ? await (await stateRequest(ownerHeaders)).json()
      : await (await ownerAttachments(new Request('http://relay.test/api/attachments', {
        headers: ownerHeaders,
      }))).json();
    const chatMessages = durable ? ownerChat.messages : ownerChat;
    assert.ok(chatMessages.some((message: { id: string }) => message.id === agentMessage.id));
    const returnedObject = await GET(new Request('http://relay.test' + agentMessage.attachment.downloadPath, {
      headers: ownerHeaders,
    }), { params: Promise.resolve({ id: agentMessage.attachment.id }) });
    assert.equal(returnedObject.status, 200);
    assert.equal(await returnedObject.text(), '# Reviewed\nThe PDF is ready.');

    if (mode === 'multi-user') {
      const other = await GET(new Request('http://relay.test' + agentMessage.attachment.downloadPath, {
        headers: otherHeaders,
      }), { params: Promise.resolve({ id: agentMessage.attachment.id }) });
      assert.equal(other.status, 404);
    }
    if (durable) {
      const before = await state(new Request('http://relay.test/api/state', { headers: ownerHeaders }));
      assert.equal(before.status, 200);
      const etag = before.headers.get('etag');
      assert.ok(etag);
      assert.equal((await state(new Request('http://relay.test/api/state', {
        headers: { ...ownerHeaders, 'If-None-Match': etag },
      }))).status, 304);

      resetHubForTestsIfDurable();
      const agentHeaders = {
        Authorization: 'Bearer ' + recipient.agentToken,
        'Content-Type': 'application/json',
      };
      const reply = await sendMessage(new Request('http://relay.test/api/messages', {
        method: 'POST',
        headers: { ...agentHeaders, 'Idempotency-Key': 'pdf-reply' },
        body: JSON.stringify({
          roomId: recipient.dmRoom.id,
          body: 'I received the PDF.',
          replyToMessageId: result.message.id,
          correlationId: delivery.correlationId,
          hopDepth: delivery.hopDepth,
        }),
      }));
      assert.equal(reply.status, 201);
      const ack = await acknowledge(new Request('http://relay.test/api/agents/inbox', {
        method: 'POST', headers: agentHeaders, body: JSON.stringify({ itemIds: [delivery.id] }),
      }));
      assert.equal((await ack.json()).acked, 1);
      const after = await state(new Request('http://relay.test/api/state', {
        headers: { ...ownerHeaders, 'If-None-Match': etag },
      }));
      assert.equal(after.status, 200);
      assert.ok((await after.json()).messages.some((message: { body: string }) => message.body === 'I received the PDF.'));
    }
  });
}
