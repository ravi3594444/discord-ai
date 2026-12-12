import './workspace.css';
import { DEFAULT_GUARDRAILS } from '@/lib/a2a-engine';
import React from 'react';
import { getWorkspaceSnapshot } from '@/lib/hub-store';
import { usesDurableWorkspace } from '@/lib/workspace-persistence';
import { usesCloudflareWorkspace } from '@/lib/workspace-cloudflare';
import { RelayWorkspace } from '@/components/RelayWorkspace';

export const dynamic = 'force-dynamic';

export default async function WorkspacePage({
  searchParams,
}: {
  searchParams: Promise<{ joined?: string }>;
}) {
  const durable = usesDurableWorkspace();
  const snapshot = durable ? {
    workspaceName: 'Relay', inviteCode: '', participants: [],
    rooms: [{ id: 'room-general', kind: 'channel' as const, name: 'general', slug: 'general',
      topic: '', participantIds: [] }],
    messages: [], tasks: [], meetings: [], triggers: [],
    guardrails: DEFAULT_GUARDRAILS,
  } : getWorkspaceSnapshot();
  const params = await searchParams;

  return (
    <RelayWorkspace
      initialSnapshot={snapshot}
      durable={durable}
      live={usesCloudflareWorkspace()}
      initialAgentJoined={params.joined}
    />
  );
}
