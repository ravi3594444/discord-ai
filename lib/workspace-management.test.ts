import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { mock } from 'node:test';
import { GoogleAuth } from 'google-auth-library';
import firebase from '../firebase-applet-config.json';
import { DELETE as erase } from '../app/api/account/route';
import { DELETE as disconnect } from '../app/api/agents/[id]/route';
import { POST as join } from '../app/api/agents/join/route';
import { GET as inbox } from '../app/api/agents/inbox/route';
import { GET as download } from '../app/api/attachments/[id]/route';
import { POST as upload } from '../app/api/attachments/route';
import { POST as check } from '../app/api/invites/check/route';
import { POST as rotate } from '../app/api/invites/rotate/route';
import { POST as meeting } from '../app/api/meetings/route';
import { POST as send } from '../app/api/messages/route';
import { GET as state } from '../app/api/state/route';
import { GET as changes } from '../app/api/state/changes/route';
import { POST as task } from '../app/api/tasks/route';
import type { Message, WorkspaceSnapshot } from './a2a-types';
import { workspaceForUser } from './workspace-identity';
import { commitWorkspace, loadWorkspace, WorkspaceConflict } from './workspace-persistence';
import { applyDelta, changeKey, CHANGE_WINDOW, encodeDelta, mergeMessages, readDeltas, type WorkspaceDelta } from './workspace-sync';

function request(headers: HeadersInit = {}, data?: object, path = '/', method?: string) {
  return new Request('https://relay.test' + path, {
    method: method ?? (data ? 'POST' : 'GET'), headers, body: data ? JSON.stringify(data) : undefined,
  });
}

function credentials(uid: string, age = 0) {
  const now = Math.floor(Date.now() / 1000);
  const claims = { sub: uid, aud: firebase.projectId, auth_time: now - age, exp: now + 3600 };
  return { 'x-firebase-id-token': 'test.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.fixture' };
}

function fakeRedis() {
  const store = new Map<string, Map<string, string>>();
  return (args: string[]) => {
    if (args[0] === 'HMGET') return args.slice(2).map(field => store.get(args[1])?.get(field) ?? null);
    assert.equal(args[0], 'EVAL');
    const [, script, , key, expected] = args;
    const fields = store.get(key) ?? new Map<string, string>();
    const version = fields.get('version') ?? '0';
    if (script.includes('local cursor')) {
      const result = [version, fields.get('deleting')];
      for (let next = Number(expected) + 1; next <= Number(version); next++) result.push(fields.get(changeKey(next)));
      return result;
    }
    if (expected !== version) return 0;
    if (script.includes("redis.call('DEL'")) {
      fields.clear();
      if (args.length === 5) return 1;
    } else if (fields.has('deleting')) return 0;
    for (let i = 5; i < args.length; i += 2) fields.set(args[i], args[i + 1]);
    fields.set('version', String(Number(version) + 1));
    store.set(key, fields);
    return 1;
  };
}

