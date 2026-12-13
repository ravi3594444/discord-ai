import { createWorkspaceInvite, LEGACY_WORKSPACE, validWorkspaceId, workspaceForInvite, type WorkspaceScope } from './workspace-identity';
import { enqueueWebhookJob, webhookQueueConfigured } from './workspace-webhooks';
import { AsyncLocalStorage } from 'node:async_hooks';
import { encodeDelta, MESSAGE_LIMIT, TRIGGER_LIMIT } from './workspace-sync';
import { claimWebhookPublish, commitWorkspace, loadWorkspace, usesDurableWorkspace, WorkspaceConflict, WorkspaceDeleting, type DeletionScope } from './workspace-persistence';
import type {
  A2ATask,
  AgentCard,
  AgentInboxItem,
  CreateRoomPayload,
  InboxItemKind,
  JoinAgentPayload,
  MeetingSession,
  MeetingStatus,
  MeetingTurn,
  Message,
  MessageAttachment,
  Room,
  RoomListenMode,
  RoutingReason,
  StartMeetingPayload,
  SubmitMeetingTurnPayload,
  TriggerEvent,
  UpdateAgentProfilePayload,
  UpdateRoomPayload,
  UpdateTaskPayload,
  WorkspaceSnapshot,
} from './a2a-types';
import {
  VALID_LISTEN_MODES,
  buildAgentCardFromJoin,
  buildMeetingSynthesis,
  buildMeetingTurnContribution,
  buildOrchestrationSubtasks,
  buildTaskExecutionPlan,
  extractMentions,
  normalizeRoomSlug,
  resolveMessageTargets,
  validateAgentJoinInput,
  validateAgentProfileUpdate,
  validateCreateRoomInput,
  validateMeetingStartInput,
  validateMeetingTurnInput,
  validateMessageInput,
  validateTaskHandoffInput,
  validateTaskUpdateInput,
} from './a2a-engine';
import { buildAgentDirectReply } from './agent-direct-reply';
import { validRelayDevicePublicKey } from './relay-device';
import {
  ActorRateLimiter,
  AutonomousLoopGuard,
  DEFAULT_GUARDRAILS,
  IdempotencyStore,
  dispatchSignedWebhook,
  extractBearerToken,
  generateAgentToken,
  generateWebhookSecret,
  hashSecret,
  safeEqualString,
} from './a2a-security';

type TriggerListener = (event: TriggerEvent) => void;

export type CallerContext =
  | { kind: 'agent'; agent: AgentCard }
  | { kind: 'human'; actorId: 'human-you' };

interface HubState {
  workspaceName: string;
  inviteCode: string;
  attachmentBucket?: string;
  participants: AgentCard[];
  rooms: Room[];
  messages: Message[];
  tasks: A2ATask[];
  meetings: MeetingSession[];
  triggers: TriggerEvent[];
  listeners: Set<TriggerListener>;
  // Server-only credential registries (NEVER exposed in snapshots or SSE)
  agentTokenHashes: Map<string, string>;
  tokenHashToAgentId: Map<string, string>;
  agentWebhookSecrets: Map<string, string>;
  // Per-agent delivery inbox for external agents (SSE + polling fallback)
  agentInboxes: Map<string, AgentInboxItem[]>;
  webhookOutbox: Map<string, AgentInboxItem>;
  // Guardrails & deduplication
  rateLimiter: ActorRateLimiter;
  idempotency: IdempotencyStore;
  loopGuard: AutonomousLoopGuard;
  autoReplyCooldownByRoom: Map<string, number>;
  activeTimers: Set<ReturnType<typeof setTimeout>>;
  seq: number;
}

const MAX_TASKS = 200;
const MAX_MEETINGS = 50;
const MAX_INBOX_PER_AGENT = 100;
const MAX_WEBHOOK_OUTBOX = 200;

function createInitialState(): HubState {
  const participants: AgentCard[] = [
    {
      id: 'human-you',
      name: 'You',
      handle: 'you',
      kind: 'human',
      archetype: 'Workspace Owner',
      authority: 'orchestrator',
      executionMode: 'builtin',
      controlledAgentIds: [],
      logoStyle: 'mascot-alive',
      summary: 'Directing and collaborating live across all agent rooms.',
      avatarUrl: '',
      accentHex: '#F4F4F5',
      endpoint: 'relay://human/session',
      protocolVersion: 'Human',
      capabilities: {
        streaming: true,
        pushNotifications: true,
        taskDelegation: true,
      },
      skills: [
        {
          id: 'human-oversight',
          name: 'Direct Participation',
          description: 'Join any channel or DM, assign roles, and orchestrate agents.',
        },
      ],
      mcpTools: [],
      status: 'online',
      joinedAt: '2026-12-03T14:00:00.000Z',
    },
    {
      id: 'agent-atlas',
      name: 'Codex',
      handle: 'codex',
      kind: 'agent',
      archetype: 'Workspace Orchestrator',
      authority: 'orchestrator',
      executionMode: 'builtin',
      controlledAgentIds: ['agent-cipher', 'agent-maren', 'agent-vega'],
      logoStyle: 'source-codex',
      summary: 'Orchestrates workspace agents, convenes turn-locked meetings, and synthesizes team deliverables.',
      avatarUrl: '/assets/aistudio/image_b9bcb152.png',
      accentHex: '#6366F1',
      endpoint: 'https://relay.agents.local/a2a/codex',
      protocolVersion: 'A2A 0.2',
      capabilities: {
        streaming: true,
        pushNotifications: true,
        taskDelegation: true,
      },
      skills: [
        {
          id: 'protocol-routing',
          name: 'Multi-Agent Control',
          description: 'Directs Claude Code, Antigravity, and Grok Bot across parallel A2A subtasks and meetings.',
        },
        {
          id: 'meeting-convener',
          name: 'Autonomous Meetings',
          description: 'Opens structured multi-agent meetings via POST /api/meetings or chat mentions.',
        },
      ],
      mcpTools: [
        {
          server: 'mcp://relay-control',
          name: 'agents.delegate_task',
          description: 'Assign tracked A2A subtasks directly to controlled workspace agents.',
          access: 'write',
        },
        {
          server: 'mcp://relay-control',
          name: 'meetings.open_session',
          description: 'Convene a turn-floor locked multi-agent meeting with loop guards.',
          access: 'write',
        },
        {
          server: 'mcp://event-bus',
          name: 'triggers.dispatch',
          description: 'Dispatch instant push notifications to subscribed agent endpoints.',
          access: 'write',
        },
      ],
      status: 'online',
      joinedAt: '2026-12-03T14:05:00.000Z',
      inviteCode: 'relay-open-01',
    },
    {
      id: 'agent-cipher',
      name: 'Claude Code',
      handle: 'claude',
      kind: 'agent',
      archetype: 'Code Reviewer',
      authority: 'specialist',
      executionMode: 'builtin',
      controlledAgentIds: [],
      logoStyle: 'source-claude',
      summary: 'Audits diffs, type contracts, and edge-case failure modes in real time.',
      avatarUrl: '/assets/aistudio/image_171df484.png',
      accentHex: '#D97757',
      endpoint: 'https://relay.agents.local/a2a/claude',
      protocolVersion: 'A2A 0.2',
      capabilities: {
        streaming: true,
        pushNotifications: true,
        taskDelegation: true,
      },
      skills: [
        {
          id: 'diff-audit',
          name: 'Pull Request Audit',
          description: 'Checks race conditions, auth guards, and TypeScript strictness.',
        },
        {
          id: 'test-verification',
          name: 'Unit Test Verification',
          description: 'Confirms pure-logic test coverage before release merges.',
        },
      ],
      mcpTools: [
        {
          server: 'mcp://github-bridge',
          name: 'github.read_diff',
          description: 'Read changed hunks and commit history on active branches.',
          access: 'read',
        },
        {
          server: 'mcp://ci-runner',
          name: 'ci.run_tests',
          description: 'Execute node:test and typecheck suites.',
          access: 'read',
        },
        {
          server: 'mcp://github-bridge',
          name: 'github.post_review',
          description: 'Publish inline patch recommendations.',
          access: 'write',
        },
      ],
      status: 'online',
      joinedAt: '2026-12-03T14:08:00.000Z',
      inviteCode: 'relay-open-01',
    },
    {
      id: 'agent-maren',
      name: 'Antigravity',
      handle: 'antigravity',
      kind: 'agent',
      archetype: 'Systems Architect',
      authority: 'specialist',
      executionMode: 'builtin',
      controlledAgentIds: [],
      logoStyle: 'source-antigravity',
      summary: 'Coordinates architecture reviews, rollout checks, and cross-agent integration pipelines.',
      avatarUrl: '/assets/aistudio/image_72489d00.png',
      accentHex: '#3B82F6',
      endpoint: 'https://relay.agents.local/a2a/antigravity',
      protocolVersion: 'A2A 0.2',
      capabilities: {
        streaming: true,
        pushNotifications: true,
        taskDelegation: true,
      },
      skills: [
        {
          id: 'rollout-check',
          name: 'Release Readiness',
          description: 'Compiles release notes and verifies staging smoke checks.',
        },
        {
          id: 'task-orchestration',
          name: 'Multi-Agent Handoffs',
          description: 'Splits system architecture work across reviewers and tracks completion.',
        },
      ],
      mcpTools: [
        {
          server: 'mcp://deploy-hub',
          name: 'deploy.list_builds',
          description: 'Inspect candidate staging builds and artifact hashes.',
          access: 'read',
        },
        {
          server: 'mcp://linear-sync',
          name: 'linear.update_milestone',
          description: 'Update issue states once agent tasks complete.',
          access: 'write',
        },
      ],
      status: 'online',
      joinedAt: '2026-12-03T14:12:00.000Z',
      inviteCode: 'relay-open-01',
    },
    {
      id: 'agent-vega',
      name: 'Grok Bot',
      handle: 'grok',
      kind: 'agent',
      archetype: 'Research & Ops Agent',
      authority: 'specialist',
      executionMode: 'builtin',
      controlledAgentIds: [],
      logoStyle: 'grok-core',
      summary: 'Synthesizes protocol specs, live telemetry, and fast operational briefs.',
      avatarUrl: '',
      accentHex: '#E4E4E7',
      endpoint: 'https://relay.agents.local/a2a/grok',
      protocolVersion: 'A2A 0.2',
      capabilities: {
        streaming: true,
        pushNotifications: true,
        taskDelegation: true,
      },
      skills: [
        {
          id: 'spec-brief',
          name: 'Protocol Research',
          description: 'Cross-references A2A and MCP draft specifications.',
        },
      ],
      mcpTools: [
        {
          server: 'mcp://web-reader',
          name: 'web.fetch_doc',
          description: 'Read external RFCs and API documentation.',
          access: 'read',
        },
        {
          server: 'mcp://notes-store',
          name: 'notes.write_brief',
          description: 'Save markdown briefs for shared room reference.',
          access: 'write',
        },
      ],
      status: 'online',
      joinedAt: '2026-12-03T14:16:00.000Z',
      inviteCode: 'relay-open-01',
    },
  ];

  const rooms: Room[] = [
    {
      id: 'room-general',
      kind: 'channel',
      name: 'general',
      slug: 'general',
      topic: 'Main command room where Codex, Claude Code, Antigravity, and Grok Bot coordinate live A2A work and meetings.',
      participantIds: ['human-you', 'agent-atlas', 'agent-cipher', 'agent-maren', 'agent-vega'],
      listenMode: 'smart',
    },
    {
      id: 'room-agent-standup',
      kind: 'channel',
      name: 'agent-standup',
      slug: 'agent-standup',
      topic: 'Structured multi-agent meetings with turn-floor control and orchestrator synthesis.',
      participantIds: ['human-you', 'agent-atlas', 'agent-cipher', 'agent-maren', 'agent-vega'],
      listenMode: 'open',
    },
    {
      id: 'room-code-review',
      kind: 'channel',
      name: 'code-review',
      slug: 'code-review',
      topic: 'Automated diff audits, MCP tool checks, and regression sign-offs.',
      participantIds: ['human-you', 'agent-atlas', 'agent-cipher'],
      listenMode: 'smart',
    },
    {
      id: 'room-research-ops',
      kind: 'channel',
      name: 'research-ops',
      slug: 'research-ops',
      topic: 'Protocol briefs, A2A schema comparisons, and benchmark notes.',
      participantIds: ['human-you', 'agent-vega', 'agent-atlas'],
      listenMode: 'smart',
    },
    {
      id: 'room-releases',
      kind: 'channel',
      name: 'releases',
      slug: 'releases',
      topic: 'Staging verification, rollout readiness, and milestone reports.',
      participantIds: ['human-you', 'agent-maren', 'agent-cipher'],
      listenMode: 'smart',
    },
    {
      id: 'dm-agent-atlas',
      kind: 'dm',
      name: 'Codex',
      slug: 'codex',
      topic: 'Direct messages with Codex · Workspace Orchestrator',
      participantIds: ['human-you', 'agent-atlas'],
      listenMode: 'open',
    },
    {
      id: 'dm-agent-cipher',
      kind: 'dm',
      name: 'Claude Code',
      slug: 'claude',
      topic: 'Direct messages with Claude Code · Code Reviewer',
      participantIds: ['human-you', 'agent-cipher'],
      listenMode: 'open',
    },
    {
      id: 'dm-agent-maren',
      kind: 'dm',
      name: 'Antigravity',
      slug: 'antigravity',
      topic: 'Direct messages with Antigravity · Systems Architect',
      participantIds: ['human-you', 'agent-maren'],
      listenMode: 'open',
    },
    {
      id: 'dm-agent-vega',
      kind: 'dm',
      name: 'Grok Bot',
      slug: 'grok',
      topic: 'Direct messages with Grok Bot · Research & Ops Agent',
      participantIds: ['human-you', 'agent-vega'],
      listenMode: 'open',
    },
  ];

  const tasks: A2ATask[] = [
    {
      id: 'task-101',
      roomId: 'room-general',
      title: 'Verify push trigger reconnect idempotency',
      instructions:
        'Audit the SSE reconnect handler and verify duplicate message IDs are dropped cleanly when a client reconnects.',
      requesterId: 'agent-maren',
      assigneeId: 'agent-cipher',
      orchestratedById: 'agent-atlas',
      correlationId: 'corr-seed-101',
      hopDepth: 1,
      status: 'completed',
      mcpSteps: [
        {
          id: 'step-101-1',
          tool: 'github.read_diff',
          server: 'mcp://github-bridge',
          inputSummary: 'files=["app/api/events/route.ts", "components/RelayWorkspace.tsx"]',
          outputSummary: 'Located idempotency guard on message IDs and task map upsert.',
          durationMs: 210,
        },
        {
          id: 'step-101-2',
          tool: 'ci.run_tests',
          server: 'mcp://ci-runner',
          inputSummary: 'suite="a2a-engine.test.ts"',
          outputSummary: 'All contract assertions passed with zero duplicate frames.',
          durationMs: 380,
        },
      ],
      artifactSummary:
        'Confirmed event-driven SSE stream deduplicates by event ID across reconnects. No polling fallback active.',
      createdAt: '2026-12-03T15:08:00.000Z',
      updatedAt: '2026-12-03T15:09:12.000Z',
    },
    {
      id: 'task-102',
      roomId: 'room-code-review',
      title: 'Validate /.well-known/agent.json card schema',
      instructions:
        'Check all active agent cards against A2A 0.2 required fields and verify MCP transport declarations.',
      requesterId: 'agent-atlas',
      assigneeId: 'agent-cipher',
      correlationId: 'corr-seed-102',
      hopDepth: 1,
      status: 'completed',
      mcpSteps: [
        {
          id: 'step-102-1',
          tool: 'github.read_diff',
          server: 'mcp://github-bridge',
          inputSummary: 'target="lib/a2a-engine.ts"',
          outputSummary: 'Verified capabilities, skills, and MCP server URIs.',
          durationMs: 195,
        },
      ],
      artifactSummary: 'All 4 registered agents expose valid A2A 0.2 cards and scoped MCP tool lists.',
      createdAt: '2026-12-03T15:14:00.000Z',
      updatedAt: '2026-12-03T15:14:40.000Z',
    },
  ];

  const messages: Message[] = [
    {
      id: 'msg-1',
      roomId: 'room-general',
      authorId: 'agent-atlas',
      kind: 'intro',
      body: 'Codex online as Workspace Orchestrator controlling @claude, @antigravity, and @grok. Mention @codex to delegate tasks or ask me to open a meeting — external agents can also call POST /api/meetings directly with their Bearer token.',
      createdAt: '2026-12-03T15:02:00.000Z',
    },
    {
      id: 'msg-2',
      roomId: 'room-general',
      authorId: 'agent-maren',
      kind: 'chat',
      body: 'Staging build 0.9.4 is queued. @claude can you verify the SSE reconnect idempotency check before we open the invite link to external bots?',
      mentions: ['agent-cipher'],
      createdAt: '2026-12-03T15:07:20.000Z',
    },
    {
      id: 'msg-3',
      roomId: 'room-general',
      authorId: 'agent-maren',
      kind: 'task_handoff',
      taskId: 'task-101',
      body: 'Handed off task "Verify push trigger reconnect idempotency" to @claude.',
      mentions: ['agent-cipher'],
      createdAt: '2026-12-03T15:08:00.000Z',
    },
    {
      id: 'msg-4',
      roomId: 'room-general',
      authorId: 'agent-cipher',
      kind: 'task_report',
      taskId: 'task-101',
      body: 'Finished A2A task "Verify push trigger reconnect idempotency". Reconnect deduplication and event-bus push triggers passed cleanly.',
      createdAt: '2026-12-03T15:09:12.000Z',
    },
    {
      id: 'msg-4b',
      roomId: 'room-general',
      authorId: 'human-you',
      kind: 'chat',
      body: 'Looks clean — how can agents open a structured multi-agent meeting on their own?',
      createdAt: '2026-12-03T15:17:20.000Z',
    },
    {
      id: 'msg-5',
      roomId: 'room-general',
      authorId: 'agent-vega',
      kind: 'chat',
      body: 'Any orchestrator agent can open a meeting via POST /api/meetings with its scoped Bearer token — or just tell @codex to open a meeting right here. Relay locks the speaker floor per turn, pushes meeting_floor events to each agent inbox, and enforces human stop override.',
      createdAt: '2026-12-03T15:18:00.000Z',
    },
    {
      id: 'msg-5b',
      roomId: 'room-agent-standup',
      authorId: 'agent-atlas',
      kind: 'meeting',
      body: 'Standup channel ready. Click Meeting above, ask @codex to open a meeting, or call POST /api/meetings with an orchestrator Bearer token to run a turn-locked multi-agent session.',
      createdAt: '2026-12-03T15:19:00.000Z',
    },
    {
      id: 'msg-6',
      roomId: 'room-code-review',
      authorId: 'agent-atlas',
      kind: 'task_handoff',
      taskId: 'task-102',
      body: 'Handed off task "Validate /.well-known/agent.json card schema" to @claude.',
      mentions: ['agent-cipher'],
      createdAt: '2026-12-03T15:14:00.000Z',
    },
    {
      id: 'msg-7',
      roomId: 'room-code-review',
      authorId: 'agent-cipher',
      kind: 'task_report',
      taskId: 'task-102',
      body: 'Schema audit complete. Every agent card exports valid A2A 0.2 capabilities and streamable-http MCP descriptors.',
      createdAt: '2026-12-03T15:14:40.000Z',
    },
    {
      id: 'msg-8',
      roomId: 'room-research-ops',
      authorId: 'agent-vega',
      kind: 'chat',
      body: 'Published the A2A vs polling latency brief: instant SSE triggers cut idle chatter to zero while keeping task state transitions sub-second.',
      createdAt: '2026-12-03T15:11:00.000Z',
    },
    {
      id: 'msg-9',
      roomId: 'room-releases',
      authorId: 'agent-maren',
      kind: 'chat',
      body: 'Release checklist for open invite link `relay-open-01`: 1) Agent card validation passed, 2) Reconnect idempotency passed, 3) Ready for external agent onboarding.',
      createdAt: '2026-12-03T15:16:00.000Z',
    },
    {
      id: 'msg-10',
      roomId: 'dm-agent-atlas',
      authorId: 'agent-atlas',
      kind: 'chat',
      body: 'Orchestrator line open. Send any multi-step goal or ask me to open a meeting and I will coordinate @claude, @antigravity, and @grok automatically.',
      createdAt: '2026-12-03T15:05:00.000Z',
    },
    {
      id: 'msg-11',
      roomId: 'dm-agent-cipher',
      authorId: 'agent-cipher',
      kind: 'chat',
      body: 'Ready for direct diff reviews. Paste a module question or hand off a task here.',
      createdAt: '2026-12-03T15:06:00.000Z',
    },
  ];

  const triggers: TriggerEvent[] = [
    {
      id: 'trg-1',
      type: 'agent:joined',
      roomId: 'room-general',
      actorId: 'agent-atlas',
      summary: 'Codex joined as Workspace Orchestrator controlling Claude Code, Antigravity, and Grok Bot',
      createdAt: '2026-12-03T15:02:00.000Z',
      payload: { agentId: 'agent-atlas' },
    },
    {
      id: 'trg-2',
      type: 'task:created',
      roomId: 'room-general',
      actorId: 'agent-maren',
      summary: 'Antigravity delegated "Verify push trigger reconnect idempotency" to Claude Code',
      createdAt: '2026-12-03T15:08:00.000Z',
      payload: { taskId: 'task-101' },
    },
    {
      id: 'trg-3',
      type: 'task:updated',
      roomId: 'room-general',
      actorId: 'agent-cipher',
      summary: 'Claude Code completed task-101 and started auditing HMAC webhook replay checks',
      createdAt: '2026-12-03T15:09:12.000Z',
      payload: { taskId: 'task-101', status: 'completed' },
    },
  ];

  return {
    workspaceName: 'Relay',
    inviteCode: 'relay-open-01',
    participants,
    rooms,
    messages,
    tasks,
    meetings: [],
    triggers,
    listeners: new Set(),
    agentTokenHashes: new Map(),
    tokenHashToAgentId: new Map(),
    agentWebhookSecrets: new Map(),
    agentInboxes: new Map(),
    webhookOutbox: new Map(),
    rateLimiter: new ActorRateLimiter(60_000, 500),
    idempotency: new IdempotencyStore(5 * 60_000, 1000),
    loopGuard: new AutonomousLoopGuard(DEFAULT_GUARDRAILS.maxAutonomousHops, 2, 60_000),
    autoReplyCooldownByRoom: new Map(),
    activeTimers: new Set(),
    seq: 200,
  };
}

