import { CHANGE_WINDOW, readDeltas } from './workspace-sync';
import { LEGACY_WORKSPACE } from './workspace-identity';
import { cloudflareWorkspaceRequest, usesCloudflareWorkspace } from './workspace-cloudflare';
import { WorkspaceServiceError } from './workspace-errors';

export function usesDurableWorkspace(): boolean {
  return usesCloudflareWorkspace() || process.env.VERCEL === '1' || Boolean(
    process.env.UPSTASH_REDIS_REST_URL || process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.KV_REST_API_URL || process.env.KV_REST_API_TOKEN
  );
}

export class WorkspaceConflict extends Error {}
export type DeletionScope = 'workspace' | 'account';
export class WorkspaceDeleting extends Error {
  constructor(readonly scope: DeletionScope) { super('Deletion in progress.'); }
}

const workspaceFields = [
  'version', 'deleting', 'deletingBucket', 'inviteCode', 'participants', 'rooms', 'messages',
  'tasks', 'meetings', 'triggers', 'agentTokenHashes', 'agentWebhookSecrets', 'agentInboxes',
  'webhookOutbox', 'rateLimiter', 'loopGuard', 'idempotency', 'autoReplyCooldownByRoom', 'seq',
  'attachmentBucket',
];

const commitScript = `
local head = redis.call('HMGET', KEYS[1], 'version', 'deleting')
if (head[1] or '0') ~= ARGV[1] or head[2] then return 0 end
if #ARGV > 1 then redis.call('HSET', KEYS[1], unpack(ARGV, 2)) end
redis.call('HINCRBY', KEYS[1], 'version', 1)
return 1
`;

async function command<T>(parts: string[]): Promise<T> {
  const explicit = process.env.UPSTASH_REDIS_REST_URL || process.env.UPSTASH_REDIS_REST_TOKEN;
  const url = explicit ? process.env.UPSTASH_REDIS_REST_URL : process.env.KV_REST_API_URL;
  const token = explicit ? process.env.UPSTASH_REDIS_REST_TOKEN : process.env.KV_REST_API_TOKEN;
  if (!url || !token) throw new Error('Workspace storage is not configured.');
  const endpoint = new URL(url);
  if (endpoint.protocol !== 'https:') throw new Error('Workspace storage requires HTTPS.');
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(parts),
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
  const payload = await response.json() as { result?: T; error?: string };
  if (!response.ok || payload.error || payload.result === undefined) {
    throw new Error('Workspace storage request failed.');
  }
  return payload.result;
}

function workspaceKey(workspaceId: string): string {
  const namespace = process.env.RELAY_WORKSPACE_KEY || 'default';
  return workspaceId === LEGACY_WORKSPACE
    ? 'relay:workspace:v1:' + namespace
    : 'relay:workspace:v2:' + namespace + ':' + workspaceId;
}

// Invite previews must not hydrate message history or dispatch queued work.
export async function loadInvite(workspaceId: string): Promise<string | null> {
  let invite: string | null;
  let deleting: string | null;
  if (usesCloudflareWorkspace()) {
    const response = await cloudflareWorkspaceRequest(workspaceId, 'invite');
    [invite, deleting] = await response.json();
  } else {
    [invite, deleting] = await command<[string | null, string | null]>([
      'HMGET', workspaceKey(workspaceId), 'inviteCode', 'deleting',
    ]);
  }
  if (deleting) return null;
  if (invite) return JSON.parse(invite);
  return workspaceId === LEGACY_WORKSPACE ? process.env.RELAY_INVITE_CODE?.trim() ?? null : null;
}

