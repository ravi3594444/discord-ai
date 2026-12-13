// Run after npm run build using Node 24 and CHROMIUM_PATH if needed.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { unstable_dev } from 'wrangler';
import firebase from '../firebase-applet-config.json' with { type: 'json' };
import { keyResponse, testToken } from './firebase-fixture.ts';

const uid = 'fixture-' + crypto.randomUUID();
const token = testToken(uid);
const port = process.env.TEST_PORT || '3159';
const base = 'http://127.0.0.1:' + port;
const secret = crypto.randomUUID();
const serverCalls = [];
const requests = [];
const errors = [];
let holdAuth = null;
const worker = await unstable_dev('cloudflare/workspace.ts', {
  ip: '127.0.0.1', port: 0, config: 'cloudflare/wrangler.jsonc', local: true, logLevel: 'error', persist: false,
  vars: { RELAY_CLOUDFLARE_SECRET: secret },
  experimental: { disableExperimentalWarning: true, forceLocal: true, disableDevRegistry: true, watch: false },
});
const localWorker = 'http://127.0.0.1:' + worker.port;
const proc = fork('node_modules/next/dist/bin/next', ['start', '-H', '127.0.0.1', '-p', port], {
  execArgv: ['--import', new URL('./live-server.mjs', import.meta.url).href],
  env: {
    HOME: process.env.HOME, PATH: process.env.PATH, VERCEL: '1', NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1', RELAY_WORKSPACE_BACKEND: 'cloudflare',
    RELAY_WORKSPACE_KEY: 'test', RELAY_CLOUDFLARE_SECRET: secret, RELAY_CLOUDFLARE_URL: 'relay.example.workers.dev',
    LOCAL_WORKER: localWorker, TEST_KEYS: await keyResponse().text(),
  },
});
proc.on('message', message => serverCalls.push(message));
let browser;

async function client(remaining = 3600) {
  const page = await browser.newPage({ viewport: { width: 1360, height: 840 } });
  page.setDefaultTimeout(9000);
  if (remaining < 3600) await page.clock.install({ time: new Date() });
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/') || url.hostname.endsWith('googleapis.com')) requests.push(url.pathname);
  });
  await page.route('**/__fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.route('https://**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'identitytoolkit.googleapis.com' && url.pathname.endsWith('accounts:lookup')) {
      if (holdAuth) await holdAuth;
      return route.fulfill({ json: { users: [{ localId: uid, email: 'test@example.test', displayName: 'Test', emailVerified: true }] } });
    }
    if (url.hostname === 'securetoken.googleapis.com' && url.pathname === '/v1/token') {
      return route.fulfill({ json: { access_token: token, expires_in: '3600', refresh_token: 'renewed' } });
    }
    if (url.hostname === 'firestore.googleapis.com') {
      return route.fulfill({ json: [{ found: { name: 'projects/' + firebase.projectId + '/databases/' +
        firebase.firestoreDatabaseId + '/documents/users/' + uid, fields: { uid: { stringValue: uid } }, updateTime: new Date().toISOString() }, readTime: new Date().toISOString() }] });
    }
    return route.abort();
  });
  await page.addInitScript(port => {
    const WS = window.WebSocket;
    const stats = window.live = { active: 0, max: 0, since: [], frames: [] };
    window.WebSocket = class extends WS {
      constructor(url, protocols) {
        super(url.replace('wss://relay.example.workers.dev/', 'ws://127.0.0.1:' + port + '/'), protocols);
        window.disconnectLive = () => this.close(4000);
        stats.since.push(Number(new URL(url).searchParams.get('since')));
        this.addEventListener('open', () => { stats.max = Math.max(stats.max, ++stats.active); });
        this.addEventListener('close', () => { stats.active--; });
        this.addEventListener('message', ({ data }) => {
          const event = JSON.parse(data);
          stats.frames.push([event.type, event.delta?.version || event.version || event.state || event.online === true]);
        });
      }
    };
  }, worker.port);
  await page.goto(base + '/__fixture');
  await page.evaluate(({ apiKey, uid, token, remaining }) => {
    localStorage.setItem('firebase:authUser:' + apiKey + ':[DEFAULT]', JSON.stringify({
      uid, email: 'test@example.test', emailVerified: true, displayName: 'Test', isAnonymous: false,
      providerData: [{ providerId: 'google.com', uid, email: 'test@example.test', displayName: 'Test' }],
      stsTokenManager: { accessToken: token, refreshToken: 'fixture', expirationTime: Date.now() + remaining * 1000 },
      apiKey, appName: '[DEFAULT]',
    }));
    localStorage.setItem('relay-connection-guide:' + uid, '1');
  }, { apiKey: firebase.apiKey, uid, remaining,
    token: remaining === 3600 ? token : testToken(uid, { exp: Math.floor(Date.now() / 1000) + remaining }) });
  return page;
}

