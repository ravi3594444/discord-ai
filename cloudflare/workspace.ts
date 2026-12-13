import { changeKey, CHANGE_WINDOW } from '../lib/workspace-sync';
import { DurableObject } from 'cloudflare:workers';
import { LIVE_PROTOCOL, validLiveWorkspace, verifyLiveTicket, type LivePrincipal } from '../lib/relay-live-protocol';

interface Env {
  RELAY_WORKSPACES: DurableObjectNamespace<RelayWorkspace>;
  RELAY_CLOUDFLARE_SECRET: string;
}

type Field = { key: string; value: string };
type LiveSession = LivePrincipal & { expiresAt: number };
type InboxEntry = { id: string; ackedAt?: string };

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
    const version = this.readField('version');
    const deleting = this.readField('deleting');
    const entries = [version, deleting];
    const count = Number(version) - input.since;
    if (!deleting && count > 0 && count <= CHANGE_WINDOW) {
      const keys = Array.from({ length: count }, (_, i) => changeKey(input.since + i + 1));
      const rows = this.ctx.storage.sql.exec<Field>(
        'SELECT key, value FROM fields WHERE key IN (' + keys.map(() => '?').join(',') + ')', ...keys
      ).toArray();
      const values = new Map(rows.map(row => [row.key, row.value]));
      entries.push(...keys.map(key => values.get(key)));
    }
    return Response.json(entries, { headers: { 'Cache-Control': 'no-store' } });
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
      sql.exec("INSERT OR REPLACE INTO fields (key, value) VALUES ('version', ?)", String(Number(currentVersion) + 1));
      return true;
    });
    if (!committed) return new Response(null, { status: 409 });
    await this.ctx.storage.sync();
    const affectedAgents = new Set<string>();
    for (const [agentId, entries] of newInboxes ?? []) {
      const previousIds = new Set(previousInboxes?.get(agentId)?.map(({ id }) => id));
      if (entries.some((entry) => !entry.ackedAt && !previousIds.has(entry.id))) affectedAgents.add(agentId);
    }
    if (replace) {
      for (const socket of this.ctx.getWebSockets()) {
        try { socket.close(1008, 'Workspace access ended.'); } catch { /* already closed */ }
      }
    } else {
      this.notify(Array.from(changes.keys()).some((key) => visibleFields.has(key)), affectedAgents, newTokens);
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
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ ...ticket, expiresAt: Date.now() + socketLifetimeMs } satisfies LiveSession);
    server.send('ready');
    return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': LIVE_PROTOCOL } });
  }

  private notify(
    visibleChange: boolean, affectedAgents: Set<string>, newTokens?: Map<string, string>,
  ) {
    for (const socket of this.ctx.getWebSockets()) {
      const session = socket.deserializeAttachment() as LiveSession | null;
      if (!session || socket.readyState !== WebSocket.OPEN) continue;
      try {
        if (session.expiresAt <= Date.now() ||
            ('agentId' in session && newTokens && newTokens.get(session.agentId) !== session.tokenHash)) {
          socket.close(1008, 'Session ended. Reconnect to Relay.');
        } else if ('origin' in session ? visibleChange : affectedAgents.has(session.agentId)) {
          socket.send('changed');
        }
      } catch {
        // The workspace commit is already durable. The next connection reads current state.
      }
    }
  }

  webSocketMessage(socket: WebSocket) {
    socket.close(1008, 'Use the Relay API to send messages.');
  }
}