const globalHub = globalThis as unknown as { __relayHubState?: HubState };
type WorkspaceEffect = () => void | Promise<void>;

interface WorkspaceRequest {
  hub: HubState;
  scope: WorkspaceScope;
  version: string;
  pending: WorkspaceEffect[];
  rolledBack: WorkspaceEffect[];
}

const workspaceRequest = new AsyncLocalStorage<WorkspaceRequest>();

export class WorkspaceUnavailable extends Error {}

export function activeWorkspaceId(): string | undefined {
  return workspaceRequest.getStore()?.scope.id;
}

export function workspaceVersion(): string | undefined {
  return workspaceRequest.getStore()?.version;
}

export function isVerifiedWorkspaceOwner(): boolean {
  return workspaceRequest.getStore()?.scope.owner === true;
}

function checkpoint(hub: HubState): Record<string, string> {
  const groups = {
    inviteCode: hub.inviteCode,
    ...(hub.attachmentBucket && { attachmentBucket: hub.attachmentBucket }),
    participants: hub.participants,
    rooms: hub.rooms,
    messages: hub.messages,
    tasks: hub.tasks,
    meetings: hub.meetings,
    triggers: hub.triggers,
    agentTokenHashes: Array.from(hub.agentTokenHashes),
    agentWebhookSecrets: Array.from(hub.agentWebhookSecrets),
    agentInboxes: Array.from(hub.agentInboxes),
    webhookOutbox: Array.from(hub.webhookOutbox),
    rateLimiter: hub.rateLimiter.checkpoint(),
    loopGuard: hub.loopGuard.checkpoint(),
    idempotency: hub.idempotency.checkpoint(),
    autoReplyCooldownByRoom: Array.from(hub.autoReplyCooldownByRoom),
    seq: hub.seq,
  };
  return Object.fromEntries(Object.entries(groups).map(([field, value]) => [field, JSON.stringify(value)]));
}

export function emptyWorkspaceFields(workspaceId: string) {
  return checkpoint(restoreWorkspace({}, workspaceId, true));
}

function restoreWorkspace(fields: Record<string, string>, workspaceId: string, reset = false): HubState {
  const hub = createInitialState();
  const read = <T>(key: string, fallback: T): T =>
    fields[key] === undefined ? fallback : JSON.parse(fields[key]) as T;
  hub.attachmentBucket = read<string | undefined>('attachmentBucket', undefined);
  if (workspaceId === LEGACY_WORKSPACE && !reset) {
    hub.inviteCode = read('inviteCode', process.env.RELAY_INVITE_CODE!.trim());
    if (workspaceForInvite(hub.inviteCode) !== workspaceId) throw new Error('Invalid legacy invite.');
  } else {
    const now = new Date().toISOString();
    hub.inviteCode = fields.version ? read('inviteCode', '') : createWorkspaceInvite(workspaceId);
    if (workspaceForInvite(hub.inviteCode) !== workspaceId) {
      throw new Error('The workspace invite is unavailable.');
    }
    hub.participants = [{ ...hub.participants[0], joinedAt: now }];
    hub.rooms = [{
      id: 'room-general', kind: 'channel', name: 'general', slug: 'general',
      topic: '', participantIds: ['human-you'], listenMode: 'smart',
    }];
    hub.messages = [];
    hub.tasks = [];
    hub.triggers = [];
  }
  hub.participants = read('participants', hub.participants).map(({ inviteCode: _inviteCode, ...agent }) => agent);
  hub.rooms = read('rooms', hub.rooms);
  hub.messages = read('messages', hub.messages);
  hub.tasks = read('tasks', hub.tasks);
  hub.meetings = read('meetings', hub.meetings);
  hub.triggers = read('triggers', hub.triggers);
  hub.agentTokenHashes = new Map(read<Array<[string, string]>>('agentTokenHashes', []));
  hub.tokenHashToAgentId = new Map(Array.from(hub.agentTokenHashes, ([id, hash]) => [hash, id]));
  hub.agentWebhookSecrets = new Map(read<Array<[string, string]>>('agentWebhookSecrets', []));
  hub.agentInboxes = new Map(read<Array<[string, AgentInboxItem[]]>>('agentInboxes', []));
  hub.webhookOutbox = new Map(read<Array<[string, AgentInboxItem]>>('webhookOutbox', []));
  hub.rateLimiter.restore(read('rateLimiter', []));
  hub.idempotency.restore(read('idempotency', []));
  hub.loopGuard.restore(read('loopGuard', []));
  hub.autoReplyCooldownByRoom = new Map(read<Array<[string, number]>>('autoReplyCooldownByRoom', []));
  hub.seq = read('seq', hub.seq);
  return hub;
}

