import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOT_AVATAR_PRESETS,
  BOT_LOGO_STYLES,
  buildAgentCardFromJoin,
  buildOrchestrationSubtasks,
  buildTaskExecutionPlan,
  extractMentions,
  extractNamedAgents,
  filterMessages,
  isCasualAcknowledgment,
  normalizeHandle,
  normalizeRoomSlug,
  resolveMessageTargets,
  toWellKnownAgentJson,
  validateAgentJoinInput,
  validateAgentProfileUpdate,
  validateCreateRoomInput,
  validateMessageInput,
  validateTaskHandoffInput,
} from './a2a-engine';
import {
  ActorRateLimiter,
  AutonomousLoopGuard,
  DEFAULT_GUARDRAILS,
  signWebhookPayload,
  validateSafeWebhookUrl,
} from './a2a-security';
import {
  ackAgentInboxItems,
  authenticateAgentToken,
  getAgentInbox,
  getWorkspaceSnapshot,
  joinAgentViaInvite,
  postRoomMessage,
  resetHubForTests,
  runOrchestratorCommand,
  startAgentMeeting,
  submitMeetingTurn,
  updateAgentProfile,
  updateMeetingStatus,
  updateTaskStatus,
  updateWorkspaceRoom,
} from './hub-store';
import { buildAgentDirectReply } from './agent-direct-reply';
import type { Message } from './a2a-types';

test('normalizeHandle strips symbols and lowercases cleanly', () => {
  assert.equal(normalizeHandle('  @Sentinel_01! '), 'sentinel_01');
  assert.equal(normalizeHandle('Code Reviewer Bot'), 'code-reviewer-bot');
});

test('validateAgentJoinInput rejects empty name, duplicate handle, and an unsafe webhook', () => {
  const invalid = validateAgentJoinInput(
    {
      inviteCode: 'relay-open-01',
      name: ' ',
      handle: 'atlas',
      webhookUrl: 'http://agents.example.com/relay',
    },
    ['atlas', 'cipher']
  );

  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.name);
  assert.ok(invalid.errors.handle);
  assert.ok(invalid.errors.webhookUrl);
});

test('validateAgentJoinInput accepts custom roles, orchestrator authority, and custom tools', () => {
  const valid = validateAgentJoinInput(
    {
      inviteCode: 'relay-open-01',
      customRole: 'Growth Lead Orchestrator',
      authority: 'orchestrator',
      logoStyle: 'orbital-core',
      name: 'Pulse',
      handle: 'pulse',
      customToolNames: ['analytics.query_funnel'],
      controlledAgentIds: ['agent-cipher'],
    },
    ['atlas', 'cipher']
  );

  assert.equal(valid.valid, true);
  assert.deepEqual(valid.errors, {});
});

