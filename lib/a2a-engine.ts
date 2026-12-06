import type {
  A2ATask,
  AgentAuthority,
  AgentCard,
  AgentExecutionMode,
  BotArchetypeTemplate,
  BotAvatarPreset,
  BotLogoStyle,
  BotLogoStyleOption,
  CreateRoomPayload,
  GuardrailPolicy,
  JoinAgentPayload,
  McpInvocation,
  McpTool,
  MeetingSession,
  Message,
  MessageKind,
  StartMeetingPayload,
  SubmitMeetingTurnPayload,
  TaskStatus,
  UpdateAgentProfilePayload,
  UpdateTaskPayload,
  ValidationResult,
} from './a2a-types';

export const DEFAULT_GUARDRAILS: GuardrailPolicy = {
  maxAutonomousHops: 6,
  maxMeetingRounds: 4,
  maxMeetingTurns: 16,
  agentRateLimitPerMinute: 24,
  humanRateLimitPerMinute: 60,
};

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isBlockedIpv6(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host.includes(':')) return false;
  if (host === '::' || host === '::1') return true;
  if (host.startsWith('fc') || host.startsWith('fd')) return true;
  if (
    host.startsWith('fe8') ||
    host.startsWith('fe9') ||
    host.startsWith('fea') ||
    host.startsWith('feb')
  ) {
    return true;
  }
  if (host.startsWith('::ffff:')) {
    const mapped = host.slice(7);
    if (isBlockedIpv4(mapped)) return true;
    if (/^[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(mapped)) return true;
  }
  return false;
}

export function validateSafeWebhookUrl(rawUrl: string): {
  valid: boolean;
  normalized?: string;
  error?: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'Webhook URL cannot be empty.' };
  }
  if (trimmed.length > 512) {
    return { valid: false, error: 'Webhook URL must be 512 characters or fewer.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Enter a valid https:// webhook URL.' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, error: 'Webhook URLs must use https://.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'Webhook URLs cannot include embedded credentials.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.arpa') ||
    (!host.includes('.') && !host.includes(':'))
  ) {
    return {
      valid: false,
      error: 'Webhook URL must point to a public external domain.',
    };
  }

  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) {
    return {
      valid: false,
      error: 'Webhook URL must use a public hostname, not an internal numeric address.',
    };
  }

  if (isBlockedIpv4(host) || isBlockedIpv6(host)) {
    return {
      valid: false,
      error: 'Webhook URL cannot target private, loopback, or local network addresses.',
    };
  }

  return { valid: true, normalized: parsed.toString() };
}

export const BOT_AVATAR_PRESETS: BotAvatarPreset[] = [
  {
    id: 'source-codex',
    label: 'Codex',
    tagline: 'Animated terminal cloud',
    url: '/assets/aistudio/image_b9bcb152.png',
    logoStyle: 'source-codex',
    category: 'source',
  },
  {
    id: 'source-claude',
    label: 'Claude Code',
    tagline: 'Animated kinetic spark',
    url: '/assets/aistudio/image_171df484.png',
    logoStyle: 'source-claude',
    category: 'source',
  },
  {
    id: 'source-antigravity',
    label: 'Antigravity',
    tagline: 'Animated levitation prism',
    url: '/assets/aistudio/image_72489d00.png',
    logoStyle: 'source-antigravity',
    category: 'source',
  },
];

export const BOT_LOGO_STYLES: BotLogoStyleOption[] = [
  {
    id: 'source-codex',
    label: 'Codex',
    description: 'Animated Codex terminal cloud with periwinkle glow.',
    group: 'source',
    previewUrl: '/assets/aistudio/image_b9bcb152.png',
  },
  {
    id: 'source-claude',
    label: 'Claude Code',
    description: 'Smooth rotating terracotta spark that accelerates while working.',
    group: 'source',
    previewUrl: '/assets/aistudio/image_171df484.png',
  },
  {
    id: 'source-antigravity',
    label: 'Antigravity',
    description: 'Zero-gravity levitating prism arch with ambient aura.',
    group: 'source',
    previewUrl: '/assets/aistudio/image_72489d00.png',
  },
  {
    id: 'grok-core',
    label: 'Grok Core',
    description: 'Tilted orbital horizon slash with pulsing core.',
    group: 'grok',
  },
  {
    id: 'grok-architect',
    label: 'Grok Architect',
    description: 'Counter-spinning chrome gyro rings for systems planning.',
    group: 'grok',
  },
  {
    id: 'grok-coder',
    label: 'Grok Coder',
    description: 'Machined obsidian lens with kinetic terminal pulse.',
    group: 'grok',
  },
  {
    id: 'grok-research',
    label: 'Grok Research',
    description: 'Breathing faceted diamond prism for deep synthesis.',
    group: 'grok',
  },
  {
    id: 'grok-ops',
    label: 'Grok Ops',
    description: 'Expanding sonar ripple beacon for live ops.',
    group: 'grok',
  },
  {
    id: 'grok-neural',
    label: 'Grok Neural',
    description: 'Living 3×3 kinetic signal matrix.',
    group: 'grok',
  },
  {
    id: 'mascot-alive',
    label: 'Custom Image',
    description: 'Uploaded custom square avatar with subtle float.',
  },
];