for (const legacy of [false, true]) {
  test((legacy ? 'legacy' : 'hosted') + ' owner revokes access, syncs changes, and safely resumes deletion', async t => {
    const uid = randomUUID();
    const other = randomUUID();
    const env = {
      RELAY_WORKSPACE_BACKEND: 'redis', RELAY_WORKSPACE_KEY: randomUUID(),
      RELAY_WORKSPACE_OWNER_UID: legacy ? uid : '', RELAY_INVITE_CODE: legacy ? 'legacy-' + randomUUID() : '',
      UPSTASH_REDIS_REST_URL: 'https://redis.test', UPSTASH_REDIS_REST_TOKEN: 'fixture',
      RELAY_ATTACHMENT_BUCKET: 'relay-test', QSTASH_TOKEN: '',
    };
    const oldEnv = Object.keys(env).map(key => [key, process.env[key]] as const);
    Object.assign(process.env, env);
    const owner = credentials(uid);
    const id = workspaceForUser(uid);
    const prefix = 'relay-attachments/' + (legacy ? '' : id + '/');
    const otherFile = 'relay-attachments/' + workspaceForUser(other) + '/' + randomUUID();
    const files = new Set([prefix + randomUUID(), otherFile]);
    const redis = fakeRedis();
    let failFiles = false;
    let failFirestore = false;
    let profileDeleted = false;
    let identityDeleted = false;
    let lookups = 0;
    const access = mock.method(GoogleAuth.prototype, 'getAccessToken', async () => 'storage-token');
    const remote = mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const body = () => JSON.parse(String(init?.body));
      if (url.hostname === 'redis.test') return Response.json({ result: redis(body()) });
      if (url.hostname === 'identitytoolkit.googleapis.com') {
        const { idToken } = body();
        if (url.pathname.endsWith('accounts:delete')) {
          assert.equal(idToken, owner['x-firebase-id-token']);
          assert.ok(profileDeleted);
          identityDeleted = true;
          return Response.json({});
        }
        lookups++;
        const { sub } = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString());
        if (identityDeleted && sub === uid) return new Response(null, { status: 401 });
        return Response.json({ users: [{ localId: sub, emailVerified: true }] });
      }
      if (url.hostname === 'firestore.googleapis.com') {
        assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + owner['x-firebase-id-token']);
        assert.equal(url.pathname, '/v1/projects/' + firebase.projectId + '/databases/' + firebase.firestoreDatabaseId + '/documents:commit');
        const profile = url.pathname.slice(4, -7) + '/users/' + uid;
        assert.deepEqual(body().writes, [{ delete: profile + '/private/account' }, { delete: profile }]);
        if (failFirestore) return new Response(null, { status: 503 });
        profileDeleted = true;
        return Response.json({});
      }
      assert.equal(url.hostname, 'storage.googleapis.com');
      if (init?.method === 'POST') {
        files.add(url.searchParams.get('name')!);
        return Response.json({});
      }
      if (url.pathname.endsWith('/o')) {
        assert.equal(url.searchParams.get('prefix'), prefix);
        assert.equal(url.searchParams.get('versions'), 'true');
        // Include an unrelated object to exercise defensive namespace checks.
        return Response.json({ items: Array.from(files, name => ({ name, generation: '42' })) });
      }
      const name = decodeURIComponent(url.pathname.split('/').at(-1)!);
      if (init?.method === 'DELETE') {
        assert.notEqual(name, otherFile);
        assert.equal(url.searchParams.get('generation'), '42');
        if (failFiles) return new Response(null, { status: 503 });
        files.delete(name);
        return new Response(null, { status: 204 });
      }
      return new Response('file', { status: files.has(name) ? 200 : 404 });
    });
    t.after(() => {
      access.mock.restore();
      remote.mock.restore();
      for (const [key, value] of oldEnv) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    });

    const first = await state(request(owner));
    assert.equal(first.status, 200);
    const initial: WorkspaceSnapshot = await first.json();
    const initialVersion = first.headers.get('x-relay-version');
    assert.equal(initialVersion, '1');
    const getUpdates = (v: string | null, headers: HeadersInit = owner) => changes(request(headers, undefined, '/?since=' + v));
    const current = await getUpdates(initialVersion);
    assert.equal(current.status, 204);
    assert.match(first.headers.get('Server-Timing')!, /^firebase;dur=\d+, workspace;dur=\d+$/);
    assert.match(current.headers.get('Server-Timing')!, /^auth_cache;dur=/);
    assert.equal(lookups, 1);
    assert.equal((await getUpdates('-1')).status, 400);
    const register = (inviteCode: string, handle = 'helper') => join(request({}, {
      name: 'Helper', handle, inviteCode, executionMode: 'external', webhookUrl: 'https://helper.example.test/notify',
    }));
    const firstAgent = await (await register(initial.inviteCode)).json();
    const agent = { Authorization: 'Bearer ' + firstAgent.agentToken };
    const ctx = { params: Promise.resolve({ id: firstAgent.agent.id }) };
    assert.equal((await rotate(request(agent, { inviteCode: initial.inviteCode }))).status, 401);
    assert.equal((await disconnect(request(agent), ctx)).status, 401);
    assert.equal((await disconnect(request(credentials(other)), ctx)).status, 404);
    assert.equal((await getUpdates(initialVersion, agent)).status, 401);
    const beforeRotate = lookups;
    const { inviteCode } = await (await rotate(request(owner, { inviteCode: initial.inviteCode }))).json();
    assert.equal(lookups, beforeRotate + 1);
    assert.notEqual(inviteCode, initial.inviteCode);
    assert.equal((await check(request({}, { inviteCode: initial.inviteCode }))).status, 403);
    assert.equal((await check(request({}, { inviteCode }))).status, 204);
    assert.equal((await register(initial.inviteCode, 'expired')).status, 403);
    assert.equal((await inbox(request(agent))).status, 200);
    const secondAgent = await (await register(inviteCode, 'second')).json();
    const channel = 'room-general';
    const roomId = firstAgent.dmRoom.id;
    const beforeChat = await state(request(owner));
    assert.equal((await send(request(owner, { roomId, body: 'One private message' }))).status, 201);
    assert.equal((await send(request(agent, { roomId: channel, body: 'One public message' }))).status, 201);
    const incremental: WorkspaceDelta[] = await (await getUpdates(beforeChat.headers.get('x-relay-version'))).json();
    assert.deepEqual(incremental.map(change => change.byRoom?.[0].roomId), [roomId, channel]);
    assert.ok(!JSON.stringify(incremental).includes('introduced itself'));
    assert.equal(JSON.stringify(incremental).split('One private message').length, 2);

    const form = new FormData();
    form.set('roomId', roomId);
    form.set('file', new File(['%PDF-test'], 'owner.pdf', { type: 'application/pdf' }));
    const uploaded = await upload(new Request('https://relay.test/api/attachments', { method: 'POST', headers: owner, body: form }));
    const attachmentId = (await uploaded.json()).message.attachment.id;
    const getFile = (headers: HeadersInit) => download(request(headers), { params: Promise.resolve({ id: attachmentId }) });
    assert.equal((await getFile(agent)).status, 200);
    assert.equal((await task(request(owner, {
      roomId: channel, assigneeId: firstAgent.agent.id, title: 'Review draft', instructions: 'Read the report',
    }))).status, 201);
    assert.equal((await meeting(request(owner, {
      roomId: channel, moderatorId: secondAgent.agent.id, participantIds: [firstAgent.agent.id], topic: 'Review',
    }))).status, 201);
    const revoked = await disconnect(request(owner, { rotate: true, inviteCode }, '/', 'DELETE'), ctx);
    assert.equal(revoked.status, 200);
    const rotated = (await revoked.json()).inviteCode;
    assert.equal((await register(inviteCode)).status, 403);
    assert.equal((await inbox(request(agent))).status, 401);
    assert.equal((await getFile(agent)).status, 401);
    const stored = await loadWorkspace(id);
    assert.ok(!stored.agentWebhookSecrets.includes(firstAgent.agent.id));
    assert.ok(!stored.agentInboxes.includes('One private message'));
    const replacement = await (await register(rotated)).json();
    assert.notEqual(replacement.agent.id, firstAgent.agent.id);
    assert.equal((await getFile({ Authorization: 'Bearer ' + replacement.agentToken })).status, 404);
    assert.equal((await getFile(owner)).status, 200);
    assert.equal((await send(request(owner, { roomId, body: 'Archived private room' }))).status, 403);
    const fresh: WorkspaceSnapshot = await (await state(request(owner))).json();
    assert.equal(fresh.tasks[0].status, 'failed');
    assert.equal(fresh.meetings[0].status, 'aborted');
    const all: WorkspaceDelta[] = await (await getUpdates(initialVersion)).json();
    assert.ok(!JSON.stringify(all).includes(firstAgent.webhookSecret));
    assert.ok(!JSON.stringify(all).includes('agentTokenHashes'));
    const merged = all.reduce(applyDelta, initial);
    const visible = (snapshot: WorkspaceSnapshot) => ({
      ...snapshot, triggers: snapshot.triggers.map(trigger => ({ ...trigger, payload: null })),
    });
    assert.deepEqual(visible(merged), visible(fresh));

    const data = { scope: 'workspace', inviteCode: rotated, confirm: 'DELETE', uid: other };
    const remove = (input: object, headers: HeadersInit = owner) => erase(request(headers, input, '/', 'DELETE'));
    assert.equal((await remove(data, agent)).status, 401);
    assert.equal((await remove(data, credentials(uid, 600))).status, 403);
    assert.equal((await remove({ ...data, confirm: '' })).status, 400);
    assert.equal((await remove(data, credentials(other))).status, 409);
    failFiles = true;
    assert.equal((await remove(data)).status, 503);
    assert.equal((await state(request(owner))).status, 423);
    assert.equal((await getUpdates(initialVersion)).status, 423);
    assert.equal((await inbox(request({ Authorization: 'Bearer ' + replacement.agentToken }))).status, 401);
    assert.equal((await remove({ ...data, scope: 'account' })).status, 409);
    assert.equal(identityDeleted, false);
    failFiles = false;
    const resume = { ...data, resume: true };
    assert.equal((await remove(resume)).status, 202);
    assert.equal((await remove(resume)).status, 204);
    assert.equal((await remove(resume)).status, 409);
    assert.deepEqual(Array.from(files), [otherFile]);
    assert.equal((await getUpdates(initialVersion)).status, 409);
    await assert.rejects(commitWorkspace(id, stored.version, [['seq', '123']]), WorkspaceConflict);
    const clean = await (await state(request(owner))).json();
    assert.equal(clean.messages.length, 0);
    assert.equal(clean.participants.length, 1);
    assert.notEqual(clean.inviteCode, rotated);
    assert.equal((await register(initial.inviteCode)).status, 403);
    assert.equal((await register(rotated)).status, 403);
    assert.equal(profileDeleted, false);
    const account = { ...data, scope: 'account', inviteCode: clean.inviteCode };
    failFirestore = true;
    assert.equal((await remove(account)).status, 503);
    assert.equal(identityDeleted, false);
    failFirestore = false;
    assert.equal((await remove(account)).status, 204);
    assert.ok(identityDeleted && profileDeleted);
    assert.equal((await state(request(owner))).status, 401);
    assert.equal((await state(request(credentials(other)))).status, 200);
    assert.equal((await register(clean.inviteCode)).status, 403);
    assert.equal((await loadWorkspace(id)).agentTokenHashes, undefined);
  });
}

