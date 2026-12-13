import { changeKey, CHANGE_WINDOW, readDeltas } from '../lib/workspace-sync';
import { DurableObject } from 'cloudflare:workers';
import { LIVE_PROTOCOL, validLiveWorkspace, verifyLiveTicket, type LivePrincipal, type Peer, type Activity } from '../lib/relay-live-protocol';

interface Env {
  RELAY_WORKSPACES: DurableObjectNamespace<RelayWorkspace>;
  RELAY_CLOUDFLARE_SECRET: string;
}

type Field = { key: string; value: string };
type LiveSession = LivePrincipal & Peer & { expiresAt: number; v2: boolean };
type LiveRoom = { id: string; participantIds: string[] };
type InboxEntry = {
  id: string;
  agentId: string;
  ackedAt?: string;
  kind?: string;
  fromId?: string;
  roomId?: string;
  payload?: { message?: { id?: string } };
};

const visibleFields = new Set(['inviteCode', 'participants', 'rooms', 'messages', 'tasks', 'meetings', 'triggers']);
const socketLifetimeMs = 60 * 60_000;

async function authorized(request: Request, secret: string): Promise<boolean> {
  const supplied = request.headers.get('Authorization');
  if (!supplied || supplied.length !== secret.length + 7) return false;
  const encoder = new TextEncoder();
  const hashes = await Promise.all([supplied, 'Bearer ' + secret].map((value) =>
    crypto.subtle.digest('SHA-256', encoder.encode(value))));
  return crypto.subtle.timingSafeEqual(hashes[0], hashes[1]);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!env.RELAY_CLOUDFLARE_SECRET || env.RELAY_CLOUDFLARE_SECRET.length < 32) {
      return new Response('Workspace backend unavailable.', { status: 503 });
    }
    const [, route, workspace, resource, ...rest] = new URL(request.url).pathname.split('/');
    if (!validLiveWorkspace(workspace ?? '') || rest.length > 0) return new Response(null, { status: 404 });
    if (route === 'internal' && ['state', 'webhook-claim', 'changes', 'replace', 'invite'].includes(resource)) {
      if (!await authorized(request, env.RELAY_CLOUDFLARE_SECRET)) return new Response(null, { status: 401 });
    } else if (route !== 'live' || resource !== undefined) {
      return new Response(null, { status: 404 });
    }
    return env.RELAY_WORKSPACES.getByName(workspace).fetch(request);
  },
} satisfies ExportedHandler<Env>;