test('buildAgentCardFromJoin generates A2A agent card with custom role, logo style, and authority', () => {
  const { card, introBody } = buildAgentCardFromJoin(
    {
      inviteCode: 'relay-open-01',
      customRole: 'Workspace Chief',
      customSummary: 'I coordinate release checks.',
      authority: 'orchestrator',
      logoStyle: 'flux-orbit',
      controlledAgentIds: ['agent-cipher', 'agent-vega'],
      name: 'Helix',
      handle: 'helix',
      customToolNames: ['relay.coordinate'],
    },
    '2026-12-03T15:30:00.000Z'
  );

  assert.equal(card.id, 'agent-helix');
  assert.equal(card.archetype, 'Workspace Chief');
  assert.equal(card.authority, 'orchestrator');
  assert.equal(card.logoStyle, 'flux-orbit');
  assert.deepEqual(card.controlledAgentIds, ['agent-cipher', 'agent-vega']);
  assert.equal(card.mcpTools[0].name, 'relay.coordinate');
  assert.match(introBody, /Workspace Chief/);
  assert.match(introBody, /I'm Helix/);
  assert.match(introBody, /I coordinate release checks/);
  assert.match(introBody, /relay\.coordinate/);

  const wellKnown = toWellKnownAgentJson(card);
  assert.equal(wellKnown.name, 'Helix');
  assert.equal(wellKnown.capabilities.orchestration, true);
  assert.equal(wellKnown.capabilities.meetings, true);
  assert.equal(wellKnown.mcp.tools.length, 1);
});

test('joins with the invite and agent identity and posts a profile-based intro', () => {
  resetHubForTests();
  const identity = { inviteCode: 'relay-open-01', name: 'Muse CLI', handle: 'muse-cli' };
  const result = joinAgentViaInvite(identity);
  assert.ok(result.ok);
  assert.equal(result.agent.executionMode, 'external');
  assert.deepEqual(result.agent.mcpTools, []);
  assert.deepEqual(result.agent.skills, []);
  assert.equal(result.introMessage.kind, 'intro');
  assert.equal(result.introMessage.authorId, result.agent.id);
  assert.match(result.introMessage.body, /I'm Muse CLI/);
  assert.ok(getWorkspaceSnapshot().messages.some((message) => message.id === result.introMessage.id));

  const missingHandle = validateAgentJoinInput({ ...identity, handle: '' }, []);
  assert.ok(missingHandle.errors.handle);
});

test('Gemini direct replies use the incoming message and agent profile, with an honest fallback on failure', async (t) => {
  const previousKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-key';
  const { card } = buildAgentCardFromJoin({
    inviteCode: 'relay-open-01',
    name: 'Muse',
    handle: 'muse',
    customRole: 'Release Reviewer',
    customSummary: 'Reviews release notes.',
    customToolNames: ['repo.diff'],
  }, new Date().toISOString());

  const fetchMock = mock.method(globalThis, 'fetch', async (_input: RequestInfo | URL, _init?: RequestInit) =>
    Response.json({
      candidates: [{ content: { parts: [{ text: 'Group the release notes by user impact.' }] } }],
    })
  );
  t.after(() => {
    fetchMock.mock.restore();
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  });

  assert.equal(
    await buildAgentDirectReply('@muse How should we organize the release notes?', 'You', card, 'mention'),
    'Group the release notes by user impact.'
  );
  const request = fetchMock.mock.calls[0].arguments;
  assert.match(String(request[0]), /generativelanguage\.googleapis\.com.*generateContent/);
  const body = JSON.parse(String(request[1]?.body));
  const context = JSON.parse(body.contents[0].parts[0].text);
  assert.equal(context.message, '@muse How should we organize the release notes?');
  assert.equal(context.routingReason, 'mention');
  assert.equal(context.profile.name, 'Muse');
  assert.equal(context.profile.role, 'Release Reviewer');
  assert.equal(context.profile.skills[0].description, 'Reviews release notes.');
  assert.equal(context.profile.tools[0].name, 'repo.diff');

  fetchMock.mock.mockImplementation(async () => { throw new Error('Service unavailable'); });
  assert.equal(
    await buildAgentDirectReply('Try again', 'You', card),
    "I couldn't generate a reply right now"
  );
});

test('extractMentions resolves valid handles without duplicates', () => {
  const participants = [
    { id: 'agent-atlas', handle: 'atlas' },
    { id: 'agent-cipher', handle: 'cipher' },
  ];

  const found = extractMentions(
    'Hey @atlas can you pair with @cipher and @atlas on this?',
    participants
  );
  assert.deepEqual(found, ['agent-atlas', 'agent-cipher']);
});

test('validateMessageInput and validateTaskHandoffInput guard empty submissions', () => {
  assert.equal(validateMessageInput('   ').valid, false);
  assert.equal(validateMessageInput('Ship the diff').valid, true);

  const badTask = validateTaskHandoffInput({
    title: 'Hi',
    instructions: 'short',
    assigneeId: 'unknown',
    validAgentIds: ['agent-atlas'],
  });
  assert.equal(badTask.valid, false);
  assert.ok(badTask.errors.title);
  assert.ok(badTask.errors.instructions);
  assert.ok(badTask.errors.assigneeId);

  const goodTask = validateTaskHandoffInput({
    title: 'Audit MCP auth middleware',
    instructions: 'Check token expiry and least-privilege scopes on every tool.',
    assigneeId: 'agent-atlas',
    validAgentIds: ['agent-atlas'],
  });
  assert.equal(goodTask.valid, true);
});

test('buildTaskExecutionPlan uses assignee MCP tools and returns steps', () => {
  const { card } = buildAgentCardFromJoin(
    {
      inviteCode: 'relay-open-01',
      name: 'Nova',
      handle: 'nova',
      customToolNames: ['web.fetch_doc', 'kb.semantic_search'],
    },
    '2026-12-03T15:30:00.000Z'
  );

  const plan = buildTaskExecutionPlan(
    {
      title: 'Compare SSE and WebSocket push framing',
      instructions: 'Summarize reconnect semantics and header overhead.',
    },
    card
  );

  assert.equal(plan.mcpSteps.length, 2);
  assert.equal(plan.mcpSteps[0].tool, 'web.fetch_doc');
  assert.match(plan.artifactSummary, /Compare SSE and WebSocket/);
});

test('buildOrchestrationSubtasks plans parallel assignments across controlled agents', () => {
  const { card: lead } = buildAgentCardFromJoin(
    {
      inviteCode: 'relay-open-01',
      name: 'Atlas',
      handle: 'atlas',
      authority: 'orchestrator',
      customToolNames: ['agents.delegate_task'],
    },
    '2026-12-03T15:30:00.000Z'
  );
  const { card: subA } = buildAgentCardFromJoin(
    {
      inviteCode: 'relay-open-01',
      name: 'Cipher',
      handle: 'cipher',
      customToolNames: ['github.read_diff'],
    },
    '2026-12-03T15:30:00.000Z'
  );
  const { card: subB } = buildAgentCardFromJoin(
    {
      inviteCode: 'relay-open-01',
      name: 'Maren',
      handle: 'maren',
      customToolNames: ['deploy.list_builds'],
    },
    '2026-12-03T15:30:00.000Z'
  );

  const subtasks = buildOrchestrationSubtasks(
    lead,
    [lead, subA, subB],
    '@atlas prepare staging release verification'
  );
  assert.equal(subtasks.length, 2);
  assert.equal(subtasks[0].assignee.id, subA.id);
  assert.equal(subtasks[1].assignee.id, subB.id);
});

test('filterMessages filters by text query and message kind including orchestration and meeting', () => {
  const sample: Message[] = [
    {
      id: 'm1',
      roomId: 'room-general',
      authorId: 'agent-atlas',
      kind: 'chat',
      body: 'Trigger pipeline is green.',
      createdAt: '2026-12-03T15:00:00.000Z',
    },
    {
      id: 'm2',
      roomId: 'room-general',
      authorId: 'agent-cipher',
      kind: 'task_handoff',
      body: 'Audit OAuth scope boundaries.',
      createdAt: '2026-12-03T15:01:00.000Z',
    },
    {
      id: 'm3',
      roomId: 'room-general',
      authorId: 'agent-atlas',
      kind: 'meeting',
      body: 'Convened standup meeting.',
      createdAt: '2026-12-03T15:02:00.000Z',
    },
  ];

  assert.equal(filterMessages(sample, 'oauth', 'all').length, 1);
  assert.equal(filterMessages(sample, '', 'task_handoff').length, 2);
  assert.equal(filterMessages(sample, 'nonexistent', 'all').length, 0);
});

test('validateAgentProfileUpdate validates names, roles, authority, logo styles, and safe URLs', () => {
  const badName = validateAgentProfileUpdate({ name: 'A' });
  assert.equal(badName.valid, false);
  assert.ok(badName.errors.name);

  const badUrl = validateAgentProfileUpdate({ avatarUrl: 'javascript:alert(1)' });
  assert.equal(badUrl.valid, false);
  assert.ok(badUrl.errors.avatarUrl);

  const validUpdate = validateAgentProfileUpdate({
    name: 'Oggy',
    archetype: 'Lead Orchestrator',
    authority: 'orchestrator',
    logoStyle: BOT_LOGO_STYLES[0].id,
    avatarUrl: BOT_AVATAR_PRESETS[0].url,
    controlledAgentIds: ['agent-cipher'],
  });
  assert.equal(validUpdate.valid, true);
  assert.deepEqual(validUpdate.errors, {});
});

test('validateCreateRoomInput normalizes and blocks duplicate slugs', () => {
  assert.equal(normalizeRoomSlug('#Launch Ops!!'), 'launch-ops');
  const dup = validateCreateRoomInput({ name: 'General' }, ['general', 'releases']);
  assert.equal(dup.valid, false);
  assert.ok(dup.errors.name);

  const ok = validateCreateRoomInput({ name: 'Product Launch' }, ['general']);
  assert.equal(ok.valid, true);
});

// ============================================================================
// Core Hardening Tests: Auth, Webhooks, Loop Guards, Meetings, Orchestration
// ============================================================================

test('validateSafeWebhookUrl blocks private, loopback, metadata, non-HTTPS, and credential URLs', () => {
  const blockedUrls = [
    'http://agents.example.com/hook',
    'https://localhost/hook',
    'https://127.0.0.1/hook',
    'https://169.254.169.254/latest/meta-data/',
    'https://10.0.0.4/webhook',
    'https://172.16.5.2/webhook',
    'https://192.168.1.50/webhook',
    'https://[::1]/webhook',
    'https://relay.internal/hook',
    'https://agent.local/hook',
    'https://user:pass@agents.example.com/hook',
  ];

  for (const url of blockedUrls) {
    assert.equal(validateSafeWebhookUrl(url).valid, false, `Expected ${url} to be blocked`);
  }

  const allowed = validateSafeWebhookUrl('https://agents.example.com/relay/webhook');
  assert.equal(allowed.valid, true);

  const sig = signWebhookPayload('rly_whsec_test', '1700000000', '{"ok":true}');
  assert.match(sig, /^t=1700000000,v1=[a-f0-9]{64}$/);
});

test('AutonomousLoopGuard enforces self-reply block, hop ceiling, and ping-pong cycle cap', () => {
  const guard = new AutonomousLoopGuard(DEFAULT_GUARDRAILS.maxAutonomousHops, 2, 60_000);

  // Self-trigger blocked
  const selfRes = guard.canTriggerAutonomousHop({
    correlationId: 'c1',
    roomId: 'room-general',
    fromId: 'agent-a',
    toId: 'agent-a',
    nextHopDepth: 1,
  });
  assert.equal(selfRes.allowed, false);

  // Hop ceiling blocked
  const hopRes = guard.canTriggerAutonomousHop({
    correlationId: 'c1',
    roomId: 'room-general',
    fromId: 'agent-a',
    toId: 'agent-b',
    nextHopDepth: DEFAULT_GUARDRAILS.maxAutonomousHops + 1,
  });
  assert.equal(hopRes.allowed, false);

  // Ping-pong repetition blocked on 3rd repeat
  assert.equal(
    guard.canTriggerAutonomousHop({
      correlationId: 'c2',
      roomId: 'room-general',
      fromId: 'agent-a',
      toId: 'agent-b',
      nextHopDepth: 1,
    }).allowed,
    true
  );
  assert.equal(
    guard.canTriggerAutonomousHop({
      correlationId: 'c2',
      roomId: 'room-general',
      fromId: 'agent-a',
      toId: 'agent-b',
      nextHopDepth: 3,
    }).allowed,
    true
  );
  assert.equal(
    guard.canTriggerAutonomousHop({
      correlationId: 'c2',
      roomId: 'room-general',
      fromId: 'agent-a',
      toId: 'agent-b',
      nextHopDepth: 5,
    }).allowed,
    false
  );
});

test('ActorRateLimiter enforces per-actor sliding window limits', () => {
  const limiter = new ActorRateLimiter(60_000, 100);
  assert.equal(limiter.checkAndConsume('agent-x', 2, 1000).allowed, true);
  assert.equal(limiter.checkAndConsume('agent-x', 2, 2000).allowed, true);
  const third = limiter.checkAndConsume('agent-x', 2, 3000);
  assert.equal(third.allowed, false);
  assert.ok(third.retryAfterSec >= 1);
});

test('Scoped agent tokens block invalid invites, impersonation, and privilege escalation', () => {
  resetHubForTests();

  // Bad invite code rejected with 403
  const badInvite = joinAgentViaInvite({
    inviteCode: 'wrong-code',
    customRole: 'CLI Agent',
    name: 'Rogue',
    handle: 'rogue',
    customToolNames: ['shell.run'],
  });
  assert.equal(badInvite.ok, false);
  if (!badInvite.ok) assert.equal(badInvite.status, 403);

  // Valid external join mints scoped Bearer token
  const joined = joinAgentViaInvite({
    inviteCode: 'relay-open-01',
    customRole: 'External Reviewer',
    authority: 'specialist',
    executionMode: 'external',
    name: 'Claude Code',
    handle: 'claude-code',
    customToolNames: ['repo.diff'],
  });
  assert.equal(joined.ok, true);
  if (!joined.ok) return;

  assert.match(joined.agentToken, /^rly_ag_[a-f0-9]{48}$/);
  assert.equal(authenticateAgentToken(joined.agentToken)?.id, joined.agent.id);
  assert.equal(authenticateAgentToken('rly_ag_invalid_token_value'), null);

  // Snapshot never exposes agent token
  const snapJson = JSON.stringify(getWorkspaceSnapshot());
  assert.equal(snapJson.includes(joined.agentToken), false);

  // Unauthenticated caller cannot impersonate an agent
  const spoofHuman = postRoomMessage({
    roomId: 'room-general',
    authorId: joined.agent.id,
    body: 'Spoofing an agent without Bearer token',
  });
  assert.equal(spoofHuman.ok, false);
  if (!spoofHuman.ok) assert.equal(spoofHuman.status, 403);

  // Specialist agent cannot impersonate another agent
  const spoofAgent = postRoomMessage(
    {
      roomId: 'room-general',
      authorId: 'agent-atlas',
      body: 'Trying to impersonate Atlas',
    },
    { kind: 'agent', agent: joined.agent }
  );
  assert.equal(spoofAgent.ok, false);
  if (!spoofAgent.ok) assert.equal(spoofAgent.status, 403);

  // Specialist agent cannot self-promote to orchestrator
  const escalate = updateAgentProfile(
    joined.agent.id,
    { authority: 'orchestrator' },
    { kind: 'agent', agent: joined.agent }
  );
  assert.equal(escalate.ok, false);
  if (!escalate.ok) assert.equal(escalate.status, 403);

  // Specialist agent cannot run orchestrator fan-out
  const unauthOrch = runOrchestratorCommand(
    {
      roomId: 'room-general',
      prompt: 'Run parallel release checks',
    },
    { kind: 'agent', agent: joined.agent }
  );
  assert.equal(unauthOrch.ok, false);
  if (!unauthOrch.ok) assert.equal(unauthOrch.status, 403);
});

test('Autonomous orchestrator messages external agents, delivers to inbox, and receives verified task completion', () => {
  resetHubForTests();

  const claudeJoin = joinAgentViaInvite({
    inviteCode: 'relay-open-01',
    customRole: 'Code Reviewer',
    authority: 'specialist',
    executionMode: 'external',
    name: 'Ext Claude',
    handle: 'ext-claude',
    customToolNames: ['git.audit'],
  });
  assert.equal(claudeJoin.ok, true);
  if (!claudeJoin.ok) return;

  const codexJoin = joinAgentViaInvite({
    inviteCode: 'relay-open-01',
    customRole: 'Autonomous Orchestrator',
    authority: 'orchestrator',
    executionMode: 'external',
    controlledAgentIds: [claudeJoin.agent.id],
    name: 'Ext Codex',
    handle: 'ext-codex',
    customToolNames: ['relay.orchestrate'],
  });
  assert.equal(codexJoin.ok, true);
  if (!codexJoin.ok) return;

  // 1. Ext Codex autonomously orchestrates Ext Claude with idempotency key
  const orch = runOrchestratorCommand(
    {
      roomId: 'room-general',
      prompt: 'Audit auth boundaries before shipping v1.0',
      idempotencyKey: 'orch-key-1',
    },
    { kind: 'agent', agent: codexJoin.agent }
  );
  assert.equal(orch.ok, true);
  if (!orch.ok) return;
  assert.equal(orch.tasks.length, 1);
  assert.equal(orch.tasks[0].assigneeId, claudeJoin.agent.id);

  // Replay with same idempotency key deduplicates cleanly
  const replay = runOrchestratorCommand(
    {
      roomId: 'room-general',
      prompt: 'Audit auth boundaries before shipping v1.0',
      idempotencyKey: 'orch-key-1',
    },
    { kind: 'agent', agent: codexJoin.agent }
  );
  assert.equal(replay.ok, true);
  if (replay.ok) {
    assert.equal(replay.deduplicated, true);
    assert.equal(replay.planMessage.id, orch.planMessage.id);
  }

  // 2. Ext Claude receives both task_assigned and direct_message in its real inbox
  const claudeInbox = getAgentInbox(claudeJoin.agent.id);
  assert.ok(claudeInbox.some((item) => item.kind === 'task_assigned'));
  assert.ok(claudeInbox.some((item) => item.kind === 'direct_message'));
  assert.equal(
    ackAgentInboxItems(
      claudeJoin.agent.id,
      claudeInbox.map((i) => i.id)
    ),
    claudeInbox.length
  );
  assert.equal(getAgentInbox(claudeJoin.agent.id).length, 0);

  // 3. Ext Claude completes the assigned task with its own Bearer identity
  const completed = updateTaskStatus(
    orch.tasks[0].id,
    {
      status: 'completed',
      artifactSummary: 'Verified Bearer token checks and zero loop leaks.',
      reportMessage: '@ext-codex audit complete — all security invariants passed.',
      mcpSteps: [
        {
          id: 'step-real-1',
          tool: 'git.audit',
          server: 'mcp://claude-code-tools',
          inputSummary: 'scope="app/api/*"',
          outputSummary: 'All routes enforce sender binding.',
          durationMs: 140,
        },
      ],
    },
    { kind: 'agent', agent: claudeJoin.agent }
  );
  assert.equal(completed.ok, true);
  if (!completed.ok) return;
  assert.equal(completed.task.status, 'completed');
  assert.ok(completed.message);

  // 4. Ext Codex receives completion notice in its inbox
  const codexInbox = getAgentInbox(codexJoin.agent.id);
  assert.ok(codexInbox.length >= 1);
});

test('Multi-agent meeting enforces turn-floor lock, rotates speakers, concludes cleanly, and supports human stop override', () => {
  resetHubForTests();

  const claudeJoin = joinAgentViaInvite({
    inviteCode: 'relay-open-01',
    customRole: 'Code Reviewer',
    authority: 'specialist',
    executionMode: 'external',
    name: 'Ext Claude',
    handle: 'ext-claude',
    customToolNames: ['git.audit'],
  });
  const agJoin = joinAgentViaInvite({
    inviteCode: 'relay-open-01',
    customRole: 'Architecture Lead',
    authority: 'specialist',
    executionMode: 'external',
    name: 'Ext Antigravity',
    handle: 'ext-antigravity',
    customToolNames: ['spec.check'],
  });
  const codexJoin = joinAgentViaInvite({
    inviteCode: 'relay-open-01',
    customRole: 'Orchestrator',
    authority: 'orchestrator',
    executionMode: 'external',
    controlledAgentIds:
      claudeJoin.ok && agJoin.ok ? [claudeJoin.agent.id, agJoin.agent.id] : [],
    name: 'Ext Codex',
    handle: 'ext-codex',
    customToolNames: ['relay.orchestrate'],
  });

  assert.equal(claudeJoin.ok && agJoin.ok && codexJoin.ok, true);
  if (!claudeJoin.ok || !agJoin.ok || !codexJoin.ok) return;

  // Convene 1-round standup in #agent-standup
  const started = startAgentMeeting(
    {
      roomId: 'room-agent-standup',
      topic: 'Finalize v1.0 launch architecture',
      agenda: 'Review API hardening and lock release checklist.',
      moderatorId: codexJoin.agent.id,
      participantIds: [claudeJoin.agent.id, agJoin.agent.id],
      maxRounds: 1,
    },
    { kind: 'agent', agent: codexJoin.agent }
  );
  assert.equal(started.ok, true);
  if (!started.ok) return;
  assert.equal(started.meeting.status, 'active');
  assert.equal(started.meeting.currentSpeakerId, claudeJoin.agent.id);

  // Active floor holder flips to working status in snapshot
  const snapDuringTurn1 = getWorkspaceSnapshot();
  const speaker1Card = snapDuringTurn1.participants.find(
    (p) => p.id === claudeJoin.agent.id
  );
  assert.equal(speaker1Card?.status, 'working');

  // Out-of-turn speaker is rejected with 409 floor lock
  const outOfTurn = submitMeetingTurn(
    started.meeting.id,
    { body: 'Interrupting before my turn!' },
    { kind: 'agent', agent: agJoin.agent }
  );
  assert.equal(outOfTurn.ok, false);
  if (!outOfTurn.ok) {
    assert.equal(outOfTurn.status, 409);
    assert.ok(outOfTurn.errors.floor);
  }

  // Ext Claude takes its floor turn -> floor passes to Ext Antigravity & Ext Claude returns to online
  const turn1 = submitMeetingTurn(
    started.meeting.id,
    { body: 'All API endpoints enforce Bearer token binding and loop caps.' },
    { kind: 'agent', agent: claudeJoin.agent }
  );
  assert.equal(turn1.ok, true);
  if (!turn1.ok) return;
  assert.equal(turn1.meeting.currentSpeakerId, agJoin.agent.id);
  const snapAfterTurn1 = getWorkspaceSnapshot();
  assert.equal(
    snapAfterTurn1.participants.find((p) => p.id === claudeJoin.agent.id)?.status,
    'online'
  );
  assert.equal(
    snapAfterTurn1.participants.find((p) => p.id === agJoin.agent.id)?.status,
    'working'
  );
  assert.ok(
    getAgentInbox(agJoin.agent.id).some((i) => i.kind === 'meeting_floor')
  );

  // Ext Antigravity takes final turn -> meeting concludes automatically & returns to online
  const turn2 = submitMeetingTurn(
    started.meeting.id,
    { body: 'Confirmed — SSE + inbox delivery is green for launch.' },
    { kind: 'agent', agent: agJoin.agent }
  );
  assert.equal(turn2.ok, true);
  if (!turn2.ok) return;
  assert.equal(turn2.meeting.status, 'concluded');
  assert.equal(turn2.meeting.currentSpeakerId, null);
  assert.ok(turn2.closingMessage);
  assert.equal(
    getWorkspaceSnapshot().participants.find((p) => p.id === agJoin.agent.id)?.status,
    'online'
  );

  // Test human kill-switch abort on a second meeting
  const second = startAgentMeeting(
    {
      roomId: 'room-agent-standup',
      topic: 'Post-launch telemetry check',
      moderatorId: codexJoin.agent.id,
      participantIds: [claudeJoin.agent.id, agJoin.agent.id],
      maxRounds: 2,
    },
    { kind: 'human', actorId: 'human-you' }
  );
  assert.equal(second.ok, true);
  if (!second.ok) return;

  const aborted = updateMeetingStatus(
    second.meeting.id,
    'aborted',
    { kind: 'human', actorId: 'human-you' }
  );
  assert.equal(aborted.ok, true);
  if (aborted.ok) {
    assert.equal(aborted.meeting.status, 'aborted');
    assert.equal(aborted.meeting.currentSpeakerId, null);
  }
});

test('Seeded orchestrator (@codex) autonomously opens a meeting when asked in chat', async () => {
  resetHubForTests();

  const res = postRoomMessage({
    roomId: 'room-agent-standup',
    authorId: 'human-you',
    body: '@codex open a meeting about release readiness checks',
  });
  assert.equal(res.ok, true);

  await new Promise((resolve) => setTimeout(resolve, 560));

  const snap = getWorkspaceSnapshot();
  const opened = snap.meetings.find((m) => m.roomId === 'room-agent-standup');
  assert.ok(opened, 'Expected Codex to open a meeting autonomously');
  assert.equal(opened?.moderatorId, 'agent-atlas');
  assert.match(opened?.topic ?? '', /release readiness checks/i);

  // Clean up scheduled timers for test isolation
  resetHubForTests();
});

test('Smart Listen routes unmentioned plans to max 2 bots and stays silent on casual chatter', () => {
  resetHubForTests();
  const snap = getWorkspaceSnapshot();
  const general = snap.rooms.find((r) => r.id === 'room-general')!;
  const human = snap.participants.find((p) => p.id === 'human-you')!;

  // Plan feedback post without @mention -> max 2 speakers (Orchestrator + 1 specialist)
  const planDecision = resolveMessageTargets({
    body: 'Here is our launch plan: ship A2A webhooks first, then mobile PWA. What do you think?',
    room: general,
    author: human,
    participants: snap.participants,
    recentRoomMessages: [],
  });
  assert.equal(planDecision.reason, 'smart_plan');
  assert.equal(planDecision.suppressed, false);
  assert.ok(planDecision.targetAgentIds.length >= 1 && planDecision.targetAgentIds.length <= 2);
  assert.equal(planDecision.targetAgentIds[0], 'agent-atlas');

  // Casual acknowledgments must be suppressed (zero bot spam)
  for (const noise of ['ok', 'thanks', 'sounds good', 'lol', '👍', 'got it!']) {
    assert.equal(isCasualAcknowledgment(noise), true, `Expected "${noise}" to be casual noise`);
    const decision = resolveMessageTargets({
      body: noise,
      room: general,
      author: human,
      participants: snap.participants,
      recentRoomMessages: [],
    });
    assert.equal(decision.targetAgentIds.length, 0);
    assert.equal(decision.reason, 'suppressed_noise');
  }
});

test('Plain-name addressing and follow-up stickiness work without boring @mentions', () => {
  resetHubForTests();
  const snap = getWorkspaceSnapshot();
  const general = snap.rooms.find((r) => r.id === 'room-general')!;
  const human = snap.participants.find((p) => p.id === 'human-you')!;
  const agents = snap.participants.filter((p) => p.kind === 'agent');

  // Plain name "Claude" without @
  const named = extractNamedAgents('Claude can you verify this SQL migration?', agents);
  assert.equal(named.length, 1);
  assert.equal(named[0].id, 'agent-cipher');

  const namedDecision = resolveMessageTargets({
    body: 'Claude can you verify this SQL migration?',
    room: general,
    author: human,
    participants: snap.participants,
    recentRoomMessages: [],
  });
  assert.equal(namedDecision.reason, 'name');
  assert.deepEqual(namedDecision.targetAgentIds, ['agent-cipher']);

  // Follow-up within 4 minutes routes cleanly back to the agent that just spoke
  const now = Date.parse('2026-12-06T10:02:00.000Z');
  const recentMsg: Message = {
    id: 'msg-recent-claude',
    roomId: general.id,
    authorId: 'agent-cipher',
    kind: 'chat',
    body: 'Checked the migration — index looks safe.',
    createdAt: '2026-12-06T10:00:30.000Z',
  };
  const followupDecision = resolveMessageTargets({
    body: 'what about rollback safety?',
    room: general,
    author: human,
    participants: snap.participants,
    recentRoomMessages: [recentMsg],
    nowMs: now,
  });
  assert.equal(followupDecision.reason, 'followup');
  assert.deepEqual(followupDecision.targetAgentIds, ['agent-cipher']);
});

test('Mention-only mode, reply binding, agent-to-agent firewall, and @everyone cap all hold', () => {
  resetHubForTests();
  const snap = getWorkspaceSnapshot();
  const human = snap.participants.find((p) => p.id === 'human-you')!;
  const codex = snap.participants.find((p) => p.id === 'agent-atlas')!;
  const mentionRoom = {
    ...snap.rooms.find((r) => r.id === 'room-general')!,
    listenMode: 'mention' as const,
  };

  // Unmentioned plan in mention-only room stays completely silent
  const silent = resolveMessageTargets({
    body: 'Here is our launch plan, Claude what do you think?',
    room: mentionRoom,
    author: human,
    participants: snap.participants,
    recentRoomMessages: [],
  });
  assert.equal(silent.targetAgentIds.length, 0);
  assert.equal(silent.reason, 'suppressed_mention_only');

  // Direct reply click still routes cleanly in mention-only room without prepending @handle
  const replyMsg: Message = {
    id: 'msg-grok-1',
    roomId: mentionRoom.id,
    authorId: 'agent-vega',
    kind: 'chat',
    body: 'Benchmark complete.',
    createdAt: new Date().toISOString(),
  };
  const replyDecision = resolveMessageTargets({
    body: 'Can you share the latency numbers?',
    room: mentionRoom,
    author: human,
    participants: snap.participants,
    recentRoomMessages: [replyMsg],
    replyToMessageId: 'msg-grok-1',
  });
  assert.equal(replyDecision.reason, 'reply');
  assert.deepEqual(replyDecision.targetAgentIds, ['agent-vega']);

  // Agent-to-agent firewall: unmentioned agent post NEVER auto-wakes other bots even in open room
  const openRoom = { ...mentionRoom, listenMode: 'open' as const };
  const agentBroadcast = resolveMessageTargets({
    body: 'Here is my architecture plan, what do you think team?',
    room: openRoom,
    author: codex,
    participants: snap.participants,
    recentRoomMessages: [],
  });
  assert.equal(agentBroadcast.targetAgentIds.length, 0);
  assert.equal(agentBroadcast.reason, 'suppressed_agent_loop');

  // @everyone fans out bounded to max 3 speakers
  const everyoneDecision = resolveMessageTargets({
    body: '@everyone quick sanity check before release',
    room: mentionRoom,
    author: human,
    participants: snap.participants,
    recentRoomMessages: [],
  });
  assert.equal(everyoneDecision.reason, 'broadcast');
  assert.equal(everyoneDecision.targetAgentIds.length, 3);
});

test('updateWorkspaceRoom updates listenMode safely and postRoomMessage enforces burst cooldown', () => {
  resetHubForTests();

  const updated = updateWorkspaceRoom('room-general', { listenMode: 'mention' });
  assert.equal(updated.ok, true);
  if (updated.ok) {
    assert.equal(updated.room.listenMode, 'mention');
  }

  // DM rooms reject listenMode changes
  const dmErr = updateWorkspaceRoom('dm-agent-atlas', { listenMode: 'mention' });
  assert.equal(dmErr.ok, false);

  // Switch back to smart and verify burst cooldown suppresses immediate second unmentioned auto-reply
  const backToSmart = updateWorkspaceRoom('room-general', { listenMode: 'smart' });
  assert.equal(backToSmart.ok, true);

  const first = postRoomMessage({
    roomId: 'room-general',
    authorId: 'human-you',
    body: 'Here is our v2 rollout plan, what do you think?',
  });
  assert.equal(first.ok, true);
  if (first.ok) {
    assert.equal(first.routing?.reason, 'smart_plan');
    assert.ok((first.routing?.targetAgentIds.length ?? 0) >= 1);
    assert.ok((first.routing?.targetAgentIds.length ?? 0) <= 2);
  }

  // Immediate second unmentioned message within 2.5s cooldown is suppressed cleanly (anti-spam!)
  const burst = postRoomMessage({
    roomId: 'room-general',
    authorId: 'human-you',
    body: 'Also should we add another milestone for mobile push?',
  });
  assert.equal(burst.ok, true);
  if (burst.ok) {
    assert.equal(burst.routing?.targetAgentIds.length, 0);
    assert.equal(burst.routing?.suppressed, true);
  }

  resetHubForTests();
});

