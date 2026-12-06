import { NextResponse } from 'next/server';
import { getWorkspaceSnapshot } from '@/lib/hub-store';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(getWorkspaceSnapshot());
}
