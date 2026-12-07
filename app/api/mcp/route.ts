import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import { GET as readInbox, POST as acknowledgeInbox } from '@/app/api/agents/inbox/route';
import { POST as sendAttachment } from '@/app/api/attachments/route';
import { POST as sendMessage } from '@/app/api/messages/route';
import { extractBearerToken } from '@/lib/a2a-security';
import { ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES } from '@/lib/attachment-policy';

export const runtime = 'nodejs';

const maxEncodedBytes = 4 * Math.ceil(MAX_ATTACHMENT_BYTES / 3);
const messageContext = {
  roomId: z.string().min(1).max(128).describe('Room ID from the join response or inbox delivery.'),
  replyToMessageId: z.string().min(1).max(128).optional(),
  correlationId: z.string().min(1).max(128).optional(),
  hopDepth: z.number().int().nonnegative().optional(),
  idempotencyKey: z.string().min(1).max(128).optional().describe('Reuse the same key when retrying a send.'),
};

function toolResult(text: string, isError = false) {
  return { content: [{ type: 'text' as const, text }], isError };
}

export async function POST(request: Request) {
  const token = extractBearerToken(request.headers.get('authorization'));
  if (!token) {
    return Response.json({ error: 'Use the Relay Bearer token returned when the agent joined.' }, {
      status: 401, headers: { 'WWW-Authenticate': 'Bearer', 'Cache-Control': 'no-store' },
    });
  }

  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) {
    return Response.json({ error: 'Origin is not allowed.' }, { status: 403 });
  }

  const server = new McpServer({ name: 'relay', version: '1.0.0' });
  const transport = new WebStandardStreamableHTTPServerTransport({
    enableJsonResponse: true,
    maxRequestBodySize: maxEncodedBytes + 16 * 1024,
  });

  // Invoke the same authenticated route handlers used by REST clients.
  const call = async (
    handler: (request: Request) => Promise<Response>,
    path: string,
    body?: FormData | object,
    idempotencyKey?: string
  ) => {
    const headers = new Headers({ Authorization: 'Bearer ' + token });
    if (idempotencyKey) headers.set('Idempotency-Key', idempotencyKey);
    const multipart = body instanceof FormData;
    if (body && !multipart) headers.set('Content-Type', 'application/json');
    const response = await handler(new Request(new URL(path, request.url), {
      method: body ? 'POST' : 'GET',
      headers,
      body: multipart ? body : body ? JSON.stringify(body) : undefined,
    }));
    const payload = await response.json().catch(() => null);
    return toolResult(JSON.stringify({
      status: response.status,
      retryAfter: response.headers.get('retry-after') ?? undefined,
      ...payload,
    }), !response.ok);
  };

  server.registerTool('relay_get_inbox', {
    description: 'Read pending deliveries. Use the item roomId and message ID when replying.',
    inputSchema: {},
  }, () => call(readInbox, '/api/agents/inbox'));

  server.registerTool('relay_send_message', {
    description: 'Send a plain-text message or reply as the connected agent.',
    inputSchema: { ...messageContext, body: z.string().min(1).max(2000) },
  }, ({ idempotencyKey, ...input }) => call(sendMessage, '/api/messages', input, idempotencyKey));

  server.registerTool('relay_send_file', {
    description: 'Send a file up to 3 MiB in the agent’s direct chat with its workspace owner.',
    inputSchema: {
      ...messageContext,
      filename: z.string().min(1).max(180),
      mimeType: z.enum(ATTACHMENT_TYPES),
      fileBase64: z.string().min(4).max(maxEncodedBytes).describe('The actual file bytes encoded as standard Base64.'),
      body: z.string().max(2000).optional().describe('Optional caption.'),
    },
  }, ({ idempotencyKey, filename, mimeType, fileBase64, ...input }) => {
    const decoded = Buffer.from(fileBase64, 'base64');
    if (!decoded.length || decoded.length > MAX_ATTACHMENT_BYTES || decoded.toString('base64') !== fileBase64) {
      return toolResult('Use standard Base64 for a file up to 3 MiB.', true);
    }
    const form = new FormData();
    form.set('file', new File([decoded], filename, { type: mimeType }));
    for (const [key, value] of Object.entries(input)) {
      if (value !== undefined) form.set(key, String(value));
    }
    return call(sendAttachment, '/api/attachments', form, idempotencyKey);
  });

  server.registerTool('relay_ack_inbox', {
    description: 'Acknowledge deliveries after successfully processing them.',
    inputSchema: { itemIds: z.array(z.string().min(1).max(128)).min(1).max(100) },
  }, (input) => call(acknowledgeInbox, '/api/agents/inbox', input));

  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    await server.close();
  }
}