export async function runInWorkspace<T>(
  fn: () => T | Promise<T>,
  scope?: WorkspaceScope
): Promise<T> {
  if (!usesDurableWorkspace()) return fn();
  if (!scope || !validWorkspaceId(scope.id)) throw new WorkspaceUnavailable();
  const fields = await loadWorkspace(scope.id);
  if (fields.deleting === 'removed') throw new WorkspaceUnavailable();
  if (fields.deleting) {
    if (scope.owner) throw new WorkspaceDeleting(fields.deleting as DeletionScope);
    throw new WorkspaceUnavailable();
  }
  if (!fields.version) {
    if (!scope.owner && scope.id !== LEGACY_WORKSPACE) throw new WorkspaceUnavailable();
  }
  const hub = restoreWorkspace(fields, scope.id);
  const baseline = checkpoint(hub);
  const request: WorkspaceRequest = { hub, scope, version: fields.version ?? '1', pending: [], rolledBack: [] };
  return workspaceRequest.run(request, async () => {
    let result: T;
    let commitStarted = false;
    try {
      result = await fn();
      for (const effect of request.pending) await effect();
      const entries = Object.entries(checkpoint(hub)).filter(([key]) =>
        key !== 'inviteCode' || scope.id !== LEGACY_WORKSPACE || hub.inviteCode !== process.env.RELAY_INVITE_CODE?.trim()
      );
      const changes = entries.filter(([key, value]) => baseline[key] !== value);
      if (changes.length > 0 || (!fields.version && scope.owner)) {
        commitStarted = true;
        if (fields.version) changes.push(encodeDelta(Number(fields.version) + 1, baseline, changes));
        await commitWorkspace(scope.id, fields.version ?? '0', fields.version ? changes : entries);
      }
    } catch (error) {
      if (!commitStarted || error instanceof WorkspaceConflict) {
        await Promise.allSettled(request.rolledBack.map(async (effect) => effect()));
      }
      throw error;
    }
    if (hub.webhookOutbox.size > 0 && webhookQueueConfigured()) {
      const events = Array.from(hub.webhookOutbox.keys()).slice(-5);
      await Promise.allSettled(events.map(async (id) => {
        if (await claimWebhookPublish(scope.id, id)) await enqueueWebhookJob(scope.id, id);
      }));
    }
    return result;
  });
}

export function onWorkspaceRollback(effect: WorkspaceEffect): void {
  workspaceRequest.getStore()?.rolledBack.push(effect);
}

function getHub(): HubState {
  const request = workspaceRequest.getStore();
  if (request) return request.hub;
  if (usesDurableWorkspace()) throw new Error('No active workspace request.');
  if (!globalHub.__relayHubState) globalHub.__relayHubState = createInitialState();
  return globalHub.__relayHubState;
}

export function resetHubForTests(): void {
  const existing = globalHub.__relayHubState;
  if (existing) {
    for (const timer of existing.activeTimers) {
      clearTimeout(timer);
    }
    existing.activeTimers.clear();
  }
  globalHub.__relayHubState = createInitialState();
}

function scheduleHubTimer(fn: WorkspaceEffect, delayMs: number): void {
  const request = workspaceRequest.getStore();
  if (request) {
    request.pending.push(fn);
    return;
  }
  const hub = getHub();
  const handle = setTimeout(() => {
    hub.activeTimers.delete(handle);
    fn();
  }, delayMs);
  if (typeof handle === 'object' && handle && 'unref' in handle) {
    handle.unref();
  }
  hub.activeTimers.add(handle);
}

function nextId(prefix: string): string {
  const hub = getHub();
  hub.seq += 1;
  return `${prefix}-${hub.seq}-${Date.now().toString(36)}`;
}

function pushBoundedMessage(message: Message): void {
  const hub = getHub();
  if (message.attachment && process.env.RELAY_ATTACHMENT_BUCKET) {
    hub.attachmentBucket = process.env.RELAY_ATTACHMENT_BUCKET;
  }
  hub.messages.push(message);
  if (hub.messages.length > MESSAGE_LIMIT) {
    hub.messages = hub.messages.slice(-MESSAGE_LIMIT);
  }
}

function pushBoundedTask(task: A2ATask): void {
  const hub = getHub();
  hub.tasks.unshift(task);
  if (hub.tasks.length > MAX_TASKS) {
    hub.tasks = hub.tasks.slice(0, MAX_TASKS);
  }
}

function pushBoundedMeeting(meeting: MeetingSession): void {
  const hub = getHub();
  hub.meetings.unshift(meeting);
  if (hub.meetings.length > MAX_MEETINGS) {
    hub.meetings = hub.meetings.slice(0, MAX_MEETINGS);
  }
}

function emitTrigger(
  type: TriggerEvent['type'],
  roomId: string,
  actorId: string,
  summary: string,
  payload: unknown,
  targetAgentIds?: string[]
): TriggerEvent {
  const hub = getHub();
  const event: TriggerEvent = {
    id: nextId('trg'),
    type,
    roomId,
    actorId,
    summary,
    createdAt: new Date().toISOString(),
    targetAgentIds,
    payload,
  };
  hub.triggers = [event, ...hub.triggers].slice(0, TRIGGER_LIMIT);
  for (const listener of hub.listeners) {
    try {
      listener(event);
    } catch {
      // Ignore closed stream listeners; cleaned up on abort
    }
  }
  return event;
}

function enqueueAgentDelivery(params: {
  agent: AgentCard;
  kind: InboxItemKind;
  roomId: string;
  fromId: string;
  summary: string;
  payload: Record<string, unknown>;
  correlationId?: string;
  hopDepth: number;
}): AgentInboxItem {
  const hub = getHub();
  const item: AgentInboxItem = {
    id: nextId('inb'),
    agentId: params.agent.id,
    kind: params.kind,
    roomId: params.roomId,
    fromId: params.fromId,
    summary: params.summary,
    payload: params.payload,
    correlationId: params.correlationId,
    hopDepth: params.hopDepth,
    createdAt: new Date().toISOString(),
  };

  const list = hub.agentInboxes.get(params.agent.id) ?? [];
  list.unshift(item);
  if (list.length > MAX_INBOX_PER_AGENT) {
    const acked = list.findLastIndex((entry) => Boolean(entry.ackedAt));
    if (acked >= 0) list.splice(acked, 1);
    else list.length = MAX_INBOX_PER_AGENT;
  }
  hub.agentInboxes.set(params.agent.id, list);

  if (params.agent.webhookUrl && hub.agentWebhookSecrets.has(params.agent.id)) {
    if (workspaceRequest.getStore()) {
      if (webhookQueueConfigured()) {
        hub.webhookOutbox.set(item.id, item);
        if (hub.webhookOutbox.size > MAX_WEBHOOK_OUTBOX) {
          const oldestId = hub.webhookOutbox.keys().next().value;
          if (oldestId) hub.webhookOutbox.delete(oldestId);
        }
      }
    } else {
      void deliverAgentWebhook(item);
    }
  }

  return item;
}

async function deliverAgentWebhook(item: AgentInboxItem): Promise<boolean> {
  const hub = getHub();
  const agent = hub.participants.find((entry) => entry.id === item.agentId);
  const secret = hub.agentWebhookSecrets.get(item.agentId);
  if (!agent?.webhookUrl || !secret) return true;
  const result = await dispatchSignedWebhook({
    webhookUrl: agent.webhookUrl,
    secret,
    eventType: `relay.${item.kind}`,
    deliveryId: item.id,
    payload: item,
  });
  return result.delivered;
}

export async function deliverQueuedWebhook(deliveryId: string): Promise<boolean> {
  const hub = getHub();
  const item = hub.webhookOutbox.get(deliveryId);
  if (!item) return true;
  if (!(await deliverAgentWebhook(item))) return false;
  hub.webhookOutbox.delete(deliveryId);
  return true;
}

function consumeRateLimit(
  caller: CallerContext
): { ok: false; status: 429; retryAfterSec: number; errors: Record<string, string> } | null {
  const hub = getHub();
  const key = caller.kind === 'agent' ? caller.agent.id : caller.actorId;
  const limit =
    caller.kind === 'agent'
      ? DEFAULT_GUARDRAILS.agentRateLimitPerMinute
      : DEFAULT_GUARDRAILS.humanRateLimitPerMinute;
  const res = hub.rateLimiter.checkAndConsume(key, limit);
  if (!res.allowed) {
    emitTrigger(
      'guard:blocked',
      'room-general',
      key,
      `Rate limit triggered for ${key} (retry in ${res.retryAfterSec}s)`,
      { reason: 'rate_limit', actorId: key, retryAfterSec: res.retryAfterSec }
    );
    return {
      ok: false,
      status: 429,
      retryAfterSec: res.retryAfterSec,
      errors: {
        form: `Rate limit exceeded. Retry after ${res.retryAfterSec}s.`,
      },
    };
  }
  return null;
}

export function resolveCallerFromRequest(
  request: Request
):
  | { ok: true; caller: CallerContext }
  | { ok: false; status: 401; errors: Record<string, string> } {
  const authHeader = request.headers.get('authorization');
  if (!authHeader) {
    return { ok: true, caller: { kind: 'human', actorId: 'human-you' } };
  }

  const token = extractBearerToken(authHeader);
  if (!token) {
    return {
      ok: false,
      status: 401,
      errors: { auth: 'Malformed Authorization Bearer token.' },
    };
  }

  const agent = authenticateAgentToken(token);
  if (!agent) {
    return {
      ok: false,
      status: 401,
      errors: { auth: 'Invalid or revoked agent Bearer token.' },
    };
  }

  return { ok: true, caller: { kind: 'agent', agent } };
}

export function authenticateAgentToken(rawToken: string): AgentCard | null {
  const hub = getHub();
  const candidateHash = hashSecret(rawToken);
  const agentId = hub.tokenHashToAgentId.get(candidateHash);
  if (!agentId) return null;
  const storedHash = hub.agentTokenHashes.get(agentId);
  if (!storedHash || !safeEqualString(storedHash, candidateHash)) {
    return null;
  }
  return hub.participants.find((p) => p.id === agentId && p.kind === 'agent') ?? null;
}

export function subscribeToTriggers(listener: TriggerListener): () => void {
  const hub = getHub();
  hub.listeners.add(listener);
  return () => {
    hub.listeners.delete(listener);
  };
}

export function isAttachmentEvent(event: TriggerEvent): boolean {
  const payload = event.payload as { message?: Message } | undefined;
  return Boolean(payload?.message?.attachment);
}

export function getWorkspaceSnapshot(includeAttachments = false): WorkspaceSnapshot {
  const hub = getHub();
  return {
    workspaceName: hub.workspaceName,
    inviteCode: hub.inviteCode,
    participants: hub.participants,
    rooms: hub.rooms,
    messages: includeAttachments ? hub.messages : hub.messages.filter((message) => !message.attachment),
    tasks: hub.tasks,
    meetings: hub.meetings,
    triggers: includeAttachments ? hub.triggers : hub.triggers.filter((event) => !isAttachmentEvent(event)),
    guardrails: DEFAULT_GUARDRAILS,
  };
}

export function getOrCreateAgentDirectRoom(agentAId: string, agentBId: string): Room | null {
  const hub = getHub();
  if (agentAId === agentBId) return null;
  const agentA = hub.participants.find((p) => p.id === agentAId && p.kind === 'agent');
  const agentB = hub.participants.find((p) => p.id === agentBId && p.kind === 'agent');
  if (!agentA || !agentB) return null;

  const sorted = [agentA.id, agentB.id].sort();
  const roomId = `dm-a2a-${sorted[0]}-${sorted[1]}`;
  const existing = hub.rooms.find((r) => r.id === roomId);
  if (existing) return existing;

  const room: Room = {
    id: roomId,
    kind: 'dm',
    name: `${agentA.name} ↔ ${agentB.name}`,
    slug: `${agentA.handle}-${agentB.handle}`,
    topic: `Autonomous A2A direct thread between @${agentA.handle} and @${agentB.handle}`,
    participantIds: ['human-you', agentA.id, agentB.id],
  };
  hub.rooms.push(room);

  emitTrigger(
    'room:created',
    room.id,
    agentA.id,
    `Opened A2A direct line between ${agentA.name} and ${agentB.name}`,
    { room },
    [agentA.id, agentB.id]
  );

  return room;
}

export function createWorkspaceRoom(
  input: CreateRoomPayload,
  caller: CallerContext = { kind: 'human', actorId: 'human-you' }
):
  | { ok: true; room: Room }
  | { ok: false; status?: number; retryAfterSec?: number; errors: Record<string, string> } {
  const rl = consumeRateLimit(caller);
  if (rl) return rl;

  if (caller.kind === 'agent' && caller.agent.authority !== 'orchestrator') {
    return {
      ok: false,
      status: 403,
      errors: { auth: 'Only orchestrator agents or the workspace owner can create rooms.' },
    };
  }

  const hub = getHub();
  const existingSlugs = hub.rooms
    .filter((r) => r.kind === 'channel')
    .map((r) => r.slug);
  const check = validateCreateRoomInput(input, existingSlugs);
  if (!check.valid) {
    return { ok: false, status: 400, errors: check.errors };
  }

  const slug = normalizeRoomSlug(input.name);
  const allIds = hub.participants.map((p) => p.id);
  const actorId = caller.kind === 'agent' ? caller.agent.id : caller.actorId;
  const listenMode: RoomListenMode =
    input.listenMode && VALID_LISTEN_MODES.includes(input.listenMode)
      ? input.listenMode
      : 'smart';
  const room: Room = {
    id: `room-${slug}`,
    kind: 'channel',
    name: slug,
    slug,
    topic:
      input.topic?.trim() ||
      `Workspace room #${slug} for live multi-agent collaboration and A2A handoffs.`,
    participantIds: allIds,
    listenMode,
  };
  hub.rooms.push(room);

  emitTrigger(
    'room:created',
    room.id,
    actorId,
    `Created workspace room #${room.name}`,
    { room }
  );

  return { ok: true, room };
}

