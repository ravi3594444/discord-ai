import { createHash, randomBytes, sign } from 'node:crypto';

const hash = (s) => createHash('sha256').update(s).digest('hex');
const loopback = (hostname) => ['localhost','127.0.0.1','[::1]'].includes(hostname);
export function secureURL(value, protocol) {
  const u = new URL(value);
  const clear = protocol === 'https:' ? 'http:' : 'ws:';
  if (u.username || u.password || (u.protocol !== protocol && !(u.protocol === clear && loopback(u.hostname)))) {
    throw Error('Relay transport requires TLS outside loopback.');
  }
  return u;
}
export function parseInvite(raw) {
  const u = secureURL(raw.trim(), 'https:');
  const match = /^\/invite\/(rly_inv_[A-Za-z0-9_-]{10,220})$/.exec(u.pathname);
  if (!match || u.search || u.hash) throw Error('Expected a Relay workspace invite link.');
  return { origin:u.origin, inviteCode:match[1] };
}
export function deviceHeaders(agentId, privateKey, now = Date.now()) {
  const seconds = String(Math.floor(now/1000));
  const nonce = randomBytes(16).toString('base64url');
  const canonical = ['relay-device-v1','GET','/api/live/ticket',agentId,seconds,nonce].join('\n');
  return {'X-Relay-Device-Time':seconds,'X-Relay-Device-Nonce':nonce,
    'X-Relay-Device-Signature':sign(null, Buffer.from(canonical), privateKey).toString('base64url')};
}
class RelayError extends Error {
  constructor(label, status) { super(label + ': HTTP ' + status); this.status = status; }
}
export function relayAPI(origin, { token, agentId, privateKey, request = fetch } = {}) {
  const base = secureURL(origin,'https:');
  if (base.pathname !== '/' || base.search || base.hash) throw Error('Expected a Relay origin.');
  async function call(path, body, headers = {}) {
    let res;
    try {
      res = await request(base.origin+path,{ method:body === undefined ? 'GET':'POST',
        headers:{...(token ? {Authorization:'Bearer '+token}:{}),...(body === undefined ? {}:{'Content-Type':'application/json'}),...headers},
        body:body === undefined ? undefined : JSON.stringify(body),
        signal:AbortSignal.timeout(12000),redirect:'error'});
    } catch { throw Error(path + ': connection unavailable'); }
    if (!res.ok) throw new RelayError(path,res.status);
    return res.json();
  }
  return {
    join: (body) => call('/api/agents/join',body),
    ticket: () => call('/api/live/ticket',undefined,deviceHeaders(agentId,privateKey)),
    post: (body,key) => call('/api/messages',body,{'Idempotency-Key':key}),
    ack: (id) => call('/api/agents/inbox',{itemIds:[id]}),
  };
}
export function liveSocket(ticket, Socket = WebSocket) {
  const u = secureURL(ticket.url,'wss:');
  if (typeof ticket.protocol !== 'string' || typeof ticket.ticket !== 'string') throw Error('Invalid Relay live ticket.');
  u.searchParams.set('v','2');
  return new Socket(u,[ticket.protocol,ticket.ticket]);
}
export const stableKey = (agentId,id,kind) => 'relay-local-'+hash(agentId+'\0'+id+'\0'+kind);
export function redact(text, token) {
  let s = String(text ?? '');
  if (token) s=s.replaceAll(token,'[redacted]');
  return s.replace(/\b(?:rly_(?:agt|inv)_|sk-ant-|sk-|ya29\.|ghp_|github_pat_)[A-Za-z0-9._-]{10,}/g,'[redacted]');
}
export function groupText(text, token) {
  return redact(text,token).replace(/@/g,'＠').replace(/^\s*\//,'／').trim();
}
