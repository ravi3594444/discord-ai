export const LIVE_PROTOCOL = 'relay.v1';
const TICKET_TTL_MS = 60_000;
const encoder = new TextEncoder();

export type LivePrincipal = { origin: string; authExpiresAt?: number } | { agentId: string; tokenHash: string };
type Ticket = LivePrincipal & { workspace: string; expiresAt: number };

export function validLiveWorkspace(key: string): boolean {
  return /^[a-zA-Z0-9_-]{1,80}:(?:[a-f0-9]{32}|legacy)$/.test(key);
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function decode(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));
}

async function signingKey(secret: string) {
  return crypto.subtle.importKey(
    'raw', encoder.encode(LIVE_PROTOCOL + ':' + secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']
  );
}

export async function createLiveTicket(workspace: string, principal: LivePrincipal, secret: string): Promise<string> {
  const payload = base64url(encoder.encode(JSON.stringify({ ...principal, workspace, expiresAt: Date.now() + TICKET_TTL_MS })));
  const signature = await crypto.subtle.sign('HMAC', await signingKey(secret), encoder.encode(payload));
  return payload + '.' + base64url(new Uint8Array(signature));
}

export async function verifyLiveTicket(value: string, workspace: string, secret: string): Promise<Ticket | null> {
  if (!/^[\w-]{1,1024}\.[\w-]{43}$/.test(value)) return null;
  const [payload, signature] = value.split('.');
  try {
    const verified = await crypto.subtle.verify('HMAC', await signingKey(secret), decode(signature), encoder.encode(payload));
    if (!verified) return null;
    const ticket = JSON.parse(new TextDecoder().decode(decode(payload))) as Ticket;
    if (ticket.workspace !== workspace || !Number.isSafeInteger(ticket.expiresAt) || ticket.expiresAt <= Date.now()) return null;
    if ('origin' in ticket && typeof ticket.origin === 'string') return ticket;
    if ('agentId' in ticket && typeof ticket.agentId === 'string' && /^[a-f0-9]{64}$/.test(ticket.tokenHash)) return ticket;
    return null;
  } catch {
    return null;
  }
}

// A connection ID identifies a single tab/device, independent of its actor.
export type Peer = { id: string; actorId: string };
export type AgentLastSeen = { actorId: string; seenAt: number };
export type ConnectorStream = {
  type: 'connector_stream';
  roomId: string;
  turnId: string;
  replyToMessageId: string;
  text: string;
  phase: 'delta' | 'done' | 'error';
};

export type Activity =
  | ConnectorStream
  | { type: 'typing'; roomId: string; state: 'composing' | 'paused' }
  | { type: 'read'; roomId: string; messageId: string };
export type LiveEvent =
  | { type: 'ready'; version: number; id: string; online: Peer[]; expiresAt: number; inviteCode?: string; lastSeen?: AgentLastSeen[] }
  | { type: 'delta'; delta: import('./workspace-sync').WorkspaceDelta }
  | { type: 'reset' }
  | ({ type: 'presence'; online: boolean; seenAt?: number } & Peer)
  | (Activity & Peer);