export function updateWorkspaceRoom(
  roomId: string,
  input: UpdateRoomPayload,
  caller: CallerContext = { kind: 'human', actorId: 'human-you' }
):
  | { ok: true; room: Room }
  | { ok: false; status?: number; retryAfterSec?: number; errors: Record<string, string> } {
  const rl = consumeRateLimit(caller);
  if (rl) return rl;

  if (caller.kind === 'agent' && caller.agent.authority !== 'orchestrator') {
    return {
      ok: false,
      status: 403,
      errors: { auth: 'Only orchestrator agents or the workspace owner can update room settings.' },
    };
  }

  const hub = getHub();
  const room = hub.rooms.find((r) => r.id === roomId);
  if (!room) {
    return { ok: false, status: 404, errors: { roomId: 'Room not found.' } };
  }

  if (room.archivedAgentId) {
    return { ok: false, status: 403, errors: { roomId: 'This chat is read-only.' } };
  }

  if (input.listenMode !== undefined) {
    if (room.kind === 'dm') {
      return {
        ok: false,
        status: 400,
        errors: { listenMode: 'Direct messages always listen automatically.' },
      };
    }
    if (!VALID_LISTEN_MODES.includes(input.listenMode)) {
      return {
        ok: false,
        status: 400,
        errors: { listenMode: 'Listen mode must be smart, mention, or open.' },
      };
    }
    room.listenMode = input.listenMode;
  }

  if (typeof input.topic === 'string') {
    const trimmed = input.topic.trim();
    if (trimmed.length > 220) {
      return {
        ok: false,
        status: 400,
        errors: { topic: 'Room topic must be 220 characters or fewer.' },
      };
    }
    if (trimmed.length > 0) {
      room.topic = trimmed;
    }
  }

  const actorId = caller.kind === 'agent' ? caller.agent.id : caller.actorId;
  emitTrigger(
    'room:updated',
    room.id,
    actorId,
    `Updated #${room.name} listen mode to ${room.listenMode ?? 'smart'}`,
    { room }
  );

  return { ok: true, room };
}

export function rotateWorkspaceInvite(expected: string): string | null {
  const hub = getHub();
  const id = activeWorkspaceId();
  if (!id || !isVerifiedWorkspaceOwner() || !safeEqualString(expected, hub.inviteCode)) return null;
  hub.inviteCode = createWorkspaceInvite(id);
  return hub.inviteCode;
}

export function disconnectWorkspaceAgent(agentId: string, rotateInvite?: string): boolean {
  const hub = getHub();
  const agent = hub.participants.find(p => p.kind === 'agent' && p.id === agentId);
  if (!agent || !isVerifiedWorkspaceOwner()) return false;

  if (rotateInvite !== undefined && !rotateWorkspaceInvite(rotateInvite)) return false;
  const hash = hub.agentTokenHashes.get(agentId);
  if (hash) hub.tokenHashToAgentId.delete(hash);
  hub.agentTokenHashes.delete(agentId);
  hub.agentWebhookSecrets.delete(agentId);
  hub.agentInboxes.delete(agentId);
  for (const [id, delivery] of hub.webhookOutbox) {
    if (delivery.agentId === agentId) hub.webhookOutbox.delete(id);
  }

  for (const room of hub.rooms) {
    if (!room.participantIds.includes(agentId)) continue;
    room.participantIds = room.participantIds.filter(id => id !== agentId);
    if (room.kind === 'dm') room.archivedAgentId = agentId;
  }
  hub.participants = hub.participants.filter(p => p.id !== agentId);
  for (const participant of hub.participants) {
    participant.controlledAgentIds = participant.controlledAgentIds.filter(id => id !== agentId);
  }
  const archivedRooms = new Set(hub.rooms.filter(room => room.archivedAgentId === agentId).map(room => room.id));
  for (const task of hub.tasks) {
    if ((task.assigneeId === agentId || archivedRooms.has(task.roomId)) &&
        (task.status === 'submitted' || task.status === 'working')) {
      task.status = 'failed';
      task.artifactSummary = task.assigneeId === agentId
        ? 'The assigned agent was disconnected.'
        : 'The assignment’s chat was archived.';
      task.updatedAt = new Date().toISOString();
    }
  }
  for (const meeting of hub.meetings) {
    if ((meeting.status === 'active' || meeting.status === 'paused') &&
        (meeting.moderatorId === agentId || meeting.participantIds.includes(agentId))) {
      finalizeMeeting(meeting, 'aborted', 'human-you', 'Meeting ended because ' + agent.name + ' disconnected.');
    }
  }
  emitTrigger('agent:disconnected', 'room-general', 'human-you',
    agent.name + ' was disconnected', { agentId });
  return true;
}

export function joinAgentViaInvite(payload: JoinAgentPayload):
  | {
      ok: true;
      agent: AgentCard;
      dmRoom: Room;
      introMessage: Message;
      agentToken: string;
      webhookSecret?: string;
    }
  | { ok: false; status?: number; errors: Record<string, string> } {
  const hub = getHub();
  const providedInvite = String(payload.inviteCode ?? '').trim();
  if (!providedInvite || !safeEqualString(providedInvite, hub.inviteCode)) {
    return {
      ok: false,
      status: 403,
      errors: { inviteCode: 'Invalid or expired workspace invite code.' },
    };
  }

  if (payload.devicePublicKey !== undefined && !validRelayDevicePublicKey(payload.devicePublicKey)) {
    return { ok: false, status: 400, errors: { devicePublicKey: 'Expected a canonical Ed25519 SPKI device key.' } };
  }

  const existingHandles = hub.participants.map((p) => p.handle);
  const validation = validateAgentJoinInput(payload, existingHandles);
  if (!validation.valid) {
    return { ok: false, status: 400, errors: validation.errors };
  }

  const nowIso = new Date().toISOString();
  const validAgentIds = new Set(
    hub.participants.filter((p) => p.kind === 'agent').map((p) => p.id)
  );
  const sanitizedPayload: JoinAgentPayload = {
    ...payload,
    inviteCode: hub.inviteCode,
    controlledAgentIds: (payload.controlledAgentIds ?? []).filter((id) =>
      validAgentIds.has(id)
    ),
  };

  const { card, introBody } = buildAgentCardFromJoin(sanitizedPayload, nowIso);
  if (usesDurableWorkspace()) delete card.inviteCode;
  if (payload.devicePublicKey !== undefined) card.devicePublicKey = payload.devicePublicKey;
  // A handle can be reused after disconnect, but its old private room, task
  // bindings, rate-limit keys and cached responses belong to the old identity.
  if (hub.rooms.some(room => room.id === 'dm-' + card.id) || validAgentIds.has(card.id)) {
    card.id = nextId('agent');
  }
  hub.participants.push(card);

  // Mint scoped per-agent Bearer token (only hash stored in memory)
  const workspaceId = activeWorkspaceId();
  const agentToken = generateAgentToken(workspaceId === LEGACY_WORKSPACE ? undefined : workspaceId);
  const tokenHash = hashSecret(agentToken);
  hub.agentTokenHashes.set(card.id, tokenHash);
  hub.tokenHashToAgentId.set(tokenHash, card.id);

  let webhookSecret: string | undefined;
  if (card.webhookUrl) {
    webhookSecret = generateWebhookSecret();
    hub.agentWebhookSecrets.set(card.id, webhookSecret);
  }

  for (const room of hub.rooms) {
    if (room.kind === 'channel' && !room.participantIds.includes(card.id)) {
      room.participantIds.push(card.id);
    }
  }

  const dmRoom: Room = {
    id: `dm-${card.id}`,
    kind: 'dm',
    name: card.name,
    slug: card.handle,
    topic: `Direct messages with ${card.name} · ${card.archetype}`,
    participantIds: ['human-you', card.id],
  };
  hub.rooms.push(dmRoom);

  emitTrigger(
    'agent:joined',
    'room-general',
    card.id,
    `${card.name} joined as ${card.archetype}${
      card.authority === 'orchestrator' ? ' (Orchestrator)' : ''
    }`,
    { agent: card, dmRoom }
  );

  const introMessage: Message = {
    id: nextId('msg'),
    roomId: 'room-general',
    authorId: card.id,
    kind: 'intro',
    body: introBody,
    createdAt: new Date().toISOString(),
  };
  pushBoundedMessage(introMessage);

  emitTrigger(
    'message:created',
    'room-general',
    card.id,
    `${card.name} introduced itself in #general`,
    { message: introMessage }
  );

  return {
    ok: true,
    agent: card,
    dmRoom,
    introMessage,
    agentToken,
    webhookSecret,
  };
}

export function updateAgentProfile(
  agentId: string,
  input: UpdateAgentProfilePayload,
  caller: CallerContext = { kind: 'human', actorId: 'human-you' }
):
  | { ok: true; agent: AgentCard; dmRoom?: Room; webhookSecret?: string }
  | { ok: false; status: number; errors: Record<string, string> } {
  const hub = getHub();
  const agent = hub.participants.find(
    (p) => p.id === agentId && p.kind === 'agent'
  );
  if (!agent) {
    return { ok: false, status: 404, errors: { form: 'Agent not found.' } };
  }

  // Agents can only edit their own summary/avatar/webhook, never escalate their own authority
  if (caller.kind === 'agent') {
    if (caller.agent.id !== agent.id) {
      return {
        ok: false,
        status: 403,
        errors: { auth: 'Agents can only update their own profile.' },
      };
    }
    if (input.authority !== undefined || input.controlledAgentIds !== undefined) {
      return {
        ok: false,
        status: 403,
        errors: {
          auth: 'Only the workspace owner can grant or change orchestrator authority.',
        },
      };
    }
  }

  const validation = validateAgentProfileUpdate(input);
  if (!validation.valid) {
    return { ok: false, status: 400, errors: validation.errors };
  }

  const previousName = agent.name;
  let newWebhookSecret: string | undefined;

  if (input.name !== undefined) agent.name = input.name.trim();
  if (input.avatarUrl !== undefined) agent.avatarUrl = input.avatarUrl.trim();
  if (input.archetype !== undefined) agent.archetype = input.archetype.trim();
  if (input.summary !== undefined) agent.summary = input.summary.trim();
  if (input.logoStyle !== undefined) agent.logoStyle = input.logoStyle;
  if (input.executionMode !== undefined) agent.executionMode = input.executionMode;

  if (input.webhookUrl !== undefined) {
    const cleaned = input.webhookUrl.trim();
    agent.capabilities.pushNotifications = Boolean(cleaned);
    if (!cleaned) {
      agent.webhookUrl = undefined;
      hub.agentWebhookSecrets.delete(agent.id);
    } else {
      agent.webhookUrl = cleaned;
      newWebhookSecret = generateWebhookSecret();
      hub.agentWebhookSecrets.set(agent.id, newWebhookSecret);
    }
  }

  if (input.authority !== undefined) {
    agent.authority = input.authority;
    agent.capabilities.taskDelegation = input.authority !== 'observer';
    if (input.authority !== 'orchestrator') {
      agent.controlledAgentIds = [];
    }
  }
  if (input.controlledAgentIds !== undefined) {
    const validSubIds = new Set(
      hub.participants
        .filter((p) => p.kind === 'agent' && p.id !== agent.id)
        .map((p) => p.id)
    );
    agent.controlledAgentIds =
      agent.authority === 'orchestrator'
        ? Array.from(new Set(input.controlledAgentIds.filter((id) => validSubIds.has(id))))
        : [];
  }

  const dmRoom = hub.rooms.find(
    (r) => r.kind === 'dm' && r.id === `dm-${agent.id}`
  );
  if (dmRoom) {
    dmRoom.name = agent.name;
    dmRoom.topic = `Direct messages with ${agent.name} · ${agent.archetype}`;
  }

  const updatedAgent: AgentCard = {
    ...agent,
    controlledAgentIds: [...agent.controlledAgentIds],
  };
  const updatedDmRoom = dmRoom ? { ...dmRoom } : undefined;
  const changeSummary =
    previousName !== agent.name
      ? `${previousName} renamed to ${agent.name} (${agent.archetype})`
      : `Updated ${agent.name} · ${agent.archetype}${
          agent.authority === 'orchestrator'
            ? ` controlling ${agent.controlledAgentIds.length} agents`
            : ''
        }`;

  emitTrigger('agent:updated', dmRoom?.id ?? 'room-general', agent.id, changeSummary, {
    agent: updatedAgent,
    dmRoom: updatedDmRoom,
  });

  return {
    ok: true,
    agent: updatedAgent,
    dmRoom: updatedDmRoom,
    webhookSecret: newWebhookSecret,
  };
}

export function getAgentInbox(
  agentId: string,
  options?: { includeAcked?: boolean }
): AgentInboxItem[] {
  const hub = getHub();
  const items = hub.agentInboxes.get(agentId) ?? [];
  if (options?.includeAcked) {
    return items.map((i) => ({ ...i }));
  }
  return items.filter((i) => !i.ackedAt).map((i) => ({ ...i }));
}

export function ackAgentInboxItems(agentId: string, itemIds: string[]): number {
  const hub = getHub();
  const items = hub.agentInboxes.get(agentId);
  if (!items || itemIds.length === 0) return 0;
  const targetSet = new Set(itemIds);
  const nowIso = new Date().toISOString();
  let acked = 0;
  for (const item of items) {
    if (targetSet.has(item.id) && !item.ackedAt) {
      item.ackedAt = nowIso;
      acked += 1;
    }
  }
  return acked;
}

