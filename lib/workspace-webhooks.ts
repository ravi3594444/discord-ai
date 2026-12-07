import { Client, Receiver } from '@upstash/qstash';

function workerURL(): string | undefined {
  const base = process.env.RELAY_PUBLIC_URL;
  if (!base) return undefined;
  const url = new URL('/api/internal/webhook', base);
  return url.protocol === 'https:' ? url.href : undefined;
}

export function webhookQueueConfigured(): boolean {
  return Boolean(
    workerURL() && process.env.QSTASH_TOKEN &&
    process.env.QSTASH_CURRENT_SIGNING_KEY && process.env.QSTASH_NEXT_SIGNING_KEY
  );
}

export async function enqueueWebhookJob(workspaceId: string, deliveryId: string): Promise<void> {
  const url = workerURL();
  if (!url || !webhookQueueConfigured()) return;
  const queue = new Client({ token: process.env.QSTASH_TOKEN! });
  await queue.publishJSON({
    url,
    body: { workspaceId, deliveryId },
    deduplicationId: workspaceId + '-' + deliveryId,
    retries: 3,
  });
}

export async function verifyWebhookJob(request: Request, body: string): Promise<boolean> {
  const url = workerURL();
  const signature = request.headers.get('upstash-signature');
  if (!url || !signature || !webhookQueueConfigured()) return false;
  const receiver = new Receiver({
    currentSigningKey: process.env.QSTASH_CURRENT_SIGNING_KEY!,
    nextSigningKey: process.env.QSTASH_NEXT_SIGNING_KEY!,
  });
  return receiver.verify({ body, signature, url }).catch(() => false);
}