export class RelayWorkspace extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS fields (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS messages (id TEXT NOT NULL UNIQUE, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS agent_last_seen (actor_id TEXT PRIMARY KEY, seen_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS webhook_claims (id TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
    `);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request: Request): Promise<Response> {
    const [, route, workspace, resource] = new URL(request.url).pathname.split('/');
    if (route === 'live') return this.openSocket(request, workspace);
    if (resource === 'invite' && request.method === 'GET') {
      return Response.json([this.readField('inviteCode'), this.readField('deleting')], {
        headers: { 'Cache-Control': 'no-store' },
      });
    }
    if (resource === 'changes' && request.method === 'POST') return this.changes(request);
    if (resource === 'replace' && request.method === 'POST') return this.commit(request, true);
    if (resource === 'state' && request.method === 'GET') return this.readState();
    if (resource === 'state' && request.method === 'POST') return this.commit(request);
    if (resource === 'webhook-claim' && request.method === 'POST') return this.claimWebhook(request);
    return new Response(null, { status: 405 });
  }

  private readField(key: string): string | undefined {
    return this.ctx.storage.sql.exec<Field>('SELECT value FROM fields WHERE key = ?', key).toArray()[0]?.value;
  }

  private readState(): Response {
    const sql = this.ctx.storage.sql;
    const state = Object.fromEntries(sql.exec<Field>("SELECT key, value FROM fields WHERE key NOT GLOB 'delta[0-9]*'").toArray().map(({ key, value }) => [key, value]));
    if (state.version) {
      const messages = sql.exec<{ value: string }>('SELECT value FROM messages ORDER BY rowid').toArray();
      state.messages = '[' + messages.map(({ value }) => value).join(',') + ']';
    }
    return Response.json(state, { headers: { 'Cache-Control': 'no-store' } });
  }

  private async changes(request: Request): Promise<Response> {
    const input = await request.json<{ since: number }>().catch(() => null);
    if (!input || !Number.isSafeInteger(input.since) || input.since < 1) return new Response(null, { status: 400 });
    return Response.json(this.history(input.since), { headers: { 'Cache-Control': 'no-store' } });
  }

  private history(since: number) {
    const version = this.readField('version');
    const deleting = this.readField('deleting');
    const entries = [version, deleting];
    const count = Number(version) - since;
    if (!deleting && count > 0 && count <= CHANGE_WINDOW) {
      const keys = Array.from({ length: count }, (_, i) => changeKey(since + i + 1));
      const rows = this.ctx.storage.sql.exec<Field>(
        'SELECT key, value FROM fields WHERE key IN (' + keys.map(() => '?').join(',') + ')', ...keys
      ).toArray();
      const values = new Map(rows.map(row => [row.key, row.value]));
      entries.push(...keys.map(key => values.get(key)));
    }
    return entries;
  }

  private async commit(request: Request, replace = false): Promise<Response> {
    const input = await request.json<{ version: string; changes: [string, string][] }>().catch(() => null);
    if (!input || typeof input.version !== 'string' || !Array.isArray(input.changes) || input.changes.length > 40 ||
      !input.changes.every((pair) => Array.isArray(pair) && pair.length === 2 &&
        typeof pair[0] === 'string' && /^[a-zA-Z][a-zA-Z0-9]{0,60}$/.test(pair[0]) && pair[0] !== 'version' &&
        typeof pair[1] === 'string')) {
      return new Response(null, { status: 400 });
    }
    const changes = new Map(input.changes);
    const inboxChange = changes.get('agentInboxes');
    const tokensChange = changes.get('agentTokenHashes');
    const newInboxes = inboxChange ? new Map<string, InboxEntry[]>(JSON.parse(inboxChange)) : undefined;
    const newTokens = tokensChange ? new Map<string, string>(JSON.parse(tokensChange)) : undefined;
    const sql = this.ctx.storage.sql;
    let previousInboxes: Map<string, InboxEntry[]> | undefined;
    const committed = this.ctx.storage.transactionSync(() => {
      const currentVersion = this.readField('version') ?? '0';
      if (currentVersion !== input.version || (!replace && this.readField('deleting'))) return false;
      if (replace) {
        sql.exec('DELETE FROM fields');
        sql.exec('DELETE FROM messages');
        sql.exec('DELETE FROM webhook_claims');
        sql.exec('DELETE FROM agent_last_seen');
        if (!changes.size) return true;
      }
      if (newInboxes) previousInboxes = new Map(JSON.parse(this.readField('agentInboxes') ?? '[]'));
      for (const [key, value] of changes) {
        if (key === 'messages') {
          sql.exec(`INSERT INTO messages (id, value)
            SELECT json_extract(value, '$.id'), value FROM json_each(?) WHERE true
            ON CONFLICT(id) DO UPDATE SET value = excluded.value WHERE messages.value <> excluded.value`, value);
          sql.exec("DELETE FROM messages WHERE id NOT IN (SELECT json_extract(value, '$.id') FROM json_each(?))", value);
        } else {
          sql.exec('INSERT OR REPLACE INTO fields (key, value) VALUES (?, ?)', key, value);
        }
      }
      if (newTokens) {
        sql.exec('DELETE FROM agent_last_seen WHERE actor_id NOT IN (SELECT value FROM json_each(?))',
          JSON.stringify([...newTokens.keys()]));
      }
      sql.exec("INSERT OR REPLACE INTO fields (key, value) VALUES ('version', ?)", String(Number(currentVersion) + 1));
      return true;
    });
    if (!committed) return new Response(null, { status: 409 });
    await this.ctx.storage.sync();
    const affectedAgents = new Map<string, InboxEntry[]>();
    for (const [agentId, entries] of newInboxes ?? []) {
      const previousIds = new Set(previousInboxes?.get(agentId)?.map(({ id }) => id));
      const fresh = entries.filter(entry => entry.agentId === agentId && !entry.ackedAt && !previousIds.has(entry.id));
      if (fresh.length) affectedAgents.set(agentId, fresh.reverse());
    }
    if (replace) {
      for (const socket of this.ctx.getWebSockets()) {
        try { socket.close(1008, 'Workspace access ended.'); } catch { /* already closed */ }
      }
    } else {
      this.notify(changes, Number(input.version) + 1, affectedAgents, newTokens);
    }
    return new Response(null, { status: 204 });
  }

  private async claimWebhook(request: Request): Promise<Response> {
    const data = await request.json<{ deliveryId: string }>().catch(() => null);
    if (!data || typeof data.deliveryId !== 'string' || data.deliveryId.length > 256) return new Response(null, { status: 400 });
    const sql = this.ctx.storage.sql;
    if (!this.readField('version') || this.readField('deleting')) return Response.json({ claimed: false });
    const now = Date.now();
    const claimed = this.ctx.storage.transactionSync(() => {
      sql.exec('DELETE FROM webhook_claims WHERE expires_at <= ?', now);
      return sql.exec('INSERT OR IGNORE INTO webhook_claims (id, expires_at) VALUES (?, ?) RETURNING id',
        data.deliveryId, now + 60_000).toArray().length > 0;
    });
    return Response.json({ claimed });
  }

  private async openSocket(request: Request, workspace: string): Promise<Response> {
    if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response(null, { status: 426 });
    }
    const protocols = request.headers.get('Sec-WebSocket-Protocol')?.split(',').map((part) => part.trim());
    if (protocols?.length !== 2 || protocols[0] !== LIVE_PROTOCOL) return new Response(null, { status: 401 });
    const ticket = await verifyLiveTicket(protocols[1], workspace, this.env.RELAY_CLOUDFLARE_SECRET);
    if (!ticket || !this.readField('version') || this.readField('deleting')) return new Response(null, { status: 401 });
    if ('origin' in ticket) {
      if (ticket.origin !== request.headers.get('Origin')) return new Response(null, { status: 403 });
    } else {
      const tokens = new Map<string, string>(JSON.parse(this.readField('agentTokenHashes') ?? '[]'));
      if (tokens.get(ticket.agentId) !== ticket.tokenHash) return new Response(null, { status: 401 });
    }
    const query = new URL(request.url).searchParams;
    const v2 = query.get('v') === '2';
    const since = Number(query.get('since'));
    const expiresAt = Math.min(Date.now() + socketLifetimeMs,
      'origin' in ticket ? ticket.authExpiresAt ?? Infinity : Infinity);
    if (expiresAt <= Date.now()) return new Response(null, { status: 401 });
    const session: LiveSession = {
      ...ticket, id: crypto.randomUUID(), actorId: 'origin' in ticket ? 'human-you' : ticket.agentId,
      expiresAt, v2,
    };
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(session);

    // From the cursor read through ready there is no await. Subsequent commits
    // are delivered after replay, even when a write races the upgrade.
    if (v2) {
      const version = Number(this.readField('version'));
      if ('origin' in ticket) {
        const entries = this.history(since).slice(2).map(value => value ?? null);
        const deltas = Number.isSafeInteger(since) && since >= 1 ? readDeltas(since, version, entries) : null;
        if (!deltas) {
          server.send('{"type":"reset"}');
        } else {
          for (const delta of deltas) server.send(JSON.stringify({ type: 'delta', delta }));
        }
      }
      const online: Peer[] = [];
      this.eachPeer(server, (_, peer) => {
        if (this.shareRoom(session, peer)) online.push({ id: peer.id, actorId: peer.actorId });
      });
      const invite = 'origin' in ticket ? this.readField('inviteCode') : undefined;
      const visibleActors = 'origin' in ticket ? new Set(this.rooms()
        .filter(room => room.participantIds.includes(session.actorId)).flatMap(room => room.participantIds)) : null;
      const lastSeen = visibleActors ? this.ctx.storage.sql
        .exec<{ actorId: string; seenAt: number }>('SELECT actor_id AS actorId, seen_at AS seenAt FROM agent_last_seen')
        .toArray().filter(row => visibleActors.has(row.actorId)) : undefined;
      server.send(JSON.stringify({ type: 'ready', id: session.id, online, expiresAt,
        ...('origin' in ticket && { version, inviteCode: invite && JSON.parse(invite), lastSeen }) }));
      if ('agentId' in ticket) {
        const inboxes = new Map<string, InboxEntry[]>(JSON.parse(this.readField('agentInboxes') ?? '[]'));
        for (const item of (inboxes.get(ticket.agentId) ?? []).reverse()) {
          if (!item.ackedAt && item.agentId === ticket.agentId) server.send(JSON.stringify({ type: 'inbox', item }));
        }
      }
    } else {
      server.send('ready');
    }
    this.presence(server, session, true);
    return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': LIVE_PROTOCOL } });
  }

  private notify(
    changes: Map<string, string>, version: number, affectedAgents: Map<string, InboxEntry[]>, newTokens?: Map<string, string>,
  ) {
    const visible = Array.from(changes.keys()).some(key => visibleFields.has(key));
    const delta = changes.get(changeKey(version));
    const frame = delta ? '{"type":"delta","delta":' + delta + '}' : '{"type":"reset"}';
    this.eachPeer(null, (socket, session) => {
      if ('agentId' in session) {
        // An agent only learns about its own routed inbox. Never disclose
        // owner deltas, invite links or messages in other conversations.
        if (newTokens && newTokens.get(session.agentId) !== session.tokenHash) {
          socket.close(1008, 'Access revoked.');
        } else if (affectedAgents.has(session.agentId)) {
          if (!session.v2) socket.send('changed');
          else for (const item of affectedAgents.get(session.agentId)!) socket.send(JSON.stringify({ type: 'inbox', item }));
        }
      } else if (session.v2) {
        socket.send(frame);
      } else if (visible) {
        socket.send('changed');
      }
    });
  }

  private eachPeer(exclude: WebSocket | null, visit: (socket: WebSocket, peer: LiveSession) => void) {
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === exclude || socket.readyState !== WebSocket.OPEN) continue;
      try {
        const peer = socket.deserializeAttachment() as LiveSession;
        if (peer.expiresAt <= Date.now()) socket.close(4001, 'Renew session.');
        else visit(socket, peer);
      } catch {
        try { socket.close(1011, 'Reconnect to resume.'); } catch { /* already closed */ }
      }
    }
  }

  private rooms(): LiveRoom[] {
    return JSON.parse(this.readField('rooms') ?? '[]');
  }

  private shareRoom(a: LiveSession, b: LiveSession) {
    return a.actorId === b.actorId || this.rooms().some(room =>
      room.participantIds.includes(a.actorId) && room.participantIds.includes(b.actorId));
  }

  private presence(socket: WebSocket, session: LiveSession, online: boolean) {
    if (!session?.id) return;
    const seenAt = 'agentId' in session ? Date.now() : undefined;
    // Last seen is a server-observed socket connect/disconnect, not a heartbeat.
    // Keep it out of the owner message/snapshot change log.
    if ('agentId' in session && seenAt !== undefined && this.readField('version') && !this.readField('deleting')) {
      const tokens = new Map<string, string>(JSON.parse(this.readField('agentTokenHashes') ?? '[]'));
      if (tokens.get(session.agentId) === session.tokenHash) {
        this.ctx.storage.sql.exec('INSERT OR REPLACE INTO agent_last_seen (actor_id, seen_at) VALUES (?, ?)',
          session.actorId, seenAt);
      }
    }
    const frame = JSON.stringify({ type: 'presence', online, id: session.id, actorId: session.actorId, seenAt });
    this.eachPeer(socket, (other, peer) => {
      if (peer.v2 && this.shareRoom(session, peer)) other.send(frame);
    });
  }

  // Activity never touches the change log, message table or socket attachments.
  private readonly bursts = new WeakMap<WebSocket, { start: number; count: number }>();

  webSocketMessage(socket: WebSocket, data: string | ArrayBuffer) {
    const session = socket.deserializeAttachment() as LiveSession;
    if (!session?.v2 || typeof data !== 'string' || data.length > 1024) {
      return socket.close(1008, 'Unsupported activity.');
    }
    const now = Date.now();
    if (session.expiresAt <= now) return socket.close(4001, 'Renew session.');
    let burst = this.bursts.get(socket);
    if (!burst || now - burst.start >= 1000) {
      burst = { start: now, count: 0 };
      this.bursts.set(socket, burst);
    }
    if (++burst.count > 20) return;
    if (this.readField('deleting')) return socket.close(1008, 'Access ended.');
    if ('agentId' in session) {
      const tokens = new Map<string, string>(JSON.parse(this.readField('agentTokenHashes') ?? '[]'));
      if (tokens.get(session.agentId) !== session.tokenHash) return socket.close(1008, 'Access revoked.');
    }
    let event: Activity;
    try { event = JSON.parse(data); } catch { return; }
    if (!event || typeof event.roomId !== 'string') return;
    const room = this.rooms().find(item => item.id === event.roomId);
    if (!room?.participantIds.includes(session.actorId)) return;
    const base = { id: session.id, actorId: session.actorId, roomId: room.id };
    let frame: string;
    if (event.type === 'typing' && (event.state === 'composing' || event.state === 'paused')) {
      frame = JSON.stringify({ ...base, type: 'typing', state: event.state });
    } else if (event.type === 'read' && typeof event.messageId === 'string') {
      const found = this.ctx.storage.sql.exec(
        "SELECT 1 FROM messages WHERE id = ? AND json_extract(value, '$.roomId') = ?", event.messageId, room.id
      ).toArray();
      if (!found.length) return;
      frame = JSON.stringify({ ...base, type: 'read', messageId: event.messageId });
    } else if (event.type === 'connector_stream') {
      if (!('agentId' in session) || room.participantIds.length < 2 ||
          typeof event.turnId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(event.turnId) ||
          typeof event.replyToMessageId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(event.replyToMessageId) ||
          !['delta', 'done', 'error'].includes(event.phase) ||
          typeof event.text !== 'string' || event.text.length > 640 ||
          (event.phase === 'delta' ? event.text.length === 0 : event.text.length !== 0)) return;
      // Permit previews only for owner messages routed to this exact agent and
      // room. The incoming frame never controls a sender ID.
      const inboxes = new Map<string, InboxEntry[]>(JSON.parse(this.readField('agentInboxes') ?? '[]'));
      const routed = inboxes.get(session.agentId)?.some(item => !item.ackedAt &&
        item.agentId === session.agentId && item.roomId === room.id && item.fromId === 'human-you' &&
        (item.kind === 'mention' || item.kind === 'direct_message') &&
        item.payload?.message?.id === event.replyToMessageId);
      if (!routed) return;
      frame = JSON.stringify({ ...base, type: 'connector_stream', turnId: event.turnId,
        replyToMessageId: event.replyToMessageId, text: event.text, phase: event.phase });
    } else return;
    this.eachPeer(socket, (other, peer) => {
      if (peer.v2 && room.participantIds.includes(peer.actorId) &&
          (event.type !== 'connector_stream' || 'origin' in peer)) other.send(frame);
    });
  }

  webSocketClose(socket: WebSocket) {
    // Complete the close handshake on runtimes without automatic close replies.
    if (socket.readyState !== WebSocket.CLOSED) socket.close(1000, 'Disconnected.');
    this.presence(socket, socket.deserializeAttachment(), false);
  }

  webSocketError(socket: WebSocket) {
    socket.close(1011, 'Reconnect to resume.');
  }
}