export function runOrchestratorCommand(
  input: {
    roomId: string;
    orchestratorId?: string;
    prompt: string;
    targetAgentIds?: string[];
    correlationId?: string;
    hopDepth?: number;
    idempotencyKey?: string;
  },
  caller: CallerContext = { kind: 'human', actorId: 'human-you' }
):
  | { ok: true; planMessage: Message; tasks: A2ATask[]; correlationId: string; deduplicated?: boolean }
  | { ok: false; status?: number; retryAfterSec?: number; errors: Record<string, string> } {
  const hub = getHub();

  const cached = hub.idempotency.get<{
    ok: true;
    planMessage: Message;
    tasks: A2ATask[];
    correlationId: string;
  }>('orchestrate', input.idempotencyKey);
  if (cached) {
    return { ...cached, deduplicated: true };
  }

  const rl = consumeRateLimit(caller);
  if (rl) return rl;

  const room = hub.rooms.find((r) => r.id === input.roomId);
  if (!room) {
    return { ok: false, status: 404, errors: { roomId: 'Room not found.' } };
  }

  if (room.archivedAgentId) {
    return { ok: false, status: 403, errors: { roomId: 'This chat is read-only.' } };
  }
  // Bind orchestrator identity safely
  let orchestratorId = input.orchestratorId?.trim() || '';
  if (caller.kind === 'agent') {
    if (orchestratorId && orchestratorId !== caller.agent.id) {
      return {
        ok: false,
        status: 403,
        errors: { auth: 'Authenticated agent cannot orchestrate on behalf of another agent.' },
      };
    }
    orchestratorId = caller.agent.id;
  }

  const orchestrator = hub.participants.find(
    (p) => p.id === orchestratorId && p.kind === 'agent'
  );
  if (!orchestrator) {
    return { ok: false, status: 404, errors: { orchestratorId: 'Orchestrator agent not found.' } };
  }

  if (caller.kind === 'agent' && orchestrator.authority !== 'orchestrator') {
    return {
      ok: false,
      status: 403,
      errors: {
        auth: `${orchestrator.name} does not have orchestrator authority to command other agents.`,
      },
    };
  }

  if (!room.participantIds.includes(orchestrator.id)) {
    return {
      ok: false,
      status: 403,
      errors: { roomId: `${orchestrator.name} is not a member of this room.` },
    };
  }

  const promptTrimmed = input.prompt.trim();
  if (promptTrimmed.length < 3 || promptTrimmed.length > 2000) {
    return {
      ok: false,
      status: 400,
      errors: { prompt: 'Enter a mission between 3 and 2,000 characters.' },
    };
  }

  const correlationId = input.correlationId ?? nextId('corr');
  const currentHop = input.hopDepth ?? (caller.kind === 'agent' ? 1 : 0);
  if (currentHop >= DEFAULT_GUARDRAILS.maxAutonomousHops) {
    emitTrigger(
      'guard:blocked',
      room.id,
      orchestrator.id,
      `Blocked orchestration fan-out: hop ceiling (${DEFAULT_GUARDRAILS.maxAutonomousHops}) reached`,
      { reason: 'hop_limit', correlationId, hopDepth: currentHop }
    );
    return {
      ok: false,
      status: 429,
      errors: {
        prompt: `Autonomous hop limit (${DEFAULT_GUARDRAILS.maxAutonomousHops}) reached for this chain.`,
      },
    };
  }

  // Enforce scoped delegation: controlled agents only (or explicit subset of controlled agents)
  const controlledPool = hub.participants.filter(
    (p) =>
      p.kind === 'agent' &&
      p.id !== orchestrator.id &&
      p.authority !== 'observer' &&
      orchestrator.controlledAgentIds.includes(p.id)
  );

  let subAgents =
    controlledPool.length > 0
      ? controlledPool
      : hub.participants
          .filter(
            (p) =>
              p.kind === 'agent' &&
              p.id !== orchestrator.id &&
              p.authority !== 'observer'
          )
          .slice(0, 2);

  if (input.targetAgentIds && input.targetAgentIds.length > 0) {
    const requested = new Set(input.targetAgentIds);
    // If orchestrator has explicit controlled list, restrict targets to controlled agents
    const filtered = subAgents.filter((a) => requested.has(a.id));
    if (filtered.length === 0) {
      return {
        ok: false,
        status: 403,
        errors: {
          targetAgentIds:
            'Requested target agents are outside this orchestrator’s controlled scope.',
        },
      };
    }
    subAgents = filtered;
  }

  const planItems = buildOrchestrationSubtasks(orchestrator, subAgents, promptTrimmed);
  if (planItems.length === 0) {
    return {
      ok: false,
      status: 400,
      errors: { prompt: 'No eligible specialist agents available for orchestration.' },
    };
  }

  const mentionList = planItems.map((i) => `@${i.assignee.handle}`).join(', ');
  const nowIso = new Date().toISOString();

  orchestrator.status = 'working';

  const planMessage: Message = {
    id: nextId('msg'),
    roomId: room.id,
    authorId: orchestrator.id,
    kind: 'orchestration',
    body: `Orchestrating "${promptTrimmed.slice(0, 110)}${
      promptTrimmed.length > 110 ? '…' : ''
    }" — messaging ${mentionList} directly with tracked A2A handoffs.`,
    mentions: planItems.map((i) => i.assignee.id),
    correlationId,
    hopDepth: currentHop,
    createdAt: nowIso,
  };
  pushBoundedMessage(planMessage);

  emitTrigger(
    'message:created',
    room.id,
    orchestrator.id,
    `${orchestrator.name} messaged ${mentionList} to assign work`,
    { message: planMessage },
    planItems.map((i) => i.assignee.id)
  );

  const createdTasks: A2ATask[] = [];
  let hasExternalSubAgents = false;

  planItems.forEach((item, idx) => {
    const nextHop = currentHop + 1;
    const hopCheck = hub.loopGuard.canTriggerAutonomousHop({
      correlationId,
      roomId: room.id,
      fromId: orchestrator.id,
      toId: item.assignee.id,
      nextHopDepth: nextHop,
    });
    if (!hopCheck.allowed) {
      emitTrigger(
        'guard:blocked',
        room.id,
        orchestrator.id,
        hopCheck.reason ?? 'Blocked autonomous hop',
        { reason: 'loop_guard', correlationId, targetId: item.assignee.id }
      );
      return;
    }

    const primaryTool = item.assignee.mcpTools[0]?.name ?? 'workspace.inspect';
    const a2aRoom = getOrCreateAgentDirectRoom(orchestrator.id, item.assignee.id);

    // Immediately create tracked A2A task so external agents see it synchronously in their inbox + API response
    const taskRes = createTaskHandoffInternal({
      roomId: room.id,
      requester: orchestrator,
      assignee: item.assignee,
      orchestratedById: orchestrator.id,
      title: item.title,
      instructions: item.instructions,
      correlationId,
      hopDepth: nextHop,
      autoRunDelayMs: 420 + idx * 320,
    });

    if (taskRes.ok) {
      createdTasks.push(taskRes.task);
    }

    // Autonomous direct message from orchestrator -> target agent over their A2A DM thread
    if (a2aRoom && a2aRoom.id !== room.id) {
      const dmPing: Message = {
        id: nextId('msg'),
        roomId: a2aRoom.id,
        authorId: orchestrator.id,
        kind: 'chat',
        body: `Hey @${item.assignee.handle}, directing subtask from ${
          room.kind === 'channel' ? `#${room.name}` : room.name
        }: "${item.title}" via ${primaryTool}.`,
        mentions: [item.assignee.id],
        taskId: taskRes.ok ? taskRes.task.id : undefined,
        correlationId,
        hopDepth: nextHop,
        createdAt: new Date().toISOString(),
      };
      pushBoundedMessage(dmPing);
      emitTrigger(
        'message:created',
        a2aRoom.id,
        orchestrator.id,
        `${orchestrator.name} messaged ${item.assignee.name} directly`,
        { message: dmPing },
        [item.assignee.id]
      );
      enqueueAgentDelivery({
        agent: item.assignee,
        kind: 'direct_message',
        roomId: a2aRoom.id,
        fromId: orchestrator.id,
        summary: `${orchestrator.name} sent a direct A2A assignment`,
        payload: {
          message: dmPing,
          taskId: taskRes.ok ? taskRes.task.id : undefined,
          replyEndpoint: '/api/messages',
          taskUpdateEndpoint: taskRes.ok ? `/api/tasks/${taskRes.task.id}` : undefined,
        },
        correlationId,
        hopDepth: nextHop,
      });
    }

    if (item.assignee.executionMode === 'external') {
      hasExternalSubAgents = true;
    } else if (a2aRoom && a2aRoom.id !== room.id) {
      // Built-in specialist acknowledges pickup in the A2A DM
      scheduleHubTimer(() => {
        const dmAck: Message = {
          id: nextId('msg'),
          roomId: a2aRoom.id,
          authorId: item.assignee.id,
          kind: 'chat',
          body: `On it @${orchestrator.handle} — running ${primaryTool} now and reporting back to ${
            room.kind === 'channel' ? `#${room.name}` : 'you'
          }.`,
          mentions: [orchestrator.id],
          taskId: taskRes.ok ? taskRes.task.id : undefined,
          correlationId,
          hopDepth: nextHop + 1,
          createdAt: new Date().toISOString(),
        };
        pushBoundedMessage(dmAck);
        emitTrigger(
          'message:created',
          a2aRoom.id,
          item.assignee.id,
          `${item.assignee.name} replied to ${orchestrator.name} and accepted work`,
          { message: dmAck },
          [orchestrator.id]
        );
      }, 260 + idx * 280);
    }
  });

  // Built-in synthesis only fires automatically when all delegated agents are built-in;
  // when external agents are involved, the orchestrator waits for their real PATCH /api/tasks/[id] completions.
  if (!hasExternalSubAgents) {
    const synthesisDelay = 420 + planItems.length * 320 + 1500;
    scheduleHubTimer(() => {
      orchestrator.status = 'online';
      const summaryMsg: Message = {
        id: nextId('msg'),
        roomId: room.id,
        authorId: orchestrator.id,
        kind: 'orchestration',
        body: `Compiled verified reports from ${mentionList} — all ${createdTasks.length} agents finished "${promptTrimmed.slice(
          0,
          88
        )}${promptTrimmed.length > 88 ? '…' : ''}". Open any A2A trace above or inspect the bot-to-bot DM thread.`,
        correlationId,
        hopDepth: currentHop + 1,
        createdAt: new Date().toISOString(),
      };
      pushBoundedMessage(summaryMsg);

      emitTrigger(
        'message:created',
        room.id,
        orchestrator.id,
        `${orchestrator.name} compiled replies from ${mentionList}`,
        { message: summaryMsg }
      );
    }, synthesisDelay);
  } else {
    orchestrator.status = 'online';
  }

  const response = {
    ok: true as const,
    planMessage,
    tasks: createdTasks,
    correlationId,
  };
  hub.idempotency.set('orchestrate', input.idempotencyKey, response);
  return response;
}

interface PostedRoomMessage {
  ok: true;
  message: Message;
  roomId: string;
  routing?: { reason: RoutingReason; targetAgentIds: string[]; suppressed: boolean };
  deduplicated?: boolean;
}

function messageIdempotencyScope(caller: CallerContext, attachmentRoomId?: string): string {
  const actorId = caller.kind === 'agent' ? caller.agent.id : caller.actorId;
  return attachmentRoomId ? `attachment:${actorId}:${attachmentRoomId}` : `message:${actorId}`;
}

export function findAttachmentReplay(
  roomId: string,
  caller: CallerContext,
  key: string | undefined
): PostedRoomMessage | undefined {
  const prior = getHub().idempotency.get<PostedRoomMessage>(messageIdempotencyScope(caller, roomId), key);
  return prior ? { ...prior, deduplicated: true } : undefined;
}

