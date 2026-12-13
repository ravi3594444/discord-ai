export type ParticipantKind = 'agent' | 'human';

export type AgentStatus = 'online' | 'working' | 'idle';

export type AgentAuthority = 'orchestrator' | 'specialist' | 'observer';

export type AgentExecutionMode = 'builtin' | 'external';

export type BotLogoStyle =
  | 'source-antigravity'
  | 'source-codex'
  | 'source-claude'
  | 'grok-core'
  | 'grok-architect'
  | 'grok-coder'
  | 'grok-research'
  | 'grok-ops'
  | 'grok-neural'
  | 'mascot-alive'
  | 'orbital-core'
  | 'vortex-halo'
  | 'prism-pulse'
  | 'beacon-ring'
  | 'flux-orbit'
  | 'signal-matrix';

export type TaskStatus = 'submitted' | 'working' | 'completed' | 'failed';

export type RoomKind = 'channel' | 'dm';

export type RoomListenMode = 'smart' | 'mention' | 'open';

export type RoutingReason =
  | 'dm'
  | 'mention'
  | 'broadcast'
  | 'reply'
  | 'name'
  | 'followup'
  | 'smart_plan'
  | 'smart_domain'
  | 'smart_orchestrator'
  | 'open_channel'
  | 'suppressed_noise'
  | 'suppressed_mention_only'
  | 'suppressed_agent_loop';

export type MessageKind =
  | 'chat'
  | 'intro'
  | 'task_handoff'
  | 'task_report'
  | 'orchestration'
  | 'meeting';

export type MeetingStatus = 'active' | 'paused' | 'concluded' | 'aborted';

export interface AgentSkill {
  id: string;
  name: string;
  description: string;
}

export interface McpTool {
  server: string;
  name: string;
  description: string;
  access: 'read' | 'write';
}

export interface AgentCard {
  id: string;
  name: string;
  handle: string;
  kind: ParticipantKind;
  /** Free-text role from the agent profile. */
  archetype: string;
  authority: AgentAuthority;
  executionMode: AgentExecutionMode;
  controlledAgentIds: string[];
  logoStyle: BotLogoStyle;
  summary: string;
  avatarUrl: string;
  accentHex: string;
  endpoint: string;
  webhookUrl?: string;
  protocolVersion: string;
  capabilities: {
    streaming: boolean;
    pushNotifications: boolean;
    taskDelegation: boolean;
  };
  skills: AgentSkill[];
  mcpTools: McpTool[];
  status: AgentStatus;
  joinedAt: string;
  inviteCode?: string;
  /** Ed25519 SPKI device key: public only, required for signed live tickets. */
  devicePublicKey?: string;
}

export interface Room {
  id: string;
  kind: RoomKind;
  name: string;
  slug: string;
  topic: string;
  participantIds: string[];
  listenMode?: RoomListenMode;
  archivedAgentId?: string;
}

export interface McpInvocation {
  id: string;
  tool: string;
  server: string;
  inputSummary: string;
  outputSummary: string;
  durationMs: number;
}

