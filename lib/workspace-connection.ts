import type { User } from 'firebase/auth';
import type { Activity, LiveEvent } from './relay-live-protocol';
import { cacheWorkspace, cachedWorkspace, forgetWorkspace } from './workspace-cache';
import { readWorkspace, workspaceRequestSignal, type WorkspaceRead } from './workspace-client';
import { workspaceErrorNotice } from './workspace-errors';
import { applyDelta, incomingMessages } from './workspace-sync';

export type ConnectionState = 'loading' | 'connected' | 'reconnecting' | 'offline' | 'unavailable' | 'sign-in-required';

type Callbacks = {
  update: (read: WorkspaceRead, previous: WorkspaceRead | null) => void;
  state: (state: ConnectionState, issue?: string | null) => void;
  activity: (event: Exclude<LiveEvent, { type: 'delta' | 'reset' }> | null) => void;
  blocked: (scope?: 'account' | 'workspace') => void;
};

// One instance per signed-in workspace tab. An attempt owns its HTTP requests,
// socket and expiry timer. Stale callbacks cannot replace a newer connection.
export function connectWorkspace(user: User, live: boolean, callbacks: Callbacks) {
  let read: WorkspaceRead | null = null;
  let attempt: AbortController | undefined;
  let socket: WebSocket | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let renewal: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  let stopped = false;
  let suspended = false;
  let ready = false;
  let baseline = false;
  let needSnapshot = false;
  let checkedHandshake = false;
  let resetting = false;
  let unavailable = false;
  const waiting = new Set<(ok: boolean) => void>();

  function resolveWaiters(ok: boolean) {
    for (const resolve of waiting) resolve(ok);
    waiting.clear();
  }

  function publish(next: WorkspaceRead, cached = false) {
    const previous = read;
    read = next;
    callbacks.update(next, previous);
    if (!cached) void cacheWorkspace(user.uid, next);
  }

  function close() {
    clearTimeout(retry);
    clearTimeout(renewal);
    attempt?.abort();
    attempt = undefined;
    const old = socket;
    socket = undefined;
    old?.close();
    ready = false;
    callbacks.activity(null);
  }

  function schedule() {
    close();
    if (stopped || suspended) return;
    if (!navigator.onLine) {
      callbacks.state('offline');
      return;
    }
    callbacks.state('reconnecting');
    const delay = Math.min(30_000, 500 * 2 ** Math.min(failures++, 6));
    retry = setTimeout(start, delay * (0.8 + Math.random() * 0.4));
  }

  async function fail(response: Response, signal: AbortSignal) {
    if (signal.aborted) return;
    if (response.status === 401 || response.status === 423) {
      const body = await response.json().catch(() => null);
      if (signal.aborted) return;
      stopped = true;
      close();
      read = null;
      resolveWaiters(false);
      void forgetWorkspace(user.uid);
      callbacks.blocked(body?.deleting);
      callbacks.state('sign-in-required');
      return;
    }
    const code = response.headers.get('X-Relay-Error');
    const issue = workspaceErrorNotice(code);
    const configuration = code && ['WORKER_URL', 'WORKER_SECRET', 'WORKSPACE_KEY', 'WORKER_AUTH',
      'WORKER_ACCESS', 'WORKER_ROUTE', 'WORKER_RESPONSE'].includes(code);
    if (configuration || (!read && failures >= 2) || (response.status < 500 && response.status !== 409)) {
      close();
      resolveWaiters(false);
      unavailable = true;
      callbacks.state('unavailable', issue);
    } else schedule();
  }

  async function sync(signal: AbortSignal, full: boolean) {
    const before = read;
    const result = await readWorkspace(full ? null : before, await user.getIdToken(), signal);
    if (signal.aborted) return false;
    if (result instanceof Response) {
      if (result.status !== 204 && result.status !== 304) {
        await fail(result, signal);
        return false;
      }
    } else if (read === before || result.version > (read?.version ?? 0)) {
      publish(result);
    }
    baseline = true;
    needSnapshot = false;
    resolveWaiters(true);
    return true;
  }

  function connected() {
    ready = true;
    failures = 0;
    checkedHandshake = false;
    resetting = false;
    baseline = true;
    callbacks.state('connected');
    resolveWaiters(true);
  }

  function reset() {
    needSnapshot = true;
    baseline = false;
    if (resetting) return schedule();
    resetting = true;
    close();
    void start();
  }

  function receive(data: string, signal: AbortSignal) {
    // During a rolling Worker upgrade, v1 can still notify a new browser.
    if (data === 'ready' || data === 'changed') {
      void sync(signal, !read?.snapshot.inviteCode).then(ok => {
        if (ok && !signal.aborted) connected();
      }).catch(() => { if (!signal.aborted) schedule(); });
      return;
    }
    const event: LiveEvent = JSON.parse(data);
    if (!read || event.type === 'reset') return reset();
    if (event.type === 'delta') {
      const { delta } = event;
      if (delta.version <= read.version) return;
      if (delta.version !== read.version + 1) return reset();
      publish({
        snapshot: applyDelta(read.snapshot, delta), version: delta.version,
        incoming: incomingMessages(delta), etag: null,
      });
      return;
    }
    if (event.type === 'ready') {
      if (event.version !== read.version) return reset();
      if (event.inviteCode && !read.snapshot.inviteCode) {
        publish({ ...read, snapshot: { ...read.snapshot, inviteCode: event.inviteCode }, incoming: [] }, true);
      }
      connected();
      // Legacy bootstrap invites live only on the Next.js server.
      if (!read.snapshot.inviteCode) void refresh();
      clearTimeout(renewal);
      renewal = setTimeout(() => {
        if (!signal.aborted) { close(); void start(); }
      }, Math.max(1000, event.expiresAt - Date.now() - 1000));
    }
    callbacks.activity(event);
  }

  async function start() {
    if (stopped || suspended || attempt) return;
    if (!navigator.onLine) return callbacks.state('offline');
    unavailable = false;
    attempt = new AbortController();
    const { signal } = attempt;
    callbacks.state(read || failures ? 'reconnecting' : 'loading');
    try {
      if (!read || needSnapshot || !live) {
        if (!await sync(signal, true) || signal.aborted) return;
      }
      if (!live) return connected();
      const token = await user.getIdToken();
      if (signal.aborted) return;
      const response = await fetch('/api/live/ticket', {
        headers: { 'x-firebase-id-token': token }, signal: workspaceRequestSignal(signal), cache: 'no-store',
      });
      if (!response.ok) return await fail(response, signal);
      const { url, protocol, ticket } = await response.json();
      if (signal.aborted) return;
      if (!read) return reset();
      const target = new URL(url);
      target.searchParams.set('v', '2');
      target.searchParams.set('since', String(read.version));
      const connection = socket = new WebSocket(target.href, [protocol, ticket]);
      connection.onmessage = ({ data }) => {
        if (signal.aborted) return;
        try { receive(data, signal); } catch { reset(); }
      };
      connection.onclose = event => {
        if (signal.aborted) return;
        if (event.code === 1008) {
          // Access changed. Discard stale data before requesting a new baseline.
          resolveWaiters(false);
          void forgetWorkspace(user.uid);
          read = null;
          callbacks.blocked();
          return reset();
        }
        if (!ready && !checkedHandshake) {
          // A failed upgrade hides the HTTP status. Check for a deletion lock once.
          checkedHandshake = true;
          needSnapshot = true;
        }
        schedule();
      };
    } catch {
      if (!signal.aborted) schedule();
    }
  }

  async function refresh() {
    const signal = attempt?.signal;
    if (!signal || !ready || signal.aborted) return;
    try { await sync(signal, !read?.snapshot.inviteCode); }
    catch { if (!signal.aborted) schedule(); }
  }

  const offline = () => { baseline = false; close(); callbacks.state('offline'); };
  const online = () => { clearTimeout(retry); void start(); };
  const hide = () => { suspended = true; baseline = false; close(); };
  const show = () => { if (suspended) { suspended = false; online(); } };
  window.addEventListener('offline', offline);
  window.addEventListener('online', online);
  window.addEventListener('pagehide', hide);
  window.addEventListener('pageshow', show);
  void cachedWorkspace(user.uid).then(cached => {
    if (stopped) return;
    if (cached && !read) publish(cached, true);
    void start();
  });

  return {
    refresh,
    initialized: (waitForOnline = false) => {
      if (stopped || unavailable || (!navigator.onLine && !waitForOnline)) return Promise.resolve(false);
      if (baseline && navigator.onLine) return Promise.resolve(true);
      return new Promise<boolean>(resolve => waiting.add(resolve));
    },
    send: (event: Activity) => {
      if (ready && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event));
    },
    dispose: () => {
      stopped = true;
      close();
      resolveWaiters(false);
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', show);
    },
  };
}
