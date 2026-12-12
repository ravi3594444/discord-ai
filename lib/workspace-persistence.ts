import { LEGACY_WORKSPACE } from './workspace-identity';
import { cloudflareWorkspaceRequest, usesCloudflareWorkspace } from './workspace-cloudflare';

export function usesDurableWorkspace(): boolean {
  return usesCloudflareWorkspace() || process.env.VERCEL === '1' || Boolean(
    process.env.UPSTASH_REDIS_REST_URL || process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.KV_REST_API_URL || process.env.KV_REST_API_TOKEN
  );
}

export class WorkspaceConflict extends Error {}

const commitScript = `
local version = redis.call('HGET', KEYS[1], 'version') or '0'
if version ~= ARGV[1] then return 0 end
for i = 2, #ARGV, 2 do redis.call('HSET', KEYS[1], ARGV[i], ARGV[i + 1]) end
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

export async function loadWorkspace(workspaceId: string): Promise<Record<string, string>> {
  if (usesCloudflareWorkspace()) {
    const response = await cloudflareWorkspaceRequest(workspaceId, 'state');
    if (!response.ok) throw new Error('Cloudflare workspace read failed.');
    return response.json();
  }
  const fields = await command<string[]>(['HGETALL', workspaceKey(workspaceId)]);
  const state: Record<string, string> = Object.create(null);
  for (let i = 0; i < fields.length; i += 2) state[fields[i]] = fields[i + 1];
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
    if (!response.ok) throw new Error('Cloudflare workspace write failed.');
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
    if (!response.ok) throw new Error('Cloudflare webhook claim failed.');
    return (await response.json() as { claimed: boolean }).claimed;
  }
  return await command<'OK' | null>([
    'SET', workspaceKey(workspaceId) + ':webhook:' + deliveryId, '1', 'NX', 'EX', '60',
  ]) === 'OK';
}
