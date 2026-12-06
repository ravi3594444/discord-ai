import React from 'react';
import { getWorkspaceSnapshot } from '@/lib/hub-store';
import { RelayWorkspace } from '@/components/RelayWorkspace';

export const dynamic = 'force-dynamic';

export default async function WorkspacePage({
  searchParams,
}: {
  searchParams: Promise<{ joined?: string }>;
}) {
  const snapshot = getWorkspaceSnapshot();
  const params = await searchParams;

  return (
    <RelayWorkspace
      initialSnapshot={snapshot}
      initialAgentJoined={params.joined}
    />
  );
}
