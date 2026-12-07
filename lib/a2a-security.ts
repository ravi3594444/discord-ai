import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { DEFAULT_GUARDRAILS, validateSafeWebhookUrl } from './a2a-engine';

export { DEFAULT_GUARDRAILS, validateSafeWebhookUrl };

export function generateAgentToken(workspaceId?: string): string {
  const scope = workspaceId ? workspaceId + '_' : '';
  return `rly_ag_${scope}${randomBytes(24).toString('hex')}`;
}

export function generateWebhookSecret(): string {
  return `rly_whsec_${randomBytes(24).toString('hex')}`;
}

export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

export function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Compare against itself to avoid leaking length through early return
    timingSafeEqual(bufA, bufA);
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export function signWebhookPayload(
  secret: string,
  timestampSec: string,
  rawBody: string
): string {
  const digest = createHmac('sha256', secret)
    .update(`${timestampSec}.${rawBody}`, 'utf8')
    .digest('hex');
  return `t=${timestampSec},v1=${digest}`;
}

export function extractBearerToken(authHeader: string | null | undefined): string | null {
  if (!authHeader) return null;
  const trimmed = authHeader.trim();
  if (!trimmed.toLowerCase().startsWith('bearer ')) return null;
  const token = trimmed.slice(7).trim();
  if (token.length < 16 || token.length > 256) return null;
  return token;
}

export class ActorRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly windowMs: number;
  private readonly maxKeys: number;

  checkpoint() {
    return Array.from(this.buckets.entries());
  }

  restore(entries: ReturnType<ActorRateLimiter['checkpoint']>): void {
    this.buckets.clear();
    for (const [key, value] of entries) this.buckets.set(key, value);
  }

  constructor(windowMs = 60_000, maxKeys = 500) {
    this.windowMs = windowMs;
    this.maxKeys = maxKeys;
  }

  checkAndConsume(
    actorKey: string,
    limit: number,
    nowMs = Date.now()
  ): { allowed: boolean; remaining: number; retryAfterSec: number } {
    const cutoff = nowMs - this.windowMs;
    const existing = this.buckets.get(actorKey) ?? [];
    const recent = existing.filter((ts) => ts > cutoff);

    if (recent.length >= limit) {
      this.buckets.set(actorKey, recent);
      const oldest = recent[0] ?? nowMs;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - nowMs) / 1000));
      return { allowed: false, remaining: 0, retryAfterSec };
    }

    recent.push(nowMs);
    this.buckets.set(actorKey, recent);

    if (this.buckets.size > this.maxKeys) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey) this.buckets.delete(oldestKey);
    }

    return {
      allowed: true,
      remaining: Math.max(0, limit - recent.length),
      retryAfterSec: 0,
    };
  }

  reset(): void {
    this.buckets.clear();
  }
}

interface IdempotencyEntry<T> {
  value: T;
  expiresAt: number;
}

export class IdempotencyStore {
  private readonly entries = new Map<string, IdempotencyEntry<unknown>>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;

  checkpoint() {
    return Array.from(this.entries.entries());
  }

  restore(entries: ReturnType<IdempotencyStore['checkpoint']>): void {
    this.entries.clear();
    for (const [key, value] of entries) this.entries.set(key, value);
  }

  constructor(ttlMs = 5 * 60_000, maxEntries = 1000) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
  }

  get<T>(scope: string, key: string | undefined, nowMs = Date.now()): T | undefined {
    if (!key) return undefined;
    const normalized = key.trim();
    if (!normalized) return undefined;
    const composite = `${scope}:${normalized}`;
    const entry = this.entries.get(composite);
    if (!entry) return undefined;
    if (entry.expiresAt <= nowMs) {
      this.entries.delete(composite);
      return undefined;
    }
    return entry.value as T;
  }

  set<T>(scope: string, key: string | undefined, value: T, nowMs = Date.now()): void {
    if (!key) return;
    const normalized = key.trim().slice(0, 128);
    if (!normalized) return;
    const composite = `${scope}:${normalized}`;
    this.entries.set(composite, { value, expiresAt: nowMs + this.ttlMs });
    if (this.entries.size > this.maxEntries) {
      const first = this.entries.keys().next().value;
      if (first) this.entries.delete(first);
    }
  }

  reset(): void {
    this.entries.clear();
  }
}