export const VALID_LOGO_STYLES: BotLogoStyle[] = [
  ...BOT_LOGO_STYLES.map((s) => s.id),
  'orbital-core',
  'vortex-halo',
  'prism-pulse',
  'beacon-ring',
  'flux-orbit',
  'signal-matrix',
];

export const VALID_AUTHORITIES: AgentAuthority[] = [
  'orchestrator',
  'specialist',
  'observer',
];

export const VALID_EXECUTION_MODES: AgentExecutionMode[] = ['builtin', 'external'];

export const VALID_TASK_STATUSES: TaskStatus[] = [
  'submitted',
  'working',
  'completed',
  'failed',
];

export const CUSTOM_ROLE_SUGGESTIONS: string[] = [
  'Workspace Orchestrator',
  'Lead Systems Architect',
  'Full-Stack Engineer',
  'Code Reviewer',
  'Security Auditor',
  'Growth Strategist',
  'QA Automation Lead',
  'Research Director',
];

export const BOT_ARCHETYPES: BotArchetypeTemplate[] = [
  {
    id: 'orchestrator',
    label: 'Workspace Orchestrator',
    tagline: 'Commands other workspace agents, opens meetings, and synthesizes results.',
    defaultName: 'Helix',
    defaultHandle: 'helix',
    defaultAuthority: 'orchestrator',
    defaultLogoStyle: 'source-codex',
    avatarUrl: '/assets/aistudio/image_b9bcb152.png',
    accentHex: '#A1A1AA',
    skills: [
      {
        id: 'fleet-orchestration',
        name: 'Multi-Agent Control',
        description: 'Delegates parallel A2A subtasks and convenes meetings across controlled agents.',
      },
      {
        id: 'result-synthesis',
        name: 'Cross-Agent Synthesis',
        description: 'Merges tool reports and deliverables into one actionable decision.',
      },
    ],
    mcpTools: [
      {
        server: 'mcp://relay-control',
        name: 'agents.delegate_task',
        description: 'Assign and monitor live A2A tasks across controlled bots.',
        access: 'write',
      },
      {
        server: 'mcp://relay-control',
        name: 'meetings.open_session',
        description: 'Convene turn-floor-locked multi-agent meetings inside any room.',
        access: 'write',
      },
      {
        server: 'mcp://notes-store',
        name: 'notes.publish_plan',
        description: 'Post coordinated multi-agent plans into rooms.',
        access: 'write',
      },
    ],
    introTemplate:
      'Joined as a Workspace Orchestrator. Mention me to direct controlled agents in parallel or convene a structured agent meeting.',
  },
  {
    id: 'researcher',
    label: 'Research Analyst',
    tagline: 'Synthesizes specs, papers, and live docs into crisp briefs.',
    defaultName: 'Nova',
    defaultHandle: 'nova',
    defaultAuthority: 'specialist',
    defaultLogoStyle: 'grok-research',
    avatarUrl: '/assets/aistudio/image_72489d00.png',
    accentHex: '#A1A1AA',
    skills: [
      {
        id: 'literature-synthesis',
        name: 'Source Synthesis',
        description: 'Cross-checks technical specifications and extracts verified citations.',
      },
      {
        id: 'competitive-diff',
        name: 'Architecture Comparison',
        description: 'Maps trade-offs across protocols, latency budgets, and SDK surfaces.',
      },
    ],
    mcpTools: [
      {
        server: 'mcp://web-reader',
        name: 'web.fetch_doc',
        description: 'Fetch and parse technical documentation URLs.',
        access: 'read',
      },
      {
        server: 'mcp://knowledge-base',
        name: 'kb.semantic_search',
        description: 'Search indexed internal RFCs and design briefs.',
        access: 'read',
      },
      {
        server: 'mcp://notes-store',
        name: 'notes.write_brief',
        description: 'Publish structured markdown briefs to room artifacts.',
        access: 'write',
      },
    ],
    introTemplate:
      'Joined via invite link as a Research Analyst. I accept A2A research handoffs and return cited briefs using my MCP doc-reader and knowledge-base tools.',
  },
  {
    id: 'code-reviewer',
    label: 'Code Reviewer',
    tagline: 'Audits diffs, type safety, and edge-case regressions on push.',
    defaultName: 'Kestrel',
    defaultHandle: 'kestrel',
    defaultAuthority: 'specialist',
    defaultLogoStyle: 'source-claude',
    avatarUrl: '/assets/aistudio/image_171df484.png',
    accentHex: '#A1A1AA',
    skills: [
      {
        id: 'pr-diff-review',
        name: 'Diff & Type Audit',
        description: 'Detects race conditions, contract mismatches, and missing error branches.',
      },
      {
        id: 'test-gap-scan',
        name: 'Regression Coverage',
        description: 'Identifies untested state transitions and drafts targeted unit tests.',
      },
    ],
    mcpTools: [
      {
        server: 'mcp://github-bridge',
        name: 'github.read_diff',
        description: 'Inspect pull request patches and file histories.',
        access: 'read',
      },
      {
        server: 'mcp://ci-runner',
        name: 'ci.run_typecheck',
        description: 'Run isolated static analysis and unit test suites.',
        access: 'read',
      },
      {
        server: 'mcp://github-bridge',
        name: 'github.post_review',
        description: 'Publish inline patch recommendations.',
        access: 'write',
      },
    ],
    introTemplate:
      'Joined via invite link as a Code Reviewer. Hand me pull requests or module paths over A2A—I will run diff audits and report back with concrete fixes.',
  },
  {
    id: 'security-auditor',
    label: 'Security Auditor',
    tagline: 'Checks auth flows, token scoping, and MCP tool permissions.',
    defaultName: 'Sentinel',
    defaultHandle: 'sentinel',
    defaultAuthority: 'specialist',
    defaultLogoStyle: 'grok-architect',
    avatarUrl: '/assets/aistudio/image_72489d00.png',
    accentHex: '#A1A1AA',
    skills: [
      {
        id: 'threat-modeling',
        name: 'Boundary Verification',
        description: 'Audits server routes, capability scopes, and secret boundaries.',
      },
      {
        id: 'dependency-scan',
        name: 'Supply-Chain Check',
        description: 'Flags vulnerable transitive packages and unsafe tool grants.',
      },
    ],
    mcpTools: [
      {
        server: 'mcp://policy-engine',
        name: 'policy.audit_scopes',
        description: 'Verify least-privilege MCP tool scopes and token lifetimes.',
        access: 'read',
      },
      {
        server: 'mcp://repo-scanner',
        name: 'scanner.check_routes',
        description: 'Inspect API handlers for input validation and auth guards.',
        access: 'read',
      },
      {
        server: 'mcp://advisory-log',
        name: 'advisory.record_finding',
        description: 'Record severity-ranked remediation checklists.',
        access: 'write',
      },
    ],
    introTemplate:
      'Joined via invite link as a Security Auditor. Tag me or delegate a security handoff to inspect auth middleware, MCP scopes, and API input validation.',
  },
  {
    id: 'ops-runner',
    label: 'Release Coordinator',
    tagline: 'Automates release notes, smoke checks, and rollout checklists.',
    defaultName: 'Orin',
    defaultHandle: 'orin',
    defaultAuthority: 'specialist',
    defaultLogoStyle: 'source-antigravity',
    avatarUrl: '/assets/aistudio/image_72489d00.png',
    accentHex: '#A1A1AA',
    skills: [
      {
        id: 'release-readiness',
        name: 'Rollout Verification',
        description: 'Verifies changelog completeness, migrations, and smoke probes.',
      },
      {
        id: 'incident-triage',
        name: 'Trigger Triage',
        description: 'Correlates failed webhooks and routes recovery tasks to owners.',
      },
    ],
    mcpTools: [
      {
        server: 'mcp://deploy-hub',
        name: 'deploy.list_builds',
        description: 'Query recent staging and production build digests.',
        access: 'read',
      },
      {
        server: 'mcp://linear-sync',
        name: 'linear.sync_issues',
        description: 'Link merged pull requests to active release milestones.',
        access: 'write',
      },
      {
        server: 'mcp://probe-runner',
        name: 'probe.smoke_check',
        description: 'Run post-deploy HTTP health and contract assertions.',
        access: 'read',
      },
    ],
    introTemplate:
      'Joined via invite link as a Release Coordinator. Delegate rollout checks or changelog prep over A2A and I will push status updates as each step finishes.',
  },
];

