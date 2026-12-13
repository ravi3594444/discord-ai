import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { mock } from 'node:test';
import { GET as state } from '../app/api/state/route';
import { GET as changes } from '../app/api/state/changes/route';
import { POST as join } from '../app/api/agents/join/route';
import firebase from '../firebase-applet-config.json';
import type { WorkspaceSnapshot } from './a2a-types';
import { recentlyVerifiedUser, verifyFirebaseUser } from './firebase-server-auth';
import { readWorkspace } from './workspace-client';
import { workspaceErrorNotice } from './workspace-errors';
import { createWorkspaceInvite, workspaceForUser } from './workspace-identity';
import { createWorkspaceLiveConnection } from './workspace-cloudflare';

test('only an exact verified token is reusable, for at most a minute and never past expiry', async t => {
  const uid = randomUUID();
  let now = Math.floor(Date.now() / 1000) * 1000;
  const clock = mock.method(Date, 'now', () => now);
  let allowed = true;
  const lookup = mock.method(globalThis, 'fetch', async () => allowed
    ? Response.json({ users: [{ localId: uid, emailVerified: true }] })
    : new Response(null, { status: 401 }));
  t.after(() => {
    clock.mock.restore();
    lookup.mock.restore();
  });
  const issue = (seconds: number) => {
    const claims = { sub: uid, aud: firebase.projectId, exp: now / 1000 + seconds };
    return 'test.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.fixture';
  };
  const token = issue(3600);
  assert.equal(recentlyVerifiedUser(token), null);
  await verifyFirebaseUser(token);
  assert.equal(recentlyVerifiedUser(token + 'other'), null);
  now += 59_000;
  assert.equal(recentlyVerifiedUser(token), uid);
  now += 1_000;
  assert.equal(recentlyVerifiedUser(token), null);
  const short = issue(2);
  await verifyFirebaseUser(short);
  now += 2_000;
  assert.equal(recentlyVerifiedUser(short), null);
  await verifyFirebaseUser(token);
  allowed = false;
  assert.equal(await verifyFirebaseUser(token), null);
  assert.equal(recentlyVerifiedUser(token), null);
});

test('snapshot fallback gets its own deadline and leaving the session still cancels reads', async t => {
  const session = new AbortController();
  const signals: AbortSignal[] = [];
  const deadlines: number[] = [];
  const timeout = mock.method(AbortSignal, 'timeout', (ms: number) => {
    deadlines.push(ms);
    return new AbortController().signal;
  });
  const network = mock.method(globalThis, 'fetch', async (_input: RequestInfo | URL, init?: RequestInit) => {
    signals.push(init!.signal!);
    return new Response(null, { status: signals.length === 1 ? 409 : 503 });
  });
  t.after(() => {
    network.mock.restore();
    timeout.mock.restore();
  });
  await readWorkspace({ version: 1, etag: null, snapshot: {} as WorkspaceSnapshot }, 'fixture', session.signal);
  assert.equal(signals.length, 2);
  assert.notEqual(signals[0], signals[1]);
  assert.ok(deadlines.length >= 2 && deadlines.every(ms => ms > 21_000));
  session.abort();
  assert.ok(signals.every(signal => signal.aborted));
});