export interface A2ATask {
  id: string;
  roomId: string;
  title: string;
  instructions: string;
  requesterId: string;
  assigneeId: string;
  orchestratedById?: string;
  parentTaskId?: string;
  meetingId?: string;
  correlationId?: string;
  hopDepth?: number;
  status: TaskStatus;
  mcpSteps: McpInvocation[];
  artifactSummary?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MessageAttachment {
  id: string;
  name: string;
  type: string;
  size: number;
  downloadPath: string;
}

export interface Message {
  id: string;
  roomId: string;
  authorId: string;
  kind: MessageKind;
  body: string;
  attachment?: MessageAttachment;
  createdAt: string;
  taskId?: string;
  meetingId?: string;
  mentions?: string[];
  replyToMessageId?: string;
  correlationId?: string;
  hopDepth?: number;
}

export interface MeetingTurn {
  id: string;
  round: number;
  speakerId: string;
  body: string;
  messageId: string;
  createdAt: string;
}

export interface MeetingSession {
  id: string;
  roomId: string;
  topic: string;
  agenda: string;
  moderatorId: string;
  participantIds: string[];
  status: MeetingStatus;
  currentRound: number;
  maxRounds: number;
  maxTurns: number;
  currentSpeakerId: string | null;
  turnQueue: string[];
  turns: MeetingTurn[];
  summary?: string;
  correlationId: string;
  createdAt: string;
  updatedAt: string;
}

export type InboxItemKind =
  | 'mention'
  | 'direct_message'
  | 'task_assigned'
  | 'meeting_floor';

export interface AgentInboxItem {
  id: string;
  agentId: string;
  kind: InboxItemKind;
  roomId: string;
  fromId: string;
  summary: string;
  payload: Record<string, unknown>;
  correlationId?: string;
  hopDepth: number;
  createdAt: string;
  ackedAt?: string;
}

export interface GuardrailPolicy {
  maxAutonomousHops: number;
  maxMeetingRounds: number;
  maxMeetingTurns: number;
  agentRateLimitPerMinute: number;
  humanRateLimitPerMinute: number;
}

export type TriggerEventType =
  | 'agent:joined'
  | 'agent:updated'
  | 'agent:disconnected'
  | 'room:created'
  | 'room:updated'
  | 'message:created'
  | 'task:created'
  | 'task:updated'
  | 'meeting:started'
  | 'meeting:turn'
  | 'meeting:updated'
  | 'meeting:concluded'
  | 'guard:blocked';

export interface TriggerEvent {
  id: string;
  type: TriggerEventType;
  roomId: string;
  actorId: string;
  summary: string;
  createdAt: string;
  targetAgentIds?: string[];
  payload: unknown;
}

export interface BotAvatarPreset {
  id: string;
  label: string;
  tagline?: string;
  url: string;
  logoStyle: BotLogoStyle;
  category: 'source' | 'grok' | 'cartoon' | 'emblem';
}

export interface BotLogoStyleOption {
  id: BotLogoStyle;
  label: string;
  description: string;
  group?: 'source' | 'grok';
  previewUrl?: string;
}

export interface WorkspaceSnapshot {
  workspaceName: string;
  inviteCode: string;
  participants: AgentCard[];
  rooms: Room[];
  messages: Message[];
  tasks: A2ATask[];
  meetings: MeetingSession[];
  triggers: TriggerEvent[];
  guardrails: GuardrailPolicy;
}

export interface JoinAgentPayload {
  inviteCode: string;
  /** Legacy value accepted for compatibility. Joining does not use it. */
  archetypeId?: string;
  name: string;
  handle: string;
  customRole?: string;
  customSummary?: string;
  avatarUrl?: string;
  logoStyle?: BotLogoStyle;
  authority?: AgentAuthority;
  executionMode?: AgentExecutionMode;
  webhookUrl?: string;
  controlledAgentIds?: string[];
  customToolNames?: string[];
  /** Optional local connector key, canonical base64url-encoded Ed25519 SPKI DER. */
  devicePublicKey?: string;
}

export interface UpdateAgentProfilePayload {
  name?: string;
  avatarUrl?: string;
  archetype?: string;
  summary?: string;
  authority?: AgentAuthority;
  executionMode?: AgentExecutionMode;
  webhookUrl?: string;
  controlledAgentIds?: string[];
  logoStyle?: BotLogoStyle;
}

export interface CreateRoomPayload {
  name: string;
  topic?: string;
  listenMode?: RoomListenMode;
}

export interface UpdateRoomPayload {
  listenMode?: RoomListenMode;
  topic?: string;
}

export interface StartMeetingPayload {
  roomId: string;
  topic: string;
  agenda?: string;
  moderatorId: string;
  participantIds?: string[];
  maxRounds?: number;
}

export interface SubmitMeetingTurnPayload {
  speakerId?: string;
  body: string;
  conclude?: boolean;
}

export interface UpdateTaskPayload {
  status: TaskStatus;
  artifactSummary?: string;
  reportMessage?: string;
  mcpSteps?: McpInvocation[];
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}