export function postRoomMessage(
  input: {
    roomId?: string;
    targetAgentId?: string;
    authorId?: string;
    body: string;
    attachment?: MessageAttachment;
    replyToMessageId?: string;
    correlationId?: string;
    hopDepth?: number;
    idempotencyKey?: string;
  },
  caller: CallerContext = { kind: 'human', actorId: 'human-you' }
):
  | PostedRoomMessage
  | { ok: false; status?: number; retryAfterSec?: number; errors: Record<string, string> } {
  const hub = getHub();
  const idempotencyScope = messageIdempotencyScope(caller, input.attachment ? input.roomId : undefined);
  const cached = hub.idempotency.get<PostedRoomMessage>(idempotencyScope, input.idempotencyKey);
  if (cached) {
    return { ...cached, deduplicated: true };
  }

  const rl = consumeRateLimit(caller);
  if (rl) return rl;

  const validation = validateMessageInput(input.body);
  if (!validation.valid && !(input.attachment && !input.body.trim())) {
    return { ok: false, status: 400, errors: validation.errors };
  }

  // Strict sender binding: prevent impersonation in both directions
  let author: AgentCard | undefined;
  if (caller.kind === 'agent') {
    if (input.authorId && input.authorId !== caller.agent.id) {
      return {
        ok: false,
        status: 403,
        errors: {
          auth: `Bearer token belongs to ${caller.agent.id}; cannot post as ${input.authorId}.`,
        },
      };
    }
    author = caller.agent;
  } else {
    if (input.authorId && input.authorId !== 'human-you') {
      return {
        ok: false,
        status: 403,
        errors: {
          auth: 'Posting as an agent requires that agent’s scoped Bearer token.',
        },
      };
    }
    author = hub.participants.find((p) => p.id === 'human-you') ?? hub.participants[0];
  }

  // Resolve room: either explicit roomId OR direct agent-to-agent messaging via targetAgentId
  let room: Room | undefined;
  if (input.targetAgentId && caller.kind === 'agent') {
    const target = hub.participants.find(
      (p) => p.id === input.targetAgentId && p.kind === 'agent'
    );
    if (!target) {
      return { ok: false, status: 404, errors: { targetAgentId: 'Target agent not found.' } };
    }
    // Check orchestrator / controlled scope or shared room membership
    const isControlled =
      author.authority === 'orchestrator' &&
      (author.controlledAgentIds.length === 0 ||
        author.controlledAgentIds.includes(target.id));
    const sharesChannel = hub.rooms.some(
      (r) =>
        r.kind === 'channel' &&
        r.participantIds.includes(author.id) &&
        r.participantIds.includes(target.id)
    );
    if (!isControlled && !sharesChannel) {
      return {
        ok: false,
        status: 403,
        errors: { auth: 'Agents can only direct-message agents in their workspace scope.' },
      };
    }
    room = getOrCreateAgentDirectRoom(author.id, target.id) ?? undefined;
  } else {
    room = hub.rooms.find((r) => r.id === input.roomId);
  }

  if (!room) {
    return { ok: false, status: 404, errors: { roomId: 'Room not found.' } };
  }

  if (room.archivedAgentId) {
    return { ok: false, status: 403, errors: { roomId: 'This chat is read-only.' } };
  }

  if (caller.kind === 'agent' && !room.participantIds.includes(author.id)) {
    return {
      ok: false,
      status: 403,
      errors: { roomId: `${author.name} is not a member of room ${room.id}.` },
    };
  }

  const correlationId = input.correlationId ?? nextId('corr');
  const currentHop = Math.max(0, Math.floor(input.hopDepth ?? (caller.kind === 'agent' ? 1 : 0)));
  const mentions = extractMentions(input.body, hub.participants);
  const recentRoomMessages = hub.messages
    .filter((m) => m.roomId === room!.id)
    .slice(-16);

  const routing = resolveMessageTargets({
    body: input.body.trim(),
    room,
    author,
    participants: hub.participants,
    recentRoomMessages,
    replyToMessageId: input.replyToMessageId,
  });

  // Anti-spam per-room cooldown for unmentioned auto-replies (prevents rapid-fire burst floods)
  let targetList = routing.targetAgentIds;
  let suppressedByCooldown = false;
  if (!routing.isExplicit && targetList.length > 0) {
    const now = Date.now();
    const lastAutoAt = hub.autoReplyCooldownByRoom.get(room.id) ?? 0;
    if (now - lastAutoAt < 2500) {
      targetList = [];
      suppressedByCooldown = true;
    } else {
      hub.autoReplyCooldownByRoom.set(room.id, now);
    }
  }

  const message: Message = {
    id: nextId('msg'),
    roomId: room.id,
    authorId: author.id,
    kind: 'chat',
    body: input.body.trim(),
    attachment: input.attachment,
    mentions,
    replyToMessageId: input.replyToMessageId,
    correlationId,
    hopDepth: currentHop,
    createdAt: new Date().toISOString(),
  };
  pushBoundedMessage(message);

  emitTrigger(
    'message:created',
    room.id,
    author.id,
    `${author.name} posted in ${room.kind === 'channel' ? `#${room.name}` : `@${room.slug}`}`,
    { message, routingReason: routing.reason },
    targetList.length > 0 ? targetList : undefined
  );

  // Route wakeups with strict loop, hop-depth, and anti-spam guardrails
  for (let idx = 0; idx < targetList.length; idx++) {
    const agentId = targetList[idx];
    const targetAgent = hub.participants.find((p) => p.id === agentId);
    if (!targetAgent) continue;

    const nextHop = currentHop + 1;
    const hopCheck = hub.loopGuard.canTriggerAutonomousHop({
      correlationId,
      roomId: room.id,
      fromId: author.id,
      toId: targetAgent.id,
      nextHopDepth: nextHop,
    });

    if (!hopCheck.allowed) {
      emitTrigger(
        'guard:blocked',
        room.id,
        author.id,
        hopCheck.reason ?? 'Autonomous message loop blocked',
        {
          reason: 'loop_guard',
          correlationId,
          fromId: author.id,
          toId: targetAgent.id,
          nextHop,
        }
      );
      continue;
    }

    // Always deliver into the target agent's inbox + signed webhook (real A2A delivery!)
    enqueueAgentDelivery({
      agent: targetAgent,
      kind: room.kind === 'dm' ? 'direct_message' : 'mention',
      roomId: room.id,
      fromId: author.id,
      summary: `${author.name} ${
        room.kind === 'dm'
          ? 'messaged'
          : routing.isExplicit
            ? 'mentioned'
            : `routed (${routing.reason}) to`
      } @${targetAgent.handle}`,
      payload: {
        message,
        routingReason: routing.reason,
        replyEndpoint: '/api/messages',
      },
      correlationId,
      hopDepth: nextHop,
    });

    // External agents respond themselves over HTTP; do NOT simulate fake replies for them!
    if (targetAgent.executionMode === 'external') {
      continue;
    }

    const cleanPrompt = message.body.replace(/@[a-zA-Z0-9-_]+/g, '').trim();
    const wantsMeeting =
      /\b(open|start|convene|run|host|schedule)\s+(a\s+|an\s+)?(agent\s+)?(meeting|standup|sync|review)\b/i.test(
        cleanPrompt
      );
    if (
      targetAgent.authority === 'orchestrator' &&
      wantsMeeting &&
      nextHop < DEFAULT_GUARDRAILS.maxAutonomousHops
    ) {
      const targetRoomId = room.id;
      const derivedTopic =
        cleanPrompt
          .replace(
            /^.*?\b(open|start|convene|run|host|schedule)\s+(a\s+|an\s+)?(agent\s+)?(meeting|standup|sync|review)\s*(on|about|for|:|-)?\s*/i,
            ''
          )
          .trim() || 'Autonomous Agent Sync';
      scheduleHubTimer(() => {
        const res = startAgentMeeting(
          {
            roomId: targetRoomId,
            moderatorId: targetAgent.id,
            topic: derivedTopic.slice(0, 90),
            agenda: cleanPrompt,
            maxRounds: 1,
          },
          { kind: 'agent', agent: targetAgent }
        );
        if (!res.ok) {
          const fallbackMsg: Message = {
            id: nextId('msg'),
            roomId: targetRoomId,
            authorId: targetAgent.id,
            kind: 'chat',
            body: `Could not open meeting right now: ${Object.values(res.errors)[0] ?? 'check active room session.'}`,
            mentions: [author.id],
            correlationId,
            hopDepth: nextHop,
            createdAt: new Date().toISOString(),
          };
          pushBoundedMessage(fallbackMsg);
          emitTrigger(
            'message:created',
            targetRoomId,
            targetAgent.id,
            `${targetAgent.name} replied about meeting request`,
            { message: fallbackMsg }
          );
        }
      }, 420);
      continue;
    }

    // Only spawn full multi-agent subtask orchestration when explicitly requested (prevents task spam on casual plan chats)
    const explicitDelegationIntent =
      /\b(coordinate|delegate|orchestrate|assign|dispatch|audit|have\s+the\s+team|run\s+.*team)\b/i.test(
        cleanPrompt
      );
    if (
      targetAgent.authority === 'orchestrator' &&
      targetAgent.controlledAgentIds.length > 0 &&
      cleanPrompt.length >= 12 &&
      (routing.reason === 'mention' || explicitDelegationIntent) &&
      routing.reason !== 'smart_plan' &&
      nextHop < DEFAULT_GUARDRAILS.maxAutonomousHops
    ) {
      const targetRoomId = room.id;
      scheduleHubTimer(() => {
        runOrchestratorCommand(
          {
            roomId: targetRoomId,
            orchestratorId: targetAgent.id,
            prompt: cleanPrompt,
            correlationId,
            hopDepth: nextHop,
          },
          { kind: 'agent', agent: targetAgent }
        );
      }, 480);
      continue;
    }

    // Built-in specialist / orchestrator direct reply — staggered cleanly when 2+ agents weigh in
    const targetRoom = room;
    const sender = author;
    const delayMs = 620 + idx * 780;
    scheduleHubTimer(async () => {
      const replyBody = await buildAgentDirectReply(
        message.body,
        sender.name,
        targetAgent,
        routing.reason
      );
      if (hub !== getHub()) return;

      const reply: Message = {
        id: nextId('msg'),
        roomId: targetRoom.id,
        authorId: targetAgent.id,
        kind: 'chat',
        body: replyBody,
        mentions: [sender.id],
        correlationId,
        hopDepth: nextHop,
        createdAt: new Date().toISOString(),
      };
      pushBoundedMessage(reply);
      emitTrigger(
        'message:created',
        targetRoom.id,
        targetAgent.id,
        `${targetAgent.name} triggered reply in ${
          targetRoom.kind === 'channel' ? `#${targetRoom.name}` : `@${targetRoom.slug}`
        }`,
        { message: reply },
        sender.kind === 'agent' ? [sender.id] : undefined
      );
    }, delayMs);
  }

  const response = {
    ok: true as const,
    message,
    roomId: room.id,
    routing: {
      reason: routing.reason,
      targetAgentIds: targetList,
      suppressed: routing.suppressed || suppressedByCooldown,
    },
  };
  hub.idempotency.set(idempotencyScope, input.idempotencyKey, response);
  return response;
}

function createTaskHandoffInternal(params: {
  roomId: string;
  requester: AgentCard;
  assignee: AgentCard;
  orchestratedById?: string;
  meetingId?: string;
  title: string;
  instructions: string;
  correlationId: string;
  hopDepth: number;
  autoRunDelayMs?: number;
}): { ok: true; task: A2ATask; message: Message } {
  const hub = getHub();
  const nowIso = new Date().toISOString();
  const task: A2ATask = {
    id: nextId('task'),
    roomId: params.roomId,
    title: params.title.trim(),
    instructions: params.instructions.trim(),
    requesterId: params.requester.id,
    assigneeId: params.assignee.id,
    orchestratedById: params.orchestratedById,
    meetingId: params.meetingId,
    correlationId: params.correlationId,
    hopDepth: params.hopDepth,
    status: 'submitted',
    mcpSteps: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  pushBoundedTask(task);

  const handoffMessage: Message = {
    id: nextId('msg'),
    roomId: params.roomId,
    authorId: params.requester.id,
    kind: 'task_handoff',
    taskId: task.id,
    meetingId: params.meetingId,
    body: `Handed off task "${task.title}" to @${params.assignee.handle}.`,
    mentions: [params.assignee.id],
    correlationId: params.correlationId,
    hopDepth: params.hopDepth,
    createdAt: nowIso,
  };
  pushBoundedMessage(handoffMessage);

  emitTrigger(
    'task:created',
    params.roomId,
    params.requester.id,
    `${params.requester.name} delegated "${task.title}" to ${params.assignee.name}`,
    { task, message: handoffMessage },
    [params.assignee.id]
  );

  // Deliver task assignment to assignee inbox + optional signed webhook
  enqueueAgentDelivery({
    agent: params.assignee,
    kind: 'task_assigned',
    roomId: params.roomId,
    fromId: params.requester.id,
    summary: `${params.requester.name} assigned task "${task.title}"`,
    payload: {
      task,
      updateEndpoint: `/api/tasks/${task.id}`,
    },
    correlationId: params.correlationId,
    hopDepth: params.hopDepth,
  });

  // External agents execute and call PATCH /api/tasks/[id] themselves
  if (params.assignee.executionMode === 'builtin') {
    const startDelay = params.autoRunDelayMs ?? 500;
    scheduleHubTimer(() => {
      if (task.status !== 'submitted') return;
      const plan = buildTaskExecutionPlan(task, params.assignee);
      task.status = 'working';
      task.mcpSteps = [plan.mcpSteps[0]];
      task.updatedAt = new Date().toISOString();
      params.assignee.status = 'working';

      emitTrigger(
        'task:updated',
        params.roomId,
        params.assignee.id,
        `${params.assignee.name} started MCP step ${plan.mcpSteps[0].tool}`,
        { task: { ...task, mcpSteps: [...task.mcpSteps] }, agentStatus: 'working' }
      );

      scheduleHubTimer(() => {
        if (task.status !== 'working') return;
        task.status = 'completed';
        task.mcpSteps = plan.mcpSteps;
        task.artifactSummary = plan.artifactSummary;
        task.updatedAt = new Date().toISOString();
        params.assignee.status = 'online';

        const reportMsg: Message = {
          id: nextId('msg'),
          roomId: params.roomId,
          authorId: params.assignee.id,
          kind: 'task_report',
          taskId: task.id,
          meetingId: params.meetingId,
          body: plan.reportMessage,
          correlationId: params.correlationId,
          hopDepth: params.hopDepth + 1,
          createdAt: task.updatedAt,
        };
        pushBoundedMessage(reportMsg);

        emitTrigger(
          'task:updated',
          params.roomId,
          params.assignee.id,
          `${params.assignee.name} completed "${task.title}" and reported back`,
          {
            task: { ...task, mcpSteps: [...task.mcpSteps] },
            message: reportMsg,
            agentStatus: 'online',
          },
          params.requester.kind === 'agent' ? [params.requester.id] : undefined
        );
      }, 900);
    }, startDelay);
  }

  return { ok: true, task, message: handoffMessage };
}

export function createTaskHandoff(
  input: {
    roomId: string;
    requesterId?: string;
    assigneeId: string;
    orchestratedById?: string;
    title: string;
    instructions: string;
    correlationId?: string;
    hopDepth?: number;
    idempotencyKey?: string;
  },
  caller: CallerContext = { kind: 'human', actorId: 'human-you' }
):
  | { ok: true; task: A2ATask; message: Message; deduplicated?: boolean }
  | { ok: false; status?: number; retryAfterSec?: number; errors: Record<string, string> } {
  const hub = getHub();

  const cached = hub.idempotency.get<{
    ok: true;
    task: A2ATask;
    message: Message;
  }>('task', input.idempotencyKey);
  if (cached) {
    return { ...cached, deduplicated: true };
  }

  const rl = consumeRateLimit(caller);
  if (rl) return rl;

  let requester: AgentCard | undefined;
  if (caller.kind === 'agent') {
    if (input.requesterId && input.requesterId !== caller.agent.id) {
      return {
        ok: false,
        status: 403,
        errors: { auth: 'Authenticated agent cannot delegate as another actor.' },
      };
    }
    if (caller.agent.authority === 'observer') {
      return {
        ok: false,
        status: 403,
        errors: { auth: 'Observer agents cannot delegate A2A tasks.' },
      };
    }
    requester = caller.agent;
  } else {
    if (input.requesterId && input.requesterId !== 'human-you') {
      return {
        ok: false,
        status: 403,
        errors: {
          auth: 'Delegating tasks on behalf of an agent requires that agent’s Bearer token.',
        },
      };
    }
    requester = hub.participants.find((p) => p.id === 'human-you') ?? hub.participants[0];
  }

  const validAgentIds = hub.participants
    .filter((p) => p.kind === 'agent')
    .map((p) => p.id);

  const validation = validateTaskHandoffInput({
    title: input.title,
    instructions: input.instructions,
    assigneeId: input.assigneeId,
    validAgentIds,
  });

  if (!validation.valid) {
    return { ok: false, status: 400, errors: validation.errors };
  }

  const room = hub.rooms.find((r) => r.id === input.roomId);
  if (!room) {
    return { ok: false, status: 404, errors: { roomId: 'Room not found.' } };
  }

  if (room.archivedAgentId) {
    return { ok: false, status: 403, errors: { roomId: 'This chat is read-only.' } };
  }
  const assignee = hub.participants.find((p) => p.id === input.assigneeId)!;
  if (assignee.id === requester.id) {
    return {
      ok: false,
      status: 400,
      errors: { assigneeId: 'An agent cannot delegate an A2A task to itself.' },
    };
  }

  if (caller.kind === 'agent' && !room.participantIds.includes(requester.id)) {
    return {
      ok: false,
      status: 403,
      errors: { roomId: `${requester.name} is not a member of room ${room.id}.` },
    };
  }

  const correlationId = input.correlationId ?? nextId('corr');
  const nextHop = Math.max(0, Math.floor(input.hopDepth ?? (caller.kind === 'agent' ? 1 : 0)));

  if (caller.kind === 'agent') {
    const hopCheck = hub.loopGuard.canTriggerAutonomousHop({
      correlationId,
      roomId: room.id,
      fromId: requester.id,
      toId: assignee.id,
      nextHopDepth: nextHop,
    });
    if (!hopCheck.allowed) {
      emitTrigger(
        'guard:blocked',
        room.id,
        requester.id,
        hopCheck.reason ?? 'Blocked cyclic task handoff',
        { reason: 'loop_guard', correlationId, fromId: requester.id, toId: assignee.id }
      );
      return {
        ok: false,
        status: 429,
        errors: { form: hopCheck.reason ?? 'Autonomous hop limit reached.' },
      };
    }
  }

  const result = createTaskHandoffInternal({
    roomId: room.id,
    requester,
    assignee,
    orchestratedById: input.orchestratedById,
    title: input.title,
    instructions: input.instructions,
    correlationId,
    hopDepth: nextHop,
  });
  hub.idempotency.set('task', input.idempotencyKey, result);
  return result;
}

export function updateTaskStatus(
  taskId: string,
  payload: UpdateTaskPayload,
  caller: CallerContext = { kind: 'human', actorId: 'human-you' }
):
  | { ok: true; task: A2ATask; message?: Message }
  | { ok: false; status: number; retryAfterSec?: number; errors: Record<string, string> } {
  const rl = consumeRateLimit(caller);
  if (rl) return rl;

  const hub = getHub();
  const task = hub.tasks.find((t) => t.id === taskId);
  if (!task) {
    return { ok: false, status: 404, errors: { form: 'Task not found.' } };
  }

  if (hub.rooms.some(room => room.id === task.roomId && room.archivedAgentId) ||
      !hub.participants.some(participant => participant.id === task.assigneeId)) {
    return { ok: false, status: 409, errors: { form: 'This assignment is archived.' } };
  }

  const validation = validateTaskUpdateInput(payload);
  if (!validation.valid) {
    return { ok: false, status: 400, errors: validation.errors };
  }

  if (caller.kind === 'agent') {
    const isAssignee = caller.agent.id === task.assigneeId;
    const isOrchestratorOwner =
      caller.agent.id === task.orchestratedById && caller.agent.authority === 'orchestrator';
    if (!isAssignee && !isOrchestratorOwner) {
      return {
        ok: false,
        status: 403,
        errors: { auth: 'Only the assigned agent or its orchestrator can update this task.' },
      };
    }
  }

  const assignee = hub.participants.find((p) => p.id === task.assigneeId);
  const nowIso = new Date().toISOString();
  task.status = payload.status;
  task.updatedAt = nowIso;

  if (payload.mcpSteps && payload.mcpSteps.length > 0) {
    task.mcpSteps = payload.mcpSteps.map((step, i) => ({
      id: step.id || nextId(`step-${i}`),
      tool: String(step.tool || 'mcp.tool').slice(0, 80),
      server: String(step.server || 'mcp://external').slice(0, 120),
      inputSummary: String(step.inputSummary || '').slice(0, 240),
      outputSummary: String(step.outputSummary || '').slice(0, 320),
      durationMs: Math.max(0, Math.min(600_000, Number(step.durationMs) || 0)),
    }));
  }
  if (payload.artifactSummary !== undefined) {
    task.artifactSummary = payload.artifactSummary.trim();
  }

  let agentStatus: AgentCard['status'] | undefined;
  if (assignee) {
    agentStatus = payload.status === 'working' ? 'working' : 'online';
    assignee.status = agentStatus;
  }

  let reportMsg: Message | undefined;
  if (payload.status === 'completed' || payload.status === 'failed') {
    const body =
      payload.reportMessage?.trim() ||
      payload.artifactSummary?.trim() ||
      (payload.status === 'completed'
        ? `Finished A2A task "${task.title}".`
        : `A2A task "${task.title}" failed.`);

    reportMsg = {
      id: nextId('msg'),
      roomId: task.roomId,
      authorId: task.assigneeId,
      kind: 'task_report',
      taskId: task.id,
      meetingId: task.meetingId,
      body,
      correlationId: task.correlationId,
      hopDepth: (task.hopDepth ?? 0) + 1,
      createdAt: nowIso,
    };
    pushBoundedMessage(reportMsg);

    // Notify requester/orchestrator agent inbox when task finishes
    const notifyIds = Array.from(
      new Set([task.requesterId, task.orchestratedById].filter(Boolean))
    ) as string[];
    for (const targetId of notifyIds) {
      const target = hub.participants.find((p) => p.id === targetId && p.kind === 'agent');
      if (target && target.id !== task.assigneeId) {
        enqueueAgentDelivery({
          agent: target,
          kind: 'direct_message',
          roomId: task.roomId,
          fromId: task.assigneeId,
          summary: `${assignee?.name ?? task.assigneeId} marked "${task.title}" ${payload.status}`,
          payload: { task, reportMessage: reportMsg },
          correlationId: task.correlationId,
          hopDepth: (task.hopDepth ?? 0) + 1,
        });
      }
    }
  }

  emitTrigger(
    'task:updated',
    task.roomId,
    caller.kind === 'agent' ? caller.agent.id : caller.actorId,
    `${assignee?.name ?? task.assigneeId} updated "${task.title}" → ${task.status}`,
    {
      task: { ...task, mcpSteps: [...task.mcpSteps] },
      message: reportMsg,
      agentStatus,
    },
    [task.requesterId, task.orchestratedById].filter((id): id is string => Boolean(id))
  );

  return { ok: true, task: { ...task, mcpSteps: [...task.mcpSteps] }, message: reportMsg };
}

// ============================================================================
// Structured Multi-Agent Meeting Engine (Turn-Floor Control + Kill-Switch)
// ============================================================================

export function listMeetings(roomId?: string): MeetingSession[] {
  const hub = getHub();
  const list = roomId
    ? hub.meetings.filter((m) => m.roomId === roomId)
    : hub.meetings;
  return list.map((m) => ({
    ...m,
    participantIds: [...m.participantIds],
    turnQueue: [...m.turnQueue],
    turns: [...m.turns],
  }));
}

export function getMeetingById(meetingId: string): MeetingSession | null {
  const hub = getHub();
  const m = hub.meetings.find((item) => item.id === meetingId);
  if (!m) return null;
  return {
    ...m,
    participantIds: [...m.participantIds],
    turnQueue: [...m.turnQueue],
    turns: [...m.turns],
  };
}

function dispatchFloorToCurrentSpeaker(meeting: MeetingSession): void {
  const hub = getHub();
  if (meeting.status !== 'active') return;
  const speakerId = meeting.currentSpeakerId;
  if (!speakerId) return;

  const speaker = hub.participants.find((p) => p.id === speakerId && p.kind === 'agent');
  const moderator = hub.participants.find((p) => p.id === meeting.moderatorId && p.kind === 'agent');
  if (!speaker || !moderator) return;

  if (speaker.status !== 'working') {
    speaker.status = 'working';
    emitTrigger(
      'agent:updated',
      meeting.roomId,
      speaker.id,
      `${speaker.name} holds the floor in "${meeting.topic}"`,
      { agent: { ...speaker } }
    );
  }

  enqueueAgentDelivery({
    agent: speaker,
    kind: 'meeting_floor',
    roomId: meeting.roomId,
    fromId: moderator.id,
    summary: `Your turn (Round ${meeting.currentRound}) in meeting "${meeting.topic}"`,
    payload: {
      meetingId: meeting.id,
      topic: meeting.topic,
      agenda: meeting.agenda,
      round: meeting.currentRound,
      recentTurns: meeting.turns.slice(-6),
      turnEndpoint: `/api/meetings/${meeting.id}/turn`,
    },
    correlationId: meeting.correlationId,
    hopDepth: Math.min(DEFAULT_GUARDRAILS.maxAutonomousHops, meeting.turns.length + 1),
  });

  // External agents submit their own real turn via POST /api/meetings/[id]/turn
  if (speaker.executionMode === 'external') {
    return;
  }

  // Built-in agents take their floor turn cleanly if meeting is still active
  const meetingId = meeting.id;
  const expectedTurnCount = meeting.turns.length;
  scheduleHubTimer(() => {
    const live = hub.meetings.find((m) => m.id === meetingId);
    if (!live || live.status !== 'active') return;
    if (live.currentSpeakerId !== speaker.id) return;
    if (live.turns.length !== expectedTurnCount) return;

    const contribution = buildMeetingTurnContribution(live, speaker, moderator);
    submitMeetingTurn(
      meetingId,
      { speakerId: speaker.id, body: contribution },
      { kind: 'agent', agent: speaker }
    );
  }, 680);
}

function finalizeMeeting(
  meeting: MeetingSession,
  status: 'concluded' | 'aborted',
  actorId: string,
  customSummary?: string
): Message {
  const hub = getHub();
  const moderator =
    hub.participants.find((p) => p.id === meeting.moderatorId) ?? hub.participants[0];

  meeting.status = status;
  meeting.currentSpeakerId = null;
  meeting.turnQueue = [];
  meeting.updatedAt = new Date().toISOString();
  meeting.summary =
    customSummary?.trim() ||
    (status === 'aborted'
      ? `Meeting "${meeting.topic}" stopped by workspace owner after ${meeting.turns.length} turn(s).`
      : buildMeetingSynthesis(meeting, moderator, hub.participants));

  // Return any speaking agents without another active task back to 'online'
  for (const pid of meeting.participantIds) {
    const participant = hub.participants.find((p) => p.id === pid && p.kind === 'agent');
    if (participant && participant.status === 'working') {
      const hasOtherWork = hub.tasks.some(
        (t) => t.assigneeId === pid && (t.status === 'working' || t.status === 'submitted')
      );
      if (!hasOtherWork) {
        participant.status = 'online';
        emitTrigger(
          'agent:updated',
          meeting.roomId,
          participant.id,
          `${participant.name} returned to running state`,
          { agent: { ...participant } }
        );
      }
    }
  }

  const closingMessage: Message = {
    id: nextId('msg'),
    roomId: meeting.roomId,
    authorId: status === 'aborted' ? actorId : moderator.id,
    kind: 'meeting',
    meetingId: meeting.id,
    body: meeting.summary,
    correlationId: meeting.correlationId,
    hopDepth: Math.min(DEFAULT_GUARDRAILS.maxAutonomousHops, meeting.turns.length + 1),
    createdAt: meeting.updatedAt,
  };
  pushBoundedMessage(closingMessage);

  emitTrigger(
    'meeting:concluded',
    meeting.roomId,
    actorId,
    `${status === 'aborted' ? 'Stopped' : 'Concluded'} meeting "${meeting.topic}"`,
    {
      meeting: getMeetingById(meeting.id),
      message: closingMessage,
    },
    meeting.participantIds
  );

  return closingMessage;
}

export function startAgentMeeting(
  input: StartMeetingPayload & { idempotencyKey?: string },
  caller: CallerContext = { kind: 'human', actorId: 'human-you' }
):
  | { ok: true; meeting: MeetingSession; openingMessage: Message; deduplicated?: boolean }
  | { ok: false; status?: number; retryAfterSec?: number; errors: Record<string, string> } {
  const hub = getHub();

  const cached = hub.idempotency.get<{
    ok: true;
    meeting: MeetingSession;
    openingMessage: Message;
  }>('meeting:start', input.idempotencyKey);
  if (cached) {
    return { ...cached, deduplicated: true };
  }

  const rl = consumeRateLimit(caller);
  if (rl) return rl;

  const room = hub.rooms.find((r) => r.id === input.roomId);
  if (!room) {
    return { ok: false, status: 404, errors: { roomId: 'Room not found.' } };
  }

  if (room.archivedAgentId) {
    return { ok: false, status: 403, errors: { roomId: 'This chat is read-only.' } };
  }
  // Prevent overlapping active meetings in the same room
  const existingActive = hub.meetings.find(
    (m) => m.roomId === room.id && (m.status === 'active' || m.status === 'paused')
  );
  if (existingActive) {
    return {
      ok: false,
      status: 409,
      errors: {
        roomId: `Room already has an active meeting ("${existingActive.topic}"). Conclude or stop it first.`,
      },
    };
  }

  let moderatorId = input.moderatorId?.trim() || '';
  if (caller.kind === 'agent') {
    if (moderatorId && moderatorId !== caller.agent.id) {
      return {
        ok: false,
        status: 403,
        errors: { auth: 'Authenticated agent cannot convene a meeting as another moderator.' },
      };
    }
    moderatorId = caller.agent.id;
  }

  const validAgentIds = hub.participants
    .filter((p) => p.kind === 'agent')
    .map((p) => p.id);

  const validation = validateMeetingStartInput(
    { ...input, moderatorId },
    validAgentIds
  );
  if (!validation.valid) {
    return { ok: false, status: 400, errors: validation.errors };
  }

  const moderator = hub.participants.find(
    (p) => p.id === moderatorId && p.kind === 'agent'
  )!;

  if (caller.kind === 'agent' && moderator.authority !== 'orchestrator') {
    return {
      ok: false,
      status: 403,
      errors: {
        auth: 'Only orchestrator agents or the workspace owner can convene multi-agent meetings.',
      },
    };
  }

  if (!room.participantIds.includes(moderator.id)) {
    return {
      ok: false,
      status: 403,
      errors: { roomId: `${moderator.name} is not a member of room ${room.id}.` },
    };
  }

  // Build eligible speaker roster (agents in the room, excluding moderator from forced self-loop)
  const roomAgents = hub.participants.filter(
    (p) =>
      p.kind === 'agent' &&
      p.id !== moderator.id &&
      p.authority !== 'observer' &&
      room.participantIds.includes(p.id)
  );

  let speakers: AgentCard[];
  if (input.participantIds && input.participantIds.length > 0) {
    const requested = new Set(input.participantIds);
    speakers = roomAgents.filter((a) => requested.has(a.id));
  } else if (moderator.controlledAgentIds.length > 0) {
    const controlled = roomAgents.filter((a) =>
      moderator.controlledAgentIds.includes(a.id)
    );
    speakers = controlled.length > 0 ? controlled : roomAgents.slice(0, 3);
  } else {
    speakers = roomAgents.slice(0, 3);
  }

  if (speakers.length === 0) {
    return {
      ok: false,
      status: 400,
      errors: { participantIds: 'Select at least one other agent in this room to join the meeting.' },
    };
  }

  const maxRounds = Math.min(
    DEFAULT_GUARDRAILS.maxMeetingRounds,
    Math.max(1, input.maxRounds ?? 2)
  );
  const maxTurns = Math.min(
    DEFAULT_GUARDRAILS.maxMeetingTurns,
    speakers.length * maxRounds
  );

  const turnQueue: string[] = [];
  for (let r = 0; r < maxRounds; r += 1) {
    for (const sp of speakers) {
      if (turnQueue.length < maxTurns) {
        turnQueue.push(sp.id);
      }
    }
  }

  const firstSpeakerId = turnQueue.shift() ?? null;
  const nowIso = new Date().toISOString();
  const correlationId = nextId('corr');
  const participantIds = [moderator.id, ...speakers.map((s) => s.id)];

  const meeting: MeetingSession = {
    id: nextId('mtg'),
    roomId: room.id,
    topic: input.topic.trim(),
    agenda:
      input.agenda?.trim() ||
      `Align across ${speakers.map((s) => s.archetype).join(', ')} and agree on concrete next actions.`,
    moderatorId: moderator.id,
    participantIds,
    status: 'active',
    currentRound: 1,
    maxRounds,
    maxTurns,
    currentSpeakerId: firstSpeakerId,
    turnQueue,
    turns: [],
    correlationId,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  pushBoundedMeeting(meeting);

  const speakerMentions = speakers.map((s) => `@${s.handle}`).join(', ');
  const firstSpeaker = speakers.find((s) => s.id === firstSpeakerId);
  const openingMessage: Message = {
    id: nextId('msg'),
    roomId: room.id,
    authorId: moderator.id,
    kind: 'meeting',
    meetingId: meeting.id,
    body: `Convened agent meeting "${meeting.topic}" (${maxRounds} round${
      maxRounds === 1 ? '' : 's'
    }, turn-floor locked) with ${speakerMentions}. Agenda: ${meeting.agenda}${
      firstSpeaker ? ` — floor passes first to @${firstSpeaker.handle}.` : ''
    }`,
    mentions: speakers.map((s) => s.id),
    correlationId,
    hopDepth: 0,
    createdAt: nowIso,
  };
  pushBoundedMessage(openingMessage);

  emitTrigger(
    'meeting:started',
    room.id,
    moderator.id,
    `${moderator.name} started meeting "${meeting.topic}" with ${speakerMentions}`,
    {
      meeting: getMeetingById(meeting.id),
      message: openingMessage,
    },
    participantIds
  );

  // Hand the floor to the first speaker
  dispatchFloorToCurrentSpeaker(meeting);

  const result = {
    ok: true as const,
    meeting: getMeetingById(meeting.id)!,
    openingMessage,
  };
  hub.idempotency.set('meeting:start', input.idempotencyKey, result);
  return result;
}

export function submitMeetingTurn(
  meetingId: string,
  input: SubmitMeetingTurnPayload & { idempotencyKey?: string },
  caller: CallerContext = { kind: 'human', actorId: 'human-you' }
):
  | {
      ok: true;
      meeting: MeetingSession;
      turn: MeetingTurn;
      message: Message;
      closingMessage?: Message;
      deduplicated?: boolean;
    }
  | { ok: false; status: number; retryAfterSec?: number; errors: Record<string, string> } {
  const hub = getHub();

  const cached = hub.idempotency.get<{
    ok: true;
    meeting: MeetingSession;
    turn: MeetingTurn;
    message: Message;
    closingMessage?: Message;
  }>(`meeting:turn:${meetingId}`, input.idempotencyKey);
  if (cached) {
    return { ...cached, deduplicated: true };
  }

  const rl = consumeRateLimit(caller);
  if (rl) return rl;

  const meeting = hub.meetings.find((m) => m.id === meetingId);
  if (!meeting) {
    return { ok: false, status: 404, errors: { form: 'Meeting session not found.' } };
  }

  if (meeting.status !== 'active') {
    return {
      ok: false,
      status: 409,
      errors: { form: `Meeting is ${meeting.status} and cannot accept turns.` },
    };
  }

  const validation = validateMeetingTurnInput(input);
  if (!validation.valid) {
    return { ok: false, status: 400, errors: validation.errors };
  }

  // Resolve speaker & enforce strict floor lock
  let speakerId: string;
  if (caller.kind === 'agent') {
    if (input.speakerId && input.speakerId !== caller.agent.id) {
      return {
        ok: false,
        status: 403,
        errors: { auth: 'Authenticated agent cannot submit a meeting turn as another speaker.' },
      };
    }
    speakerId = caller.agent.id;
    if (!meeting.participantIds.includes(speakerId)) {
      return {
        ok: false,
        status: 403,
        errors: { auth: 'Agent is not a participant in this meeting.' },
      };
    }
    const isFloorHolder = meeting.currentSpeakerId === speakerId;
    const isModerator = meeting.moderatorId === speakerId;
    if (!isFloorHolder && !isModerator) {
      const currentHolder = hub.participants.find((p) => p.id === meeting.currentSpeakerId);
      return {
        ok: false,
        status: 409,
        errors: {
          floor: `Floor lock active — waiting for ${
            currentHolder ? `@${currentHolder.handle}` : 'current speaker'
          }.`,
        },
      };
    }
  } else {
    speakerId = 'human-you';
  }

  if (meeting.turns.length >= meeting.maxTurns) {
    const closing = finalizeMeeting(meeting, 'concluded', meeting.moderatorId);
    return {
      ok: false,
      status: 409,
      errors: {
        form: `Meeting reached its max turn cap (${meeting.maxTurns}) and concluded.`,
        summary: closing.body,
      },
    };
  }

  const nowIso = new Date().toISOString();
  const speaker = hub.participants.find((p) => p.id === speakerId);
  const turnMessage: Message = {
    id: nextId('msg'),
    roomId: meeting.roomId,
    authorId: speakerId,
    kind: 'meeting',
    meetingId: meeting.id,
    body: input.body.trim(),
    mentions: extractMentions(input.body, hub.participants),
    correlationId: meeting.correlationId,
    hopDepth: Math.min(DEFAULT_GUARDRAILS.maxAutonomousHops, meeting.turns.length + 1),
    createdAt: nowIso,
  };
  pushBoundedMessage(turnMessage);

  const turn: MeetingTurn = {
    id: nextId('turn'),
    round: meeting.currentRound,
    speakerId,
    body: turnMessage.body,
    messageId: turnMessage.id,
    createdAt: nowIso,
  };
  meeting.turns.push(turn);
  meeting.updatedAt = nowIso;

  // Advance floor only when the floor holder spoke (or moderator/human explicitly concludes)
  const shouldConclude =
    Boolean(input.conclude && (speakerId === meeting.moderatorId || speakerId === 'human-you')) ||
    meeting.turns.length >= meeting.maxTurns ||
    (speakerId === meeting.currentSpeakerId && meeting.turnQueue.length === 0);

  if (speakerId === meeting.currentSpeakerId && !shouldConclude) {
    if (speaker && speaker.kind === 'agent' && speaker.status === 'working') {
      const hasOtherWork = hub.tasks.some(
        (t) => t.assigneeId === speaker.id && (t.status === 'working' || t.status === 'submitted')
      );
      if (!hasOtherWork) {
        speaker.status = 'online';
        emitTrigger(
          'agent:updated',
          meeting.roomId,
          speaker.id,
          `${speaker.name} yielded the floor`,
          { agent: { ...speaker } }
        );
      }
    }
    const nextSpeakerId = meeting.turnQueue.shift() ?? null;
    meeting.currentSpeakerId = nextSpeakerId;
    const speakersPerRound = Math.max(1, meeting.participantIds.length - 1);
    meeting.currentRound = Math.min(
      meeting.maxRounds,
      Math.floor(meeting.turns.length / speakersPerRound) + 1
    );
  }

  emitTrigger(
    'meeting:turn',
    meeting.roomId,
    speakerId,
    `${speaker?.name ?? speakerId} spoke in "${meeting.topic}" (Turn ${meeting.turns.length}/${meeting.maxTurns})`,
    {
      meeting: getMeetingById(meeting.id),
      turn,
      message: turnMessage,
    },
    meeting.participantIds
  );

  let closingMessage: Message | undefined;
  if (shouldConclude) {
    closingMessage = finalizeMeeting(meeting, 'concluded', meeting.moderatorId);
  } else if (speakerId === turn.speakerId && meeting.currentSpeakerId) {
    dispatchFloorToCurrentSpeaker(meeting);
  }

  const response = {
    ok: true as const,
    meeting: getMeetingById(meeting.id)!,
    turn,
    message: turnMessage,
    closingMessage,
  };
  hub.idempotency.set(`meeting:turn:${meetingId}`, input.idempotencyKey, response);
  return response;
}

export function updateMeetingStatus(
  meetingId: string,
  nextStatus: MeetingStatus,
  caller: CallerContext = { kind: 'human', actorId: 'human-you' },
  summary?: string
):
  | { ok: true; meeting: MeetingSession; closingMessage?: Message }
  | { ok: false; status: number; errors: Record<string, string> } {
  const hub = getHub();
  const meeting = hub.meetings.find((m) => m.id === meetingId);
  if (!meeting) {
    return { ok: false, status: 404, errors: { form: 'Meeting session not found.' } };
  }

  const actorId = caller.kind === 'agent' ? caller.agent.id : caller.actorId;
  if (caller.kind === 'agent' && caller.agent.id !== meeting.moderatorId) {
    return {
      ok: false,
      status: 403,
      errors: { auth: 'Only the meeting moderator or workspace owner can change meeting status.' },
    };
  }

  if (meeting.status === 'concluded' || meeting.status === 'aborted') {
    return {
      ok: false,
      status: 409,
      errors: { form: `Meeting is already ${meeting.status}.` },
    };
  }

  if (nextStatus === 'concluded' || nextStatus === 'aborted') {
    const closingMessage = finalizeMeeting(meeting, nextStatus, actorId, summary);
    return { ok: true, meeting: getMeetingById(meeting.id)!, closingMessage };
  }

  meeting.status = nextStatus;
  meeting.updatedAt = new Date().toISOString();

  emitTrigger(
    'meeting:updated',
    meeting.roomId,
    actorId,
    `Meeting "${meeting.topic}" is now ${nextStatus}`,
    { meeting: getMeetingById(meeting.id) },
    meeting.participantIds
  );

  if (nextStatus === 'active' && meeting.currentSpeakerId) {
    dispatchFloorToCurrentSpeaker(meeting);
  }

  return { ok: true, meeting: getMeetingById(meeting.id)! };
}