const chat = page => page.getByPlaceholder('Message #general');
const status = (page, value) => page.locator('[data-connection="' + value + '"]').waitFor();
const message = (page, text) => page.getByText(text, { exact: true });
const send = async (page, text) => {
  await chat(page).fill(text);
  await chat(page).press('Enter');
  await message(page, text).waitFor();
  await page.waitForFunction(() => !document.querySelector('textarea[placeholder="Message #general"]').value);
};

try {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(base + '/api/release')).ok) break; } catch { /* Next is starting. */ }
    await wait(150);
  }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' });
  const a = await client();
  const b = await client();
  let start = Date.now();
  await a.goto(base + '/workspace', { waitUntil: 'domcontentloaded' });
  await chat(a).waitFor();
  await chat(a).fill('draft while creating');
  assert.equal(await a.locator('[data-connection="connected"]').count(), 0);
  console.log('First visit, composer editable at', Date.now() - start, 'ms with 1800 ms creation delay');
  await status(a, 'connected');
  assert.equal(await chat(a).inputValue(), 'draft while creating');
  await chat(a).fill('');
  await send(a, 'Persisted before reload');
  await a.waitForFunction(() => window.live.frames.some(([type]) => type === 'delta'));
  await wait(150);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  holdAuth = gate;
  start = Date.now();
  await a.reload({ waitUntil: 'domcontentloaded' });
  await message(a, 'Persisted before reload').waitFor();
  const reloadMs = Date.now() - start;
  assert.equal(await a.locator('[inert]').count(), 1);
  holdAuth = null;
  release();
  console.log('Cached message visible before Firebase SDK restoration finished in', reloadMs, 'ms');
  assert.ok(reloadMs < 1000);
  await status(a, 'connected');
  await b.goto(base + '/workspace');
  await status(b, 'connected');
  await a.getByText(/1 peer online/).waitFor();
  const beforeActivity = requests.length;
  const headers = { 'x-firebase-id-token': token };
  const snapshot = async () => {
    const result = await fetch(base + '/api/state', { headers });
    assert.equal(result.status, 200);
    return { version: result.headers.get('x-relay-version'), data: await result.json() };
  };
  const prior = await snapshot();
  const warmCalls = serverCalls.length;
  for (let index = 0; index < 5; index++) await snapshot();
  assert.equal(serverCalls.length, warmCalls);
  console.log('Warm server verification, 5 state reads with zero calls to Google');
  start = Date.now();
  await chat(a).fill('typing');
  await message(b, 'Typing on another device…').waitFor();
  const typingMs = Date.now() - start;
  console.log('Composing event visible on other client in', typingMs, 'ms');
  assert.ok(typingMs < 500);
  await chat(a).fill('');
  await message(b, 'Typing on another device…').waitFor({ state: 'hidden' });
  await message(a, 'Read on another device').waitFor();
  assert.equal(requests.length, beforeActivity);
  assert.deepEqual(await snapshot(), prior);
  await send(a, 'Seen on client two');
  await message(b, 'Seen on client two').waitFor();
  await message(a, 'Read on another device').waitFor();
  const checkpoint = await a.evaluate(() => window.live.frames.filter(([type]) => type === 'delta').at(-1)[1]);
  const offset = requests.length;
  start = Date.now();
  await a.context().setOffline(true);
  await status(a, 'offline');
  await b.getByText(/1 peer online/).waitFor({ state: 'hidden' });
  await chat(a).fill('Sent from the offline tab');
  await chat(a).press('Enter');
  const missed = ['First while offline', 'Second while offline', 'Third while offline'];
  for (const text of missed) await send(b, text);
  await wait(Math.max(0, 30050 - (Date.now() - start)));
  assert.equal(await message(a, missed[0]).count(), 0);
  assert.deepEqual(requests.slice(offset), missed.map(() => '/api/messages'));
  const offlineMs = Date.now() - start;
  start = Date.now();
  await a.context().setOffline(false);
  await status(a, 'connected');
  for (const text of missed) {
    await message(a, text).waitFor();
    assert.equal(await message(a, text).count(), 1);
    assert.equal(await message(b, text).count(), 1);
  }
  await message(b, 'Sent from the offline tab').waitFor();
  await message(a, 'Sent from the offline tab').waitFor();
  await a.waitForFunction(n => window.live.frames.some(([type, version]) => type === 'delta' && version === n), checkpoint + 4);
  const stats = await a.evaluate(() => window.live);
  assert.equal(stats.max, 1);
  assert.equal(stats.active, 1);
  assert.equal(stats.since.at(-1), checkpoint);
  assert.deepEqual(stats.frames.filter(([type, n]) => type === 'delta' && n > checkpoint).map(([, n]) => n),
    [1, 2, 3, 4].map(i => checkpoint + i));
  console.log('Offline', offlineMs, 'ms, recovered in', Date.now() - start, 'ms. Cursor', checkpoint, 'replayed 3/3 once');
  assert.equal(await b.evaluate(() => window.live.max), 1);
  assert.equal(requests.filter(path => path.startsWith('/api/state')).length, 2);
  assert.deepEqual(serverCalls, ['jwks']);
  assert.deepEqual(errors, []);
  console.log('PASS one socket per client, presence, typing, receipts, no polling. Server calls', serverCalls);
  console.log('PASS offline send, exactly one queued message delivered back to the online client');
  const attempts = [Date.now()];
  await a.route('**/api/live/ticket', async route => {
    attempts.push(Date.now());
    if (attempts.length < 4) await route.abort();
    else await route.continue();
  }, { times: 3 });
  await a.evaluate(() => window.disconnectLive());
  await status(a, 'reconnecting');
  await send(b, 'Buffered during backoff');
  await status(a, 'connected');
  await message(a, 'Buffered during backoff').waitFor();
  const delays = attempts.slice(1).map((time, i) => time - attempts[i]);
  assert.equal(delays.length, 3);
  assert.ok(delays[0] >= 350 && delays[1] >= 750 && delays[2] >= 1500);
  console.log('PASS exponential backoff after forced socket close and two failed handshakes, ms', delays);
  const restored = await snapshot();
  assert.equal(restored.data.messages.filter(message => message.body === 'Sent from the offline tab').length, 1);
  // Simulate an acknowledged write whose HTTP response never reaches the UI.
  await a.route('**/api/messages', async route => {
    const accepted = await route.fetch();
    assert.equal(accepted.status(), 201);
    await route.abort();
  }, { times: 1 });
  await send(a, 'Response was lost');
  assert.equal((await snapshot()).data.messages.filter(message => message.body === 'Response was lost').length, 1);
  await a.context().setOffline(true);
  await status(a, 'offline');
  const post = async (path, body, extra = headers) => {
    const response = await fetch(base + path, {
      method: 'POST', headers: { ...extra, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    assert.equal(response.status, 201);
    return response.json();
  };
  for (let i = 1; i <= 33; i++) await post('/api/messages', { roomId: 'room-general', body: 'Gap message ' + i });
  await a.context().setOffline(false);
  await status(a, 'connected');
  await message(a, 'Gap message 33').waitFor();
  assert.equal(await a.getByText(/^Gap message [0-9]+$/).count(), 33);
  assert.equal(requests.filter(path => path.startsWith('/api/state')).length, 3);
  console.log('PASS lost response deduplicated, 33-message gap recovered in one snapshot');
  const register = handle => post('/api/agents/join', {
    inviteCode: prior.data.inviteCode, name: handle, handle, executionMode: 'external',
  }, {});
  const agent = await register('helper');
  const other = await register('second');
  const ticket = await fetch(base + '/api/live/ticket', { headers: { authorization: 'Bearer ' + agent.agentToken } });
  const { url, protocol, ticket: signed } = await ticket.json();
  const socket = new WebSocket(localWorker.replace('http:', 'ws:') + new URL(url).pathname + '?v=2', [protocol, signed]);
  const frames = [];
  const deliveries = Promise.withResolvers();
  socket.onmessage = ({ data }) => {
    const frame = JSON.parse(data);
    frames.push(frame);
    if (frame.type === 'inbox' && data.includes('For helper')) deliveries.resolve();
  };
  try {
    await once(socket, 'open', { signal: AbortSignal.timeout(4000) });
    await post('/api/messages', { roomId: other.dmRoom.id, body: 'Private for second' });
    await post('/api/messages', { roomId: agent.dmRoom.id, body: 'For helper' });
    await Promise.race([deliveries.promise, wait(3000, undefined, { ref: false }).then(() => assert.fail('Missing agent push'))]);
    assert.ok(frames.every(frame => frame.type !== 'delta' && frame.inviteCode === undefined));
    assert.equal(JSON.stringify(frames).includes('Private for second'), false);
    assert.equal(frames.filter(frame => frame.type === 'inbox' && frame.item.agentId !== agent.agent.id).length, 0);
    console.log('PASS scoped push to one agent, no other DM or owner frames');
  } finally { socket.close(); }
  assert.deepEqual(serverCalls, ['jwks']);
  assert.deepEqual(errors, []);
  await a.getByRole('button', { name: 'Sign out', exact: true }).first().click();
  await a.getByRole('button', { name: 'Sign in with Google' }).waitFor();
  await a.waitForFunction(async uid => {
    const db = await new Promise(resolve => { const req = indexedDB.open('relay-chat-v1'); req.onsuccess = () => resolve(req.result); });
    const req = db.transaction('snapshots').objectStore('snapshots').get(uid);
    return new Promise(resolve => { req.onsuccess = () => { db.close(); resolve(!req.result); }; });
  }, uid);
  console.log('PASS sign-out clears the workspace cache');
  const renewable = await client(320);
  await renewable.goto(base + '/workspace');
  await status(renewable, 'connected');
  const refreshed = renewable.waitForResponse(response => response.url().includes('securetoken.googleapis.com/v1/token'));
  await renewable.clock.fastForward(85_000);
  assert.equal((await refreshed).status(), 200);
  await status(renewable, 'connected');
  assert.equal(await renewable.evaluate(() => window.live.since.length), 1);
  assert.equal(requests.filter(path => path === '/v1/token').length, 1);
  console.log('PASS automatic token refresh near expiry with one open socket');
  console.log('Browser SDK restorations', requests.filter(path => path.endsWith('accounts:lookup')).length,
    'profile reads', requests.filter(path => path.endsWith(':batchGet')).length);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  if (proc.exitCode === null) { proc.kill('SIGTERM'); await once(proc, 'exit'); }
  await worker.stop();
}