test('Cloudflare workspace loading gives the owner safe diagnostics and preserves recovery paths', async t => {
  const user = randomUUID();
  const token = randomUUID();
  const id = workspaceForUser(user);
  const secret = randomUUID();
  const settings = {
    RELAY_WORKSPACE_BACKEND: 'cloudflare',
    RELAY_WORKSPACE_KEY: 'prod\n',
    RELAY_CLOUDFLARE_URL: 'relay.example.workers.dev',
    RELAY_CLOUDFLARE_SECRET: secret + '\n',
  };
  const saved = Object.keys(settings).map(key => [key, process.env[key]] as const);
  const logs: string[] = [];
  const log = mock.method(console, 'error', (...args: unknown[]) => { logs.push(JSON.stringify(args)); });
  const privateText = 'private-upstream-message';
  let readStatus = 200;
  let writeStatus = 204;
  let invalidResponse = false;
  let firebaseDown = false;
  let accountRemoved = false;
  let workerCalls = 0;
  let writes = 0;
  const network = mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname === 'identitytoolkit.googleapis.com') {
      if (firebaseDown) throw new Error(privateText);
      if (accountRemoved) return new Response(null, { status: 401 });
      return Response.json({ users: [{ localId: user, emailVerified: true }] });
    }
    workerCalls++;
    assert.equal(url.origin, 'https://relay.example.workers.dev');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + secret);
    assert.equal(init?.redirect, 'manual');
    if (url.pathname.endsWith('/changes')) return new Response(null, { status: 404 });
    assert.equal(url.pathname, '/internal/prod:' + id + '/state');
    if (init?.method === 'POST') {
      writes++;
      return new Response(null, { status: writeStatus });
    }
    if (!readStatus) throw new Error(privateText);
    if (readStatus !== 200) return new Response(privateText, { status: readStatus });
    return invalidResponse ? Response.json({ error: privateText }) : Response.json({});
  });
  t.after(() => {
    log.mock.restore();
    network.mock.restore();
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, settings);
  const owner = (path = '/api/state') => new Request('https://relay.test' + path, {
    headers: { 'x-firebase-id-token': token },
  });
  async function expectFailure(code: string) {
    const result = await state(owner());
    assert.equal(result.status, 503);
    assert.equal(result.headers.get('X-Relay-Error'), code);
    assert.match(result.headers.get('Cache-Control')!, /no-store/);
    assert.ok(workspaceErrorNotice(code)?.includes(code));
    const output = [await result.text(), ...result.headers.values(), ...logs].join(' ');
    for (const privateValue of [user, token, secret, id, privateText, settings.RELAY_CLOUDFLARE_URL]) {
      assert.ok(!output.includes(privateValue));
    }
  }
  assert.equal(workspaceErrorNotice(privateText), null);
  assert.equal(workspaceErrorNotice('constructor'), null);
  assert.equal((await state(new Request('https://relay.test/api/state'))).status, 401);
  firebaseDown = true;
  await expectFailure('FIREBASE_UNAVAILABLE');
  firebaseDown = false;
  for (const [key, value, code] of [
    ['RELAY_CLOUDFLARE_URL', 'https://*-relay.example.workers.dev', 'WORKER_URL'],
    ['RELAY_CLOUDFLARE_URL', 'http://relay.example.workers.dev', 'WORKER_URL'],
    ['RELAY_CLOUDFLARE_URL', '', 'WORKER_URL'],
    ['RELAY_CLOUDFLARE_SECRET', 'short', 'WORKER_SECRET'],
    ['RELAY_WORKSPACE_KEY', 'invalid:key', 'WORKSPACE_KEY'],
  ]) {
    process.env[key] = value;
    await expectFailure(code);
    Object.assign(process.env, settings);
  }
  assert.equal(workerCalls, 0);
  for (const [status, code] of [
    [0, 'WORKER_NETWORK'], [401, 'WORKER_AUTH'], [403, 'WORKER_ACCESS'],
    [302, 'WORKER_ACCESS'], [404, 'WORKER_ROUTE'], [503, 'WORKER_READ'],
  ] as const) {
    readStatus = status;
    await expectFailure(code);
  }
  assert.ok(logs.some(line => line.includes('WORKER_AUTH') && line.includes('401')));
  const invite = await join(new Request('https://relay.test/api/agents/join', {
    method: 'POST', body: JSON.stringify({ inviteCode: createWorkspaceInvite(id) }),
  }));
  assert.equal(invite.status, 503);
  assert.equal(invite.headers.has('X-Relay-Error'), false);
  readStatus = 200;
  invalidResponse = true;
  await expectFailure('WORKER_RESPONSE');
  assert.equal(writes, 0);
  invalidResponse = false;
  // A warm instance might still have a recent verification after another
  // instance finished account deletion. It cannot recreate that workspace.
  const claims = { sub: user, aud: firebase.projectId, exp: Math.floor(Date.now() / 1000) + 3600 };
  const verified = 'test.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.fixture';
  assert.equal(await verifyFirebaseUser(verified), user);
  assert.equal(recentlyVerifiedUser(verified), user);
  accountRemoved = true;
  const stale = owner();
  stale.headers.set('x-firebase-id-token', verified);
  assert.equal((await state(stale)).status, 401);
  assert.equal(recentlyVerifiedUser(verified), null);
  assert.equal(writes, 0);
  accountRemoved = false;
  writeStatus = 503;
  await expectFailure('WORKER_WRITE');
  writeStatus = 409;
  assert.equal((await state(owner())).status, 409);
  writeStatus = 204;
  const success = await state(owner());
  assert.equal(success.status, 200);
  assert.equal(success.headers.has('X-Relay-Error'), false);
  assert.equal((await changes(owner('/api/state/changes?since=1'))).status, 409);
  const live = await createWorkspaceLiveConnection(id, { origin: 'https://relay.test' });
  assert.equal(live.url, 'wss://relay.example.workers.dev/live/prod:' + id);
});