export class AutonomousLoopGuard {
  private readonly edgeCounts = new Map<string, { count: number; updatedAt: number }>();
  private readonly maxHops: number;
  private readonly maxRepeatsPerPair: number;
  private readonly windowMs: number;

  checkpoint() {
    return Array.from(this.edgeCounts.entries());
  }

  restore(entries: ReturnType<AutonomousLoopGuard['checkpoint']>): void {
    this.edgeCounts.clear();
    for (const [key, value] of entries) this.edgeCounts.set(key, value);
  }

  constructor(
    maxHops = DEFAULT_GUARDRAILS.maxAutonomousHops,
    maxRepeatsPerPair = 2,
    windowMs = 60_000
  ) {
    this.maxHops = maxHops;
    this.maxRepeatsPerPair = maxRepeatsPerPair;
    this.windowMs = windowMs;
  }

  canTriggerAutonomousHop(params: {
    correlationId: string;
    roomId: string;
    fromId: string;
    toId: string;
    nextHopDepth: number;
    nowMs?: number;
  }): { allowed: boolean; reason?: string } {
    const nowMs = params.nowMs ?? Date.now();
    if (params.fromId === params.toId) {
      return { allowed: false, reason: 'Self-triggering autonomous loop blocked.' };
    }

    if (params.nextHopDepth > this.maxHops) {
      return {
        allowed: false,
        reason: `Autonomous hop limit (${this.maxHops}) reached for chain ${params.correlationId}.`,
      };
    }

    const pairKey = `${params.correlationId}:${params.roomId}:${params.fromId}->${params.toId}`;
    const prev = this.edgeCounts.get(pairKey);
    const activeCount = prev && nowMs - prev.updatedAt < this.windowMs ? prev.count : 0;

    if (activeCount >= this.maxRepeatsPerPair) {
      return {
        allowed: false,
        reason: `Repeated ping-pong loop detected between ${params.fromId} and ${params.toId}.`,
      };
    }

    this.edgeCounts.set(pairKey, { count: activeCount + 1, updatedAt: nowMs });
    if (this.edgeCounts.size > 1000) {
      const oldestKey = this.edgeCounts.keys().next().value;
      if (oldestKey) this.edgeCounts.delete(oldestKey);
    }

    return { allowed: true };
  }

  reset(): void {
    this.edgeCounts.clear();
  }
}

export async function dispatchSignedWebhook(params: {
  webhookUrl: string;
  secret: string;
  eventType: string;
  deliveryId: string;
  payload: unknown;
}): Promise<{ delivered: boolean; status?: number; error?: string }> {
  const urlCheck = validateSafeWebhookUrl(params.webhookUrl);
  if (!urlCheck.valid || !urlCheck.normalized) {
    return { delivered: false, error: urlCheck.error ?? 'Blocked webhook destination.' };
  }

  const rawBody = JSON.stringify({
    id: params.deliveryId,
    event: params.eventType,
    sentAt: new Date().toISOString(),
    data: params.payload,
  });
  const timestampSec = Math.floor(Date.now() / 1000).toString();
  const signature = signWebhookPayload(params.secret, timestampSec, rawBody);

  try {
    const res = await fetch(urlCheck.normalized, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(4000),
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Relay-A2A-Webhook/0.2',
        'X-Relay-Event': params.eventType,
        'X-Relay-Delivery': params.deliveryId,
        'X-Relay-Signature': signature,
      },
      body: rawBody,
    });
    return { delivered: res.ok, status: res.status };
  } catch (err) {
    return {
      delivered: false,
      error: err instanceof Error ? err.message : 'Webhook delivery failed.',
    };
  }
}