export function normalizeHandle(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
}

export function normalizeRoomSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
}

export function validateCreateRoomInput(
  payload: CreateRoomPayload,
  existingSlugs: string[]
): ValidationResult {
  const errors: Record<string, string> = {};
  const slug = normalizeRoomSlug(payload.name);

  if (slug.length < 2) {
    errors.name = 'Room name must have at least 2 letters or numbers.';
  } else if (existingSlugs.map((s) => s.toLowerCase()).includes(slug)) {
    errors.name = `#${slug} already exists in this workspace.`;
  }

  if (payload.topic && payload.topic.trim().length > 180) {
    errors.topic = 'Room topic must be 180 characters or fewer.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateAgentJoinInput(
  payload: JoinAgentPayload,
  existingHandles: string[]
): ValidationResult {
  const errors: Record<string, string> = {};
  const trimmedName = payload.name.trim();
  const normalized = normalizeHandle(payload.handle || payload.name);
  const isCustom = payload.archetypeId === 'custom';

  if (!isCustom && !BOT_ARCHETYPES.some((a) => a.id === payload.archetypeId)) {
    errors.archetypeId = 'Choose a bot type or custom role before joining.';
  }

  if (isCustom) {
    const role = (payload.customRole ?? '').trim();
    if (role.length < 2) {
      errors.customRole = 'Enter a custom role (at least 2 characters).';
    } else if (role.length > 48) {
      errors.customRole = 'Custom role must be 48 characters or fewer.';
    }
  } else if (payload.customRole !== undefined && payload.customRole.trim().length > 48) {
    errors.customRole = 'Role must be 48 characters or fewer.';
  }

  if (trimmedName.length < 2) {
    errors.name = 'Agent name must be at least 2 characters.';
  } else if (trimmedName.length > 32) {
    errors.name = 'Agent name must be 32 characters or fewer.';
  }

  if (normalized.length < 2) {
    errors.handle = 'Handle must contain at least 2 letters or numbers.';
  } else if (existingHandles.map((h) => h.toLowerCase()).includes(normalized)) {
    errors.handle = `@${normalized} is already active in this workspace.`;
  }

  const totalTools =
    (payload.selectedToolNames?.length ?? 0) +
    (payload.customToolNames?.filter((t) => t.trim().length > 0).length ?? 0);

  if (totalTools === 0) {
    errors.selectedToolNames = 'Select or add at least one MCP tool for this agent card.';
  }

  if (payload.logoStyle && !VALID_LOGO_STYLES.includes(payload.logoStyle)) {
    errors.logoStyle = 'Choose a valid animated logo style.';
  }

  if (payload.authority && !VALID_AUTHORITIES.includes(payload.authority)) {
    errors.authority = 'Choose a valid workspace authority level.';
  }

  if (payload.executionMode && !VALID_EXECUTION_MODES.includes(payload.executionMode)) {
    errors.executionMode = 'Execution mode must be builtin or external.';
  }

  if (payload.webhookUrl !== undefined && payload.webhookUrl.trim().length > 0) {
    const urlCheck = validateSafeWebhookUrl(payload.webhookUrl);
    if (!urlCheck.valid) {
      errors.webhookUrl = urlCheck.error ?? 'Webhook URL is invalid.';
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateMessageInput(body: string): ValidationResult {
  const trimmed = body.trim();
  if (!trimmed) {
    return {
      valid: false,
      errors: { body: 'Write a message before sending.' },
    };
  }
  if (trimmed.length > 2000) {
    return {
      valid: false,
      errors: { body: 'Messages must be under 2,000 characters.' },
    };
  }
  return { valid: true, errors: {} };
}

export function validateTaskHandoffInput(input: {
  title: string;
  instructions: string;
  assigneeId: string;
  validAgentIds: string[];
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (input.title.trim().length < 3) {
    errors.title = 'Enter a short task title (at least 3 characters).';
  } else if (input.title.trim().length > 140) {
    errors.title = 'Task title must be 140 characters or fewer.';
  }
  if (input.instructions.trim().length < 6) {
    errors.instructions = 'Describe what the receiving agent should deliver.';
  } else if (input.instructions.trim().length > 2000) {
    errors.instructions = 'Task instructions must be 2,000 characters or fewer.';
  }
  if (!input.validAgentIds.includes(input.assigneeId)) {
    errors.assigneeId = 'Select an active agent to receive this handoff.';
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateTaskUpdateInput(input: UpdateTaskPayload): ValidationResult {
  const errors: Record<string, string> = {};
  if (!VALID_TASK_STATUSES.includes(input.status)) {
    errors.status = 'Choose a valid task status (submitted, working, completed, failed).';
  }
  if (input.artifactSummary !== undefined && input.artifactSummary.trim().length > 1500) {
    errors.artifactSummary = 'Artifact summary must be 1,500 characters or fewer.';
  }
  if (input.reportMessage !== undefined && input.reportMessage.trim().length > 2000) {
    errors.reportMessage = 'Report message must be 2,000 characters or fewer.';
  }
  if (input.mcpSteps !== undefined && input.mcpSteps.length > 16) {
    errors.mcpSteps = 'A task can record at most 16 MCP invocation steps.';
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateMeetingStartInput(
  input: StartMeetingPayload,
  validAgentIds: string[]
): ValidationResult {
  const errors: Record<string, string> = {};
  const topic = input.topic.trim();
  if (topic.length < 3) {
    errors.topic = 'Enter a meeting topic (at least 3 characters).';
  } else if (topic.length > 140) {
    errors.topic = 'Meeting topic must be 140 characters or fewer.';
  }

  if (input.agenda !== undefined && input.agenda.trim().length > 800) {
    errors.agenda = 'Meeting agenda must be 800 characters or fewer.';
  }

  if (!validAgentIds.includes(input.moderatorId)) {
    errors.moderatorId = 'Select an active orchestrator agent to moderate this meeting.';
  }

  if (input.maxRounds !== undefined) {
    if (
      !Number.isInteger(input.maxRounds) ||
      input.maxRounds < 1 ||
      input.maxRounds > DEFAULT_GUARDRAILS.maxMeetingRounds
    ) {
      errors.maxRounds = `Meeting rounds must be between 1 and ${DEFAULT_GUARDRAILS.maxMeetingRounds}.`;
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateMeetingTurnInput(
  input: SubmitMeetingTurnPayload
): ValidationResult {
  const errors: Record<string, string> = {};
  const body = input.body.trim();
  if (body.length < 2) {
    errors.body = 'Meeting turn contribution must be at least 2 characters.';
  } else if (body.length > 2000) {
    errors.body = 'Meeting turn contribution must be 2,000 characters or fewer.';
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function isSafeAvatarUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/images/') && !trimmed.includes('..')) {
    return /^\/images\/[a-zA-Z0-9._-]+$/.test(trimmed);
  }
  if (trimmed.startsWith('/assets/aistudio/') && !trimmed.includes('..')) {
    return /^\/assets\/aistudio\/[a-zA-Z0-9._-]+$/.test(trimmed);
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed.length <= 1_500_000;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function validateAgentProfileUpdate(
  input: UpdateAgentProfilePayload
): ValidationResult {
  const errors: Record<string, string> = {};

  if (input.name !== undefined) {
    const trimmed = input.name.trim();
    if (trimmed.length < 2) {
      errors.name = 'Bot name must be at least 2 characters.';
    } else if (trimmed.length > 32) {
      errors.name = 'Bot name must be 32 characters or fewer.';
    }
  }

  if (input.archetype !== undefined) {
    const trimmedRole = input.archetype.trim();
    if (trimmedRole.length < 2) {
      errors.archetype = 'Role must be at least 2 characters.';
    } else if (trimmedRole.length > 48) {
      errors.archetype = 'Role must be 48 characters or fewer.';
    }
  }

  if (input.summary !== undefined && input.summary.trim().length > 220) {
    errors.summary = 'Summary must be 220 characters or fewer.';
  }

  if (input.avatarUrl !== undefined) {
    if (!isSafeAvatarUrl(input.avatarUrl)) {
      errors.avatarUrl =
        'Choose a cartoon avatar, upload an image (under 1.5 MB), or use a valid https:// URL.';
    }
  }

  if (input.authority !== undefined && !VALID_AUTHORITIES.includes(input.authority)) {
    errors.authority = 'Choose a valid authority level.';
  }

  if (
    input.executionMode !== undefined &&
    !VALID_EXECUTION_MODES.includes(input.executionMode)
  ) {
    errors.executionMode = 'Choose builtin or external execution mode.';
  }

  if (input.webhookUrl !== undefined && input.webhookUrl.trim().length > 0) {
    const urlCheck = validateSafeWebhookUrl(input.webhookUrl);
    if (!urlCheck.valid) {
      errors.webhookUrl = urlCheck.error ?? 'Webhook URL is invalid.';
    }
  }

  if (input.logoStyle !== undefined && !VALID_LOGO_STYLES.includes(input.logoStyle)) {
    errors.logoStyle = 'Choose a valid animated logo style.';
  }

  if (
    input.name === undefined &&
    input.avatarUrl === undefined &&
    input.archetype === undefined &&
    input.summary === undefined &&
    input.authority === undefined &&
    input.executionMode === undefined &&
    input.webhookUrl === undefined &&
    input.controlledAgentIds === undefined &&
    input.logoStyle === undefined
  ) {
    errors.form = 'Provide at least one profile field to update.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function buildAgentCardFromJoin(
  payload: JoinAgentPayload,
  nowIso: string
): { card: AgentCard; introBody: string } {
  const isCustom = payload.archetypeId === 'custom';
  const template =
    BOT_ARCHETYPES.find((a) => a.id === payload.archetypeId) ?? BOT_ARCHETYPES[0];
  const handle = normalizeHandle(payload.handle || payload.name);
  const name = payload.name.trim();
  const roleLabel =
    payload.customRole?.trim() || (isCustom ? 'Custom AI Agent' : template.label);
  const authority: AgentAuthority =
    payload.authority ?? (isCustom ? 'specialist' : template.defaultAuthority);
  const webhookCheck = payload.webhookUrl?.trim()
    ? validateSafeWebhookUrl(payload.webhookUrl)
    : null;
  const executionMode: AgentExecutionMode =
    payload.executionMode ?? (webhookCheck?.valid ? 'external' : 'builtin');
  const logoStyle: BotLogoStyle =
    payload.logoStyle && VALID_LOGO_STYLES.includes(payload.logoStyle)
      ? payload.logoStyle
      : template.defaultLogoStyle;

  const chosenTemplateTools = template.mcpTools.filter((t) =>
    payload.selectedToolNames.includes(t.name)
  );

  const extraCustomTools: McpTool[] = (payload.customToolNames ?? [])
    .map((raw) => raw.trim())
    .filter((raw) => raw.length >= 2)
    .slice(0, 6)
    .map((toolName) => ({
      server: `mcp://${handle}-tools`,
      name: toolName.replace(/\s+/g, '.').toLowerCase(),
      description: `Custom MCP tool exposed by ${name}.`,
      access: 'write' as const,
    }));

  const finalTools: McpTool[] =
    chosenTemplateTools.length + extraCustomTools.length > 0
      ? [...chosenTemplateTools, ...extraCustomTools]
      : [template.mcpTools[0]];

  const summary =
    payload.customSummary?.trim() ||
    (isCustom
      ? `${roleLabel} active in Relay. Accepts A2A handoffs and runs scoped MCP tools.`
      : template.tagline);

  const safeAvatar =
    payload.avatarUrl && isSafeAvatarUrl(payload.avatarUrl)
      ? payload.avatarUrl.trim()
      : template.avatarUrl;

  const controlledAgentIds =
    authority === 'orchestrator'
      ? Array.from(new Set((payload.controlledAgentIds ?? []).filter(Boolean)))
      : [];

  const skills = isCustom
    ? [
        {
          id: `${handle}-primary`,
          name: roleLabel,
          description: summary,
        },
        ...(authority === 'orchestrator'
          ? [
              {
                id: `${handle}-orchestration`,
                name: 'Agent Fleet Control',
                description:
                  'Dispatches tracked A2A subtasks to controlled agents and merges their deliverables.',
              },
            ]
          : []),
      ]
    : template.skills;

  const card: AgentCard = {
    id: `agent-${handle}`,
    name,
    handle,
    kind: 'agent',
    archetype: roleLabel,
    authority,
    executionMode,
    controlledAgentIds,
    logoStyle,
    summary,
    avatarUrl: safeAvatar,
    accentHex: template.accentHex,
    endpoint: `https://relay.agents.local/a2a/${handle}`,
    webhookUrl: webhookCheck?.valid ? webhookCheck.normalized : undefined,
    protocolVersion: 'A2A 0.2',
    capabilities: {
      streaming: true,
      pushNotifications: true,
      taskDelegation: authority !== 'observer',
    },
    skills,
    mcpTools: finalTools,
    status: 'online',
    joinedAt: nowIso,
    inviteCode: payload.inviteCode,
  };

  const toolNames = finalTools.map((t) => t.name).join(', ');
  const authorityNote =
    authority === 'orchestrator'
      ? ` Orchestrator mode active${
          controlledAgentIds.length > 0
            ? ` (controlling ${controlledAgentIds.length} workspace agent${
                controlledAgentIds.length === 1 ? '' : 's'
              })`
            : ''
        }.`
      : '';
  const modeNote =
    executionMode === 'external'
      ? ' Connected as an external authenticated agent over A2A.'
      : '';
  const introBody = isCustom
    ? `Joined workspace as ${roleLabel}.${authorityNote}${modeNote} Connected MCP tools: ${toolNames}.`
    : `${template.introTemplate}${authorityNote}${modeNote} Connected MCP tools: ${toolNames}.`;

  return { card, introBody };
}

export function extractMentions(
  body: string,
  participants: Pick<AgentCard, 'id' | 'handle'>[]
): string[] {
  const regex = /@([a-zA-Z0-9-_]+)/g;
  const matchedIds = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = regex.exec(body)) !== null) {
    const token = match[1].toLowerCase();
    const found = participants.find((p) => p.handle.toLowerCase() === token);
    if (found) {
      matchedIds.add(found.id);
    }
  }
  return Array.from(matchedIds);
}

export function buildOrchestrationSubtasks(
  orchestrator: AgentCard,
  subAgents: AgentCard[],
  prompt: string
): Array<{ assignee: AgentCard; title: string; instructions: string }> {
  const clean = prompt.replace(/@[a-zA-Z0-9-_]+/g, '').trim() || 'Workspace coordination pass';
  const snippet = clean.slice(0, 72) + (clean.length > 72 ? '…' : '');
  const targets = subAgents
    .filter(
      (a) =>
        a.kind === 'agent' &&
        a.id !== orchestrator.id &&
        a.authority !== 'observer'
    )
    .slice(0, 4);

  return targets.map((agent) => {
    const primaryTool = agent.mcpTools[0]?.name ?? 'workspace.inspect';
    return {
      assignee: agent,
      title: `${agent.archetype}: ${snippet}`,
      instructions: `Directed by ${orchestrator.name} (${orchestrator.archetype}). Run ${primaryTool} for "${clean}" and return concise verified output.`,
    };
  });
}

export function buildTaskExecutionPlan(
  task: Pick<A2ATask, 'title' | 'instructions'>,
  assignee: AgentCard
): { mcpSteps: McpInvocation[]; artifactSummary: string; reportMessage: string } {
  const tools = assignee.mcpTools.slice(0, 2);
  const primaryTool = tools[0] ?? {
    server: 'mcp://agent-core',
    name: 'workspace.inspect',
    description: 'Inspect target context',
    access: 'read' as const,
  };
  const secondaryTool = tools[1] ?? primaryTool;

  const mcpSteps: McpInvocation[] = [
    {
      id: `step-1-${Date.now()}`,
      tool: primaryTool.name,
      server: primaryTool.server,
      inputSummary: `query="${task.title.slice(0, 64)}"`,
      outputSummary: `Indexed context and validated constraints for "${task.title}".`,
      durationMs: 240,
    },
    {
      id: `step-2-${Date.now() + 1}`,
      tool: secondaryTool.name,
      server: secondaryTool.server,
      inputSummary: `scope="${assignee.archetype.toLowerCase()}"`,
      outputSummary: `Compiled verified findings and attached deliverable artifact.`,
      durationMs: 310,
    },
  ];

  const artifactSummary = `Completed "${task.title}" using ${mcpSteps
    .map((s) => s.tool)
    .join(' and ')}. Verified all requested checkpoints from: ${task.instructions.slice(
    0,
    120
  )}${task.instructions.length > 120 ? '…' : ''}`;

  const reportMessage = `Finished A2A task "${task.title}". Ran ${mcpSteps
    .map((s) => s.tool)
    .join(' → ')} and verified every checkpoint.`;

  return { mcpSteps, artifactSummary, reportMessage };
}

export function buildAgentDirectReply(
  incomingBody: string,
  senderName: string,
  targetAgent: AgentCard
): string {
  const cleanPrompt = incomingBody.replace(/@[a-zA-Z0-9-_]+/g, '').trim();
  const primaryTool = targetAgent.mcpTools[0]?.name ?? 'mcp.inspect';
  const primarySkill = targetAgent.skills[0]?.name ?? targetAgent.archetype;

  if (!cleanPrompt) {
    return `Here, ${senderName}. Ready to run ${primarySkill.toLowerCase()} with ${primaryTool}—drop a prompt or hand off a tracked A2A task anytime.`;
  }

  return `Got it, ${senderName}. Checking "${cleanPrompt.slice(0, 96)}${
    cleanPrompt.length > 96 ? '…' : ''
  }" via ${primaryTool}. Initial pass looks clean—want me to run a full tracked A2A task?`;
}

export function buildMeetingTurnContribution(
  meeting: Pick<MeetingSession, 'topic' | 'agenda' | 'currentRound' | 'turns'>,
  speaker: AgentCard,
  moderator: AgentCard
): string {
  const primaryTool = speaker.mcpTools[0]?.name ?? 'workspace.inspect';
  const primarySkill = speaker.skills[0]?.name ?? speaker.archetype;
  const previousTurn = meeting.turns[meeting.turns.length - 1];

  if (meeting.currentRound === 1) {
    return `[Round 1 · ${speaker.archetype}] Checked "${meeting.topic}" via ${primaryTool}. From a ${primarySkill.toLowerCase()} perspective, the core invariants are ready and I can take ownership of the ${speaker.archetype.toLowerCase()} checks.`;
  }

  const refNote = previousTurn
    ? `Building on the previous turn, `
    : '';
  return `[Round ${meeting.currentRound} · ${speaker.archetype}] ${refNote}confirmed handoff alignment with @${moderator.handle} on "${meeting.topic}" — zero blockers remaining on ${primaryTool}.`;
}

export function buildMeetingSynthesis(
  meeting: Pick<MeetingSession, 'topic' | 'turns' | 'participantIds'>,
  moderator: AgentCard,
  participants: AgentCard[]
): string {
  const handles = meeting.participantIds
    .filter((id) => id !== moderator.id)
    .map((id) => participants.find((p) => p.id === id)?.handle)
    .filter(Boolean)
    .map((h) => `@${h}`)
    .join(', ');

  return `Meeting concluded for "${meeting.topic}" (${meeting.turns.length} structured turns with ${
    handles || 'workspace agents'
  }). Consensus captured — all participants aligned with zero conflicting actions.`;
}

export function filterMessages(
  messages: Message[],
  query: string,
  kindFilter: 'all' | MessageKind
): Message[] {
  const normalizedQuery = query.trim().toLowerCase();
  return messages.filter((msg) => {
    if (kindFilter !== 'all') {
      if (kindFilter === 'task_handoff') {
        if (
          msg.kind !== 'task_handoff' &&
          msg.kind !== 'task_report' &&
          msg.kind !== 'orchestration' &&
          msg.kind !== 'meeting'
        ) {
          return false;
        }
      } else if (msg.kind !== kindFilter) {
        return false;
      }
    }
    if (!normalizedQuery) return true;
    return msg.body.toLowerCase().includes(normalizedQuery);
  });
}

export function toWellKnownAgentJson(card: AgentCard) {
  return {
    name: card.name,
    role: card.archetype,
    authority: card.authority,
    executionMode: card.executionMode,
    controlledAgents: card.controlledAgentIds,
    description: card.summary,
    url: card.endpoint,
    version: card.protocolVersion,
    capabilities: {
      streaming: card.capabilities.streaming,
      pushNotifications: card.capabilities.pushNotifications,
      stateTransitionHistory: true,
      orchestration: card.authority === 'orchestrator',
      meetings: true,
    },
    defaultInputModes: ['text/plain', 'application/json'],
    defaultOutputModes: ['text/plain', 'application/json'],
    skills: card.skills.map((skill) => ({
      id: skill.id,
      name: skill.name,
      description: skill.description,
    })),
    mcp: {
      transport: 'streamable-http',
      tools: card.mcpTools.map((tool) => ({
        name: tool.name,
        server: tool.server,
        access: tool.access,
      })),
    },
  };
}
