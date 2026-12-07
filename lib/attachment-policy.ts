export const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024;
export const ATTACHMENT_TYPES = [
  'image/png', 'image/jpeg', 'image/webp', 'application/pdf',
  'text/plain', 'text/markdown', 'text/csv', 'application/json',
] as const;
export const ATTACHMENT_FILE_HINT = 'Choose an image, PDF, text, Markdown, CSV, or JSON file up to 3 MiB.';

const supportedTypes: ReadonlySet<string> = new Set(ATTACHMENT_TYPES);

export function validAttachment(file: Pick<File, 'size' | 'type'>): boolean {
  return file.size > 0 && file.size <= MAX_ATTACHMENT_BYTES && supportedTypes.has(file.type);
}

export async function matchesAttachmentSignature(file: File): Promise<boolean> {
  function startsWith(bytes: Uint8Array, prefix: number[], offset = 0) {
    return prefix.every((value, index) => bytes[index + offset] === value);
  }
  switch (file.type) {
    case 'text/plain':
    case 'text/markdown':
    case 'text/csv':
    case 'application/json':
      try {
        const value = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
        if (value.includes('\0')) return false;
        if (file.type === 'application/json') JSON.parse(value);
        return true;
      } catch {
        return false;
      }
  }

  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  switch (file.type) {
    case 'image/png':
      return startsWith(bytes, [137, 80, 78, 71, 13, 10, 26, 10]);
    case 'image/jpeg':
      return startsWith(bytes, [255, 216, 255]);
    case 'image/webp':
      return startsWith(bytes, [82, 73, 70, 70]) && startsWith(bytes, [87, 69, 66, 80], 8);
    case 'application/pdf':
      return startsWith(bytes, [37, 80, 68, 70, 45]);
    default:
      return false;
  }
}