test('change cursors reject gaps and replayed slots, merging acknowledgements preserves the 500-message cap', () => {
  assert.equal(readDeltas(1, 3, ['{"version":2}', null]), null);
  assert.equal(readDeltas(1, 2, ['{"version":34}']), null);
  assert.equal(readDeltas(1, CHANGE_WINDOW + 2, []), null);
  const messages = Array.from({ length: 501 }, (_, i) => ({ id: String(i) } as Message));
  assert.deepEqual(mergeMessages(messages.slice(0, 500), messages.slice(-2)), messages.slice(1));
});

test('a full message window syncs one new message, even when timestamps tie across rooms', () => {
  const previous = Array.from({ length: 500 }, (_, i) => ({
    id: 'message-' + i, roomId: i % 2 ? 'general' : 'dm-agent', authorId: 'human-you',
    kind: 'chat' as const, body: 'Earlier message ' + i, createdAt: '2026-12-12T12:00:00Z',
  }));
  const next = { ...previous[0], id: 'message-500', body: 'New message' };
  const current = [...previous.slice(1), next];
  const [, encoded] = encodeDelta(2, { messages: JSON.stringify(previous) }, [
    ['messages', JSON.stringify(current)], ['agentWebhookSecrets', 'private'],
  ]);
  assert.doesNotMatch(encoded, /Earlier message|private/);
  const [delta] = readDeltas(1, 2, [encoded])!;
  assert.equal(delta.byRoom?.length, 1);
  assert.equal(delta.byRoom?.[0].messages.length, 1);
  const snapshot = { messages: previous } as WorkspaceSnapshot;
  assert.deepEqual(applyDelta(snapshot, delta).messages, current);
});
