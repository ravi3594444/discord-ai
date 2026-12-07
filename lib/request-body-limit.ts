export class RequestBodyTooLarge extends Error {}

export async function readBoundedBody(request: Request, maxBytes: number): Promise<Blob> {
  if (Number(request.headers.get('content-length')) > maxBytes) {
    throw new RequestBodyTooLarge();
  }

  const reader = request.body?.getReader();
  if (!reader) return new Blob();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return new Blob(chunks);
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new RequestBodyTooLarge();
      }
      chunks.push(new Uint8Array(value));
    }
  } finally {
    reader.releaseLock();
  }
}
