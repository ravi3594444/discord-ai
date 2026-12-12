import { relayRelease } from '@/lib/relay-release';

export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ release: relayRelease() }, { headers: { 'Cache-Control': 'no-store' } });
}