export async function loadWorkspace(workspaceId: string): Promise<Record<string, string>> {
  if (usesCloudflareWorkspace()) {
    const response = await cloudflareWorkspaceRequest(workspaceId, 'state');
    const state = await response.json().catch(() => null);
    // Only an empty object represents an uninitialized Worker workspace. Do
    // not try to create one on a login page or an unrelated JSON response.
    if (!state || typeof state !== 'object' || Array.isArray(state) ||
        (Object.keys(state).length && (!/^[1-9]\d*$/.test(state.version) ||
          !Object.values(state).every(value => typeof value === 'string')))) {
      throw new WorkspaceServiceError('WORKER_RESPONSE', response.status);
    }
    return state;
  }
  // Keep the rolling change log out of full reads and mutations.
  const fields = await command<(string | null)[]>(['HMGET', workspaceKey(workspaceId), ...workspaceFields]);
  const state: Record<string, string> = Object.create(null);
  fields.forEach((value, index) => {
    if (value !== null) state[workspaceFields[index]] = value;
  });
  return state;
}

export async function commitWorkspace(
  workspaceId: string,
  version: string,
  changes: Array<[string, string]>
): Promise<void> {
  if (usesCloudflareWorkspace()) {
    const response = await cloudflareWorkspaceRequest(workspaceId, 'state', { version, changes });
    if (response.status === 409) throw new WorkspaceConflict('Workspace changed during this request.');
    return;
  }
  const committed = await command<number>([
    'EVAL', commitScript, '1', workspaceKey(workspaceId), version, ...changes.flat(),
  ]);
  if (committed !== 1) throw new WorkspaceConflict('Workspace changed during this request.');
}

export async function claimWebhookPublish(workspaceId: string, deliveryId: string): Promise<boolean> {
  if (usesCloudflareWorkspace()) {
    const response = await cloudflareWorkspaceRequest(workspaceId, 'webhook-claim', { deliveryId });
    return (await response.json() as { claimed: boolean }).claimed;
  }
  return await command<'OK' | null>([
    'SET', workspaceKey(workspaceId) + ':webhook:' + deliveryId, '1', 'NX', 'EX', '60',
  ]) === 'OK';
}

// Read only the requested commits in one round trip. Never load a hub, claim
// webhook jobs or fetch the retained message history for a live notification.
const changesScript = `
local head = redis.call('HMGET', KEYS[1], 'version', 'deleting')
local cursor = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local version = tonumber(head[1] or '0')
if head[2] or version <= cursor or version - cursor > window then return head end
local keys = {}
for i = cursor + 1, version do keys[#keys + 1] = 'delta' .. (i % window) end
local values = redis.call('HMGET', KEYS[1], unpack(keys))
for _, value in ipairs(values) do head[#head + 1] = value end
return head
`;

export async function loadWorkspaceChanges(workspaceId: string, since: number) {
  let fields: (string | null)[];
  if (usesCloudflareWorkspace()) {
    const response = await cloudflareWorkspaceRequest(workspaceId, 'changes', { since });
    if (response.status === 404) return null; // Worker rollout in progress
    fields = await response.json();
  } else {
    fields = await command(['EVAL', changesScript, '1', workspaceKey(workspaceId), String(since), String(CHANGE_WINDOW)]);
  }
  const [version, deleting, ...entries] = fields;
  if (deleting === 'removed') return null;
  if (deleting) throw new WorkspaceDeleting(deleting as DeletionScope);
  return version ? readDeltas(since, Number(version), entries) : null;
}

// Replacing a workspace atomically removes private maps, cached responses and
// change history. Advancing the version invalidates every in-flight writer.
const replaceScript = `
local version = redis.call('HGET', KEYS[1], 'version') or '0'
if version ~= ARGV[1] then return 0 end
redis.call('DEL', KEYS[1])
if #ARGV > 1 then
  redis.call('HSET', KEYS[1], 'version', tostring(tonumber(version) + 1), unpack(ARGV, 2))
end
return 1
`;

export async function replaceWorkspace(id: string, version: string, fields: Record<string, string>) {
  const changes = Object.entries(fields);
  if (usesCloudflareWorkspace()) {
    const response = await cloudflareWorkspaceRequest(id, 'replace', { version, changes });
    if (response.status === 409) throw new WorkspaceConflict();
    return;
  }
  const committed = await command<number>([
    'EVAL', replaceScript, '1', workspaceKey(id), version, ...changes.flat(),
  ]);
  if (committed !== 1) throw new WorkspaceConflict();
}
