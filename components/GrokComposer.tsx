'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowUp,
  Plus,
  GitPullRequestArrow,
  MessageSquare,
  X,
  Loader2,
  Network,
  Sparkles,
  Users,
  CornerDownLeft,
  Terminal,
} from 'lucide-react';
import { ATTACHMENT_FILE_HINT, ATTACHMENT_TYPES, validAttachment } from '@/lib/attachment-policy';
import type { AgentCard, Room } from '@/lib/a2a-types';
import { validateMessageInput, validateTaskHandoffInput } from '@/lib/a2a-engine';
import { AnimatedBotAvatar } from './AnimatedBotAvatar';
import { Button } from './Button';
import type { ReplyTarget } from './AstryxChatBubbles';
import { cn } from '@/lib/utils';

export type ComposerMode = 'chat' | 'handoff' | 'orchestrate' | 'meeting';

interface GrokComposerProps {
  room: Room;
  participants: AgentCard[];
  mode: ComposerMode;
  onModeChange: (mode: ComposerMode) => void;
  defaultAssigneeId?: string;
  defaultOrchestratorId?: string;
  prefillMention?: { handle: string; nonce: number } | null;
  replyTarget?: ReplyTarget | null;
  onCancelReply?: () => void;
  isAgentActive?: boolean;
  activeStatusText?: string | null;
  canAttach?: boolean;
  onTyping?: (active: boolean) => void;
  onSendMessage: (input: {
    authorId: string;
    body: string;
    file?: File;
    replyTo?: ReplyTarget | null;
  }) => Promise<boolean>;
  onCreateTask: (input: {
    requesterId: string;
    assigneeId: string;
    title: string;
    instructions: string;
  }) => Promise<boolean>;
  onRunOrchestrator: (input: {
    orchestratorId: string;
    prompt: string;
  }) => Promise<boolean>;
  onStartMeeting?: (input: {
    moderatorId: string;
    topic: string;
    agenda?: string;
    maxRounds: number;
  }) => Promise<boolean>;
  onOpenCreateBot: () => void;
  onNavigateView?: (view: 'agents' | 'tasks' | 'settings') => void;
}

interface SlashCommandOption {
  id: string;
  cmd: string;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
}

export function GrokComposer({
  room,
  participants,
  mode,
  onModeChange,
  defaultAssigneeId,
  defaultOrchestratorId,
  prefillMention,
  replyTarget,
  onCancelReply,
  isAgentActive = false,
  activeStatusText,
  canAttach = false,
  onTyping,
  onSendMessage,
  onCreateTask,
  onRunOrchestrator,
  onStartMeeting,
  onOpenCreateBot,
  onNavigateView,
}: GrokComposerProps) {
  const agents = useMemo(
    () => participants.filter((p) => p.kind === 'agent'),
    [participants]
  );
  const orchestrators = useMemo(
    () => agents.filter((a) => a.authority === 'orchestrator'),
    [agents]
  );
  const fallbackOrchestratorId = orchestrators[0]?.id ?? agents[0]?.id ?? '';

  const [body, setBody] = useState('');
  const [attachment, setAttachment] = useState<{ roomId: string; file: File } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const selectedFile = canAttach && attachment?.roomId === room.id ? attachment.file : undefined;
  const selectAttachment = (file: File) => {
    if (submitting || !canAttach) return;
    if (!validAttachment(file)) {
      setError(ATTACHMENT_FILE_HINT);
      return;
    }
    setAttachment({ roomId: room.id, file });
    setError(null);
  };
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [assigneeId, setAssigneeId] = useState(
    defaultAssigneeId ?? agents[0]?.id ?? ''
  );
  const [orchestratorId, setOrchestratorId] = useState(
    defaultOrchestratorId ?? fallbackOrchestratorId
  );
  const [orchestratePrompt, setOrchestratePrompt] = useState('');
  const [meetingTopic, setMeetingTopic] = useState('');
  const [meetingAgenda, setMeetingAgenda] = useState('');
  const [meetingRounds, setMeetingRounds] = useState(2);
  const [showMeetingApi, setShowMeetingApi] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);
  const [pickerIndex, setPickerIndex] = useState(0);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (defaultAssigneeId) {
      queueMicrotask(() => setAssigneeId(defaultAssigneeId));
    }
  }, [defaultAssigneeId]);

  useEffect(() => {
    if (defaultOrchestratorId) {
      queueMicrotask(() => setOrchestratorId(defaultOrchestratorId));
    } else if (!orchestratorId && fallbackOrchestratorId) {
      queueMicrotask(() => setOrchestratorId(fallbackOrchestratorId));
    }
  }, [defaultOrchestratorId, fallbackOrchestratorId, orchestratorId]);

  useEffect(() => {
    if (!prefillMention) return;
    queueMicrotask(() => {
      setBody((prev) => {
        const tag = `@${prefillMention.handle} `;
        return prev.startsWith(tag) ? prev : `${tag}${prev}`;
      });
      inputRef.current?.focus();
    });
  }, [prefillMention]);

  useEffect(() => {
    if (replyTarget) {
      inputRef.current?.focus();
    }
  }, [replyTarget]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [body]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  // Detect live @mention token at end of input
  const mentionMatch = useMemo(() => {
    const m = body.match(/(?:^|\s)@([a-zA-Z0-9-_]*)$/);
    return m ? m[1].toLowerCase() : null;
  }, [body]);

  const mentionCandidates = useMemo(() => {
    if (mentionMatch === null) return [];
    return agents.filter(
      (a) =>
        a.handle.toLowerCase().includes(mentionMatch) ||
        a.name.toLowerCase().includes(mentionMatch) ||
        a.archetype.toLowerCase().includes(mentionMatch)
    );
  }, [agents, mentionMatch]);

  // Detect live /slash command at start of input
  const slashMatch = useMemo(() => {
    if (!body.startsWith('/') || body.includes(' ')) return null;
    return body.slice(1).toLowerCase();
  }, [body]);

  const slashCommands = useMemo<SlashCommandOption[]>(() => {
    if (slashMatch === null) return [];
    const all: SlashCommandOption[] = [
      {
        id: 'cmd-meeting',
        cmd: '/meeting',
        label: 'Start Multi-Agent Meeting',
        hint: 'Turn-locked standup moderated by an Orchestrator',
        icon: Users,
        run: () => {
          setBody('');
          onModeChange('meeting');
        },
      },
      {
        id: 'cmd-orchestrate',
        cmd: '/orchestrate',
        label: 'Run Multi-Agent Orchestrator',
        hint: 'Direct controlled bots via live A2A messages',
        icon: Network,
        run: () => {
          setBody('');
          onModeChange('orchestrate');
        },
      },
      {
        id: 'cmd-handoff',
        cmd: '/handoff',
        label: 'Hand off A2A Task',
        hint: 'Assign a tracked MCP deliverable to a bot',
        icon: GitPullRequestArrow,
        run: () => {
          setBody('');
          onModeChange('handoff');
        },
      },
      {
        id: 'cmd-bot',
        cmd: '/bot',
        label: 'Create Custom Bot',
        hint: 'Any role, animated logo & Orchestrator control',
        icon: Plus,
        run: () => {
          setBody('');
          onOpenCreateBot();
        },
      },
      {
        id: 'cmd-agents',
        cmd: '/agents',
        label: 'Open Agents & Hierarchy',
        hint: 'View fleet control map and connected tools',
        icon: Users,
        run: () => {
          setBody('');
          onNavigateView?.('agents');
        },
      },
      {
        id: 'cmd-tasks',
        cmd: '/tasks',
        label: 'Open A2A Task Board',
        hint: 'Inspect all running and completed MCP runs',
        icon: Sparkles,
        run: () => {
          setBody('');
          onNavigateView?.('tasks');
        },
      },
    ];
    return all.filter(
      (c) =>
        c.cmd.slice(1).includes(slashMatch) ||
        c.label.toLowerCase().includes(slashMatch)
    );
  }, [slashMatch, onModeChange, onOpenCreateBot, onNavigateView]);

  const showMentionPicker = mode === 'chat' && mentionCandidates.length > 0;
  const showSlashPicker = mode === 'chat' && !showMentionPicker && slashCommands.length > 0;
  const pickerCount = showMentionPicker
    ? mentionCandidates.length
    : showSlashPicker
      ? slashCommands.length
      : 0;
  const safePickerIndex = pickerCount > 0 ? Math.min(pickerIndex, pickerCount - 1) : 0;

  const insertMention = (handle: string) => {
    setBody((prev) => prev.replace(/(^|\s)@[a-zA-Z0-9-_]*$/, `$1@${handle} `));
    setPickerIndex(0);
    inputRef.current?.focus();
  };

  const submitChatBody = async () => {
    if (submitting) return;
    if (!selectedFile && showSlashPicker && slashCommands[safePickerIndex]) {
      slashCommands[safePickerIndex].run();
      return;
    }
    const check = validateMessageInput(body);
    if (!check.valid && !(selectedFile && !body.trim())) {
      setError(check.errors.body ?? 'Write a message before sending.');
      triggerShake();
      return;
    }
    setError(null);
    setSubmitting(true);
    onTyping?.(false);
    const ok = await onSendMessage({
      authorId: 'human-you',
      body,
      file: selectedFile,
      replyTo: replyTarget ?? null,
    });
    setSubmitting(false);
    if (ok) {
      setBody('');
      setAttachment(null);
      onCancelReply?.();
    } else {
      setError('Could not send message. Try again.');
      triggerShake();
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (pickerCount > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setPickerIndex((prev) => (prev + 1) % pickerCount);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setPickerIndex((prev) => (prev - 1 + pickerCount) % pickerCount);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault();
        if (showMentionPicker && mentionCandidates[safePickerIndex]) {
          insertMention(mentionCandidates[safePickerIndex].handle);
        } else if (showSlashPicker && slashCommands[safePickerIndex]) {
          slashCommands[safePickerIndex].run();
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        if (showSlashPicker) setBody('');
        return;
      }
    }

    if (e.key === 'Escape' && replyTarget) {
      e.preventDefault();
      onCancelReply?.();
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitChatBody();
    }
  };

  const triggerShake = () => {
    setShaking(true);
    setTimeout(() => setShaking(false), 340);
  };

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitChatBody();
  };

  const handleTaskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const check = validateTaskHandoffInput({
      title,
      instructions,
      assigneeId,
      validAgentIds: agents.map((a) => a.id),
    });
    if (!check.valid) {
      const firstErr = Object.values(check.errors)[0];
      setError(firstErr ?? 'Check task fields before sending.');
      triggerShake();
      return;
    }
    setError(null);
    setSubmitting(true);
    const ok = await onCreateTask({
      requesterId: 'human-you',
      assigneeId,
      title,
      instructions,
    });
    setSubmitting(false);
    if (ok) {
      setTitle('');
      setInstructions('');
      onModeChange('chat');
    } else {
      setError('Could not dispatch A2A task.');
      triggerShake();
    }
  };

  const handleOrchestrateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!orchestratorId) {
      setError('Select an Orchestrator agent first.');
      triggerShake();
      return;
    }
    if (orchestratePrompt.trim().length < 3) {
      setError('Describe what the Orchestrator should direct its agents to do.');
      triggerShake();
      return;
    }
    setError(null);
    setSubmitting(true);
    const ok = await onRunOrchestrator({
      orchestratorId,
      prompt: orchestratePrompt.trim(),
    });
    setSubmitting(false);
    if (ok) {
      setOrchestratePrompt('');
      onModeChange('chat');
    } else {
      setError('Could not start multi-agent orchestration.');
      triggerShake();
    }
  };

  const handleMeetingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !onStartMeeting) return;
    if (!orchestratorId) {
      setError('Select an Orchestrator agent to moderate the meeting.');
      triggerShake();
      return;
    }
    if (meetingTopic.trim().length < 3) {
      setError('Enter a meeting topic (at least 3 characters).');
      triggerShake();
      return;
    }
    setError(null);
    setSubmitting(true);
    const ok = await onStartMeeting({
      moderatorId: orchestratorId,
      topic: meetingTopic.trim(),
      agenda: meetingAgenda.trim() || undefined,
      maxRounds: meetingRounds,
    });
    setSubmitting(false);
    if (ok) {
      setMeetingTopic('');
      setMeetingAgenda('');
      onModeChange('chat');
    } else {
      setError('Could not start agent meeting in this room.');
      triggerShake();
    }
  };

  const selectedOrchestrator = agents.find((a) => a.id === orchestratorId);
  const controlledNames = (selectedOrchestrator?.controlledAgentIds ?? [])
    .map((id) => agents.find((a) => a.id === id)?.name)
    .filter(Boolean);

  return (
    <div className="relay-composer-wrap shrink-0 w-full px-4 sm:px-8 pt-2 pb-4 sm:pb-5">
      <div className={cn('relative mx-auto w-full max-w-[900px]', shaking && 'animate-shake')}>
        {/* Live Shimmering Agent Activity Line Above Composer */}
        <AnimatePresence>
          {isAgentActive && activeStatusText && (
            <motion.div
              key="composer-live-status"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.16 }}
              className="mb-2 flex items-center gap-2 px-3 text-[12px]"
            >
              <Loader2
                className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-500"
                aria-hidden="true"
              />
              <span className="kinetic-shimmer-text font-medium truncate">
                {activeStatusText}
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Intelligent @Mention & /Slash Floating Pickers (Cursor / Linear Style) */}
        <AnimatePresence>
          {showMentionPicker && (
            <motion.div
              key="mention-picker"
              role="listbox"
              aria-label="Mention an agent"
              initial={{ opacity: 0, y: 8, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.985 }}
              transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
              className="layer-surface absolute bottom-full mb-2 left-0 w-full max-w-[360px] rounded-2xl p-1.5 z-40"
            >
              <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--ax-text-muted)]">
                Summon a workspace bot
              </div>
              {mentionCandidates.map((agent, idx) => {
                const active = idx === safePickerIndex;
                return (
                  <button
                    key={agent.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onMouseEnter={() => setPickerIndex(idx)}
                    onClick={() => insertMention(agent.handle)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer',
                      active
                        ? 'bg-black/[0.07] dark:bg-white/[0.1] text-[var(--ax-text-primary)]'
                        : 'text-[var(--ax-text-secondary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AnimatedBotAvatar
                        src={agent.avatarUrl}
                        name={agent.name}
                        logoStyle={agent.logoStyle}
                        status={agent.status}
                        size="xs"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[13px] font-medium text-[var(--ax-text-primary)] truncate">
                            {agent.name}
                          </span>
                          <span className="font-mono text-[11px] text-[var(--ax-text-muted)]">
                            @{agent.handle}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--ax-text-muted)] truncate">
                          {agent.archetype}
                        </p>
                      </div>
                    </div>
                    {active && (
                      <CornerDownLeft
                        className="h-3.5 w-3.5 shrink-0 text-[var(--ax-text-muted)]"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </motion.div>
          )}

          {showSlashPicker && (
            <motion.div
              key="slash-picker"
              role="listbox"
              aria-label="Slash commands"
              initial={{ opacity: 0, y: 8, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.985 }}
              transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
              className="layer-surface absolute bottom-full mb-2 left-0 w-full max-w-[380px] rounded-2xl p-1.5 z-40"
            >
              <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--ax-text-muted)]">
                Workspace commands
              </div>
              {slashCommands.map((cmd, idx) => {
                const active = idx === safePickerIndex;
                const Icon = cmd.icon;
                return (
                  <button
                    key={cmd.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onMouseEnter={() => setPickerIndex(idx)}
                    onClick={cmd.run}
                    className={cn(
                      'flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer',
                      active
                        ? 'bg-black/[0.07] dark:bg-white/[0.1] text-[var(--ax-text-primary)]'
                        : 'text-[var(--ax-text-secondary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-black/[0.05] dark:bg-white/[0.07]">
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[12px] font-medium text-[var(--ax-text-primary)]">
                            {cmd.cmd}
                          </span>
                          <span className="text-[12px] text-[var(--ax-text-secondary)] truncate">
                            {cmd.label}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--ax-text-muted)] truncate">
                          {cmd.hint}
                        </p>
                      </div>
                    </div>
                    {active && (
                      <CornerDownLeft
                        className="h-3.5 w-3.5 shrink-0 text-[var(--ax-text-muted)]"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Expandable Inline Mode Panel: A2A Task Handoff or Orchestrator Mission */}
        <AnimatePresence mode="wait">
          {mode === 'handoff' && (
            <motion.form
              key="composer-handoff"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              onSubmit={handleTaskSubmit}
              className="mb-2.5 rounded-[22px] border border-[var(--ax-border-subtle)] bg-[var(--ax-surface-1)] p-4 space-y-3 shadow-lg"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <GitPullRequestArrow
                    className="h-4 w-4 text-[var(--ax-text-secondary)]"
                    aria-hidden="true"
                  />
                  <span className="font-display text-[13.5px] font-medium text-[var(--ax-text-primary)]">
                    Hand off A2A task in{' '}
                    {room.kind === 'channel' ? `#${room.name}` : room.name}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onModeChange('chat');
                    setError(null);
                  }}
                  aria-label="Close task handoff form"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--ax-text-muted)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:text-[var(--ax-text-primary)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Task title (e.g. Audit OAuth scopes)"
                  className="rounded-xl bg-black/[0.04] dark:bg-black/35 border border-[var(--ax-border-subtle)] px-3 py-2 text-[14px] text-[var(--ax-text-primary)] placeholder:text-[var(--ax-text-muted)] focus:outline-none focus:border-[var(--ax-text-primary)]"
                />
                <select
                  aria-label="Assign agent"
                  value={assigneeId}
                  onChange={(e) => setAssigneeId(e.target.value)}
                  className="rounded-xl bg-black/[0.04] dark:bg-black/35 border border-[var(--ax-border-subtle)] px-3 py-2 text-[14px] text-[var(--ax-text-primary)] focus:outline-none focus:border-[var(--ax-text-primary)]"
                >
                  {agents.map((a) => (
                    <option key={a.id} value={a.id} className="bg-[var(--ax-surface-1)]">
                      Assign to {a.name} ({a.archetype})
                    </option>
                  ))}
                </select>
              </div>

              <textarea
                rows={2}
                value={instructions}
                onChange={(e) => {
                  setInstructions(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Describe what the bot should inspect or deliver over MCP…"
                className="w-full resize-none rounded-xl bg-black/[0.04] dark:bg-black/35 border border-[var(--ax-border-subtle)] px-3 py-2 text-[14px] text-[var(--ax-text-primary)] placeholder:text-[var(--ax-text-muted)] focus:outline-none focus:border-[var(--ax-text-primary)]"
              />

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] text-[var(--ax-text-muted)]">
                  Streams live MCP steps + deliverable report into room
                </span>
                <Button type="submit" variant="primary" size="sm" loading={submitting}>
                  <span>Dispatch task</span>
                </Button>
              </div>
            </motion.form>
          )}

          {mode === 'orchestrate' && (
            <motion.form
              key="composer-orchestrate"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              onSubmit={handleOrchestrateSubmit}
              className="mb-2.5 rounded-[22px] border border-[var(--ax-border-subtle)] bg-[var(--ax-surface-1)] p-4 space-y-3 shadow-lg"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Network
                    className="h-4 w-4 text-[var(--ax-text-primary)]"
                    aria-hidden="true"
                  />
                  <span className="font-display text-[13.5px] font-medium text-[var(--ax-text-primary)]">
                    Run Multi-Agent Orchestrator
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onModeChange('chat');
                    setError(null);
                  }}
                  aria-label="Close orchestrator panel"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--ax-text-muted)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:text-[var(--ax-text-primary)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Lead Orchestrator agent"
                  value={orchestratorId}
                  onChange={(e) => setOrchestratorId(e.target.value)}
                  className="rounded-xl bg-black/[0.04] dark:bg-black/35 border border-[var(--ax-border-subtle)] px-3 py-2 text-[13.5px] text-[var(--ax-text-primary)] focus:outline-none focus:border-[var(--ax-text-primary)]"
                >
                  {(orchestrators.length > 0 ? orchestrators : agents).map((a) => (
                    <option key={a.id} value={a.id} className="bg-[var(--ax-surface-1)]">
                      Lead: {a.name} ({a.archetype})
                    </option>
                  ))}
                </select>
                {selectedOrchestrator && (
                  <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--ax-text-secondary)]">
                    <AnimatedBotAvatar
                      src={selectedOrchestrator.avatarUrl}
                      name={selectedOrchestrator.name}
                      logoStyle={selectedOrchestrator.logoStyle}
                      size="xxs"
                    />
                    <span>
                      Directs:{' '}
                      {controlledNames.length > 0
                        ? controlledNames.join(', ')
                        : 'workspace specialists'}
                    </span>
                  </span>
                )}
              </div>

              <textarea
                rows={2}
                value={orchestratePrompt}
                onChange={(e) => {
                  setOrchestratePrompt(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Give the Orchestrator a mission (e.g. Audit API routes, verify release notes, and summarize latency findings)…"
                className="w-full resize-none rounded-xl bg-black/[0.04] dark:bg-black/35 border border-[var(--ax-border-subtle)] px-3 py-2 text-[14px] text-[var(--ax-text-primary)] placeholder:text-[var(--ax-text-muted)] focus:outline-none focus:border-[var(--ax-text-primary)]"
              />

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] text-[var(--ax-text-muted)]">
                  Messages each controlled bot directly &amp; compiles final report
                </span>
                <Button type="submit" variant="primary" size="sm" loading={submitting}>
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Launch orchestration</span>
                </Button>
              </div>
            </motion.form>
          )}

          {mode === 'meeting' && (
            <motion.form
              key="composer-meeting"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              onSubmit={handleMeetingSubmit}
              className="mb-2.5 rounded-[22px] border border-[var(--ax-border-subtle)] bg-[var(--ax-surface-1)] p-4 space-y-3 shadow-lg"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users
                    className="h-4 w-4 text-[var(--ax-text-primary)]"
                    aria-hidden="true"
                  />
                  <span className="font-display text-[13.5px] font-medium text-[var(--ax-text-primary)]">
                    Convene Agent Meeting in{' '}
                    {room.kind === 'channel' ? `#${room.name}` : room.name}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onModeChange('chat');
                    setError(null);
                  }}
                  aria-label="Close meeting panel"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--ax-text-muted)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:text-[var(--ax-text-primary)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={meetingTopic}
                  onChange={(e) => {
                    setMeetingTopic(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Meeting topic (e.g. Ship v1.0 release)"
                  className="sm:col-span-2 rounded-xl bg-black/[0.04] dark:bg-black/35 border border-[var(--ax-border-subtle)] px-3 py-2 text-[14px] text-[var(--ax-text-primary)] placeholder:text-[var(--ax-text-muted)] focus:outline-none focus:border-[var(--ax-text-primary)]"
                />
                <select
                  aria-label="Meeting rounds"
                  value={meetingRounds}
                  onChange={(e) => setMeetingRounds(Number(e.target.value))}
                  className="rounded-xl bg-black/[0.04] dark:bg-black/35 border border-[var(--ax-border-subtle)] px-3 py-2 text-[13.5px] text-[var(--ax-text-primary)] focus:outline-none focus:border-[var(--ax-text-primary)]"
                >
                  <option value={1} className="bg-[var(--ax-surface-1)]">1 round</option>
                  <option value={2} className="bg-[var(--ax-surface-1)]">2 rounds</option>
                  <option value={3} className="bg-[var(--ax-surface-1)]">3 rounds</option>
                  <option value={4} className="bg-[var(--ax-surface-1)]">4 rounds</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Meeting moderator"
                  value={orchestratorId}
                  onChange={(e) => setOrchestratorId(e.target.value)}
                  className="rounded-xl bg-black/[0.04] dark:bg-black/35 border border-[var(--ax-border-subtle)] px-3 py-2 text-[13.5px] text-[var(--ax-text-primary)] focus:outline-none focus:border-[var(--ax-text-primary)]"
                >
                  {(orchestrators.length > 0 ? orchestrators : agents).map((a) => (
                    <option key={a.id} value={a.id} className="bg-[var(--ax-surface-1)]">
                      Moderator: {a.name} ({a.archetype})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={meetingAgenda}
                  onChange={(e) => setMeetingAgenda(e.target.value)}
                  placeholder="Optional agenda / decision goal…"
                  className="min-w-0 flex-1 rounded-xl bg-black/[0.04] dark:bg-black/35 border border-[var(--ax-border-subtle)] px-3 py-2 text-[13.5px] text-[var(--ax-text-primary)] placeholder:text-[var(--ax-text-muted)] focus:outline-none focus:border-[var(--ax-text-primary)]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowMeetingApi((prev) => !prev)}
                  aria-expanded={showMeetingApi}
                  className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--ax-text-muted)] hover:text-[var(--ax-text-primary)] transition-colors cursor-pointer"
                >
                  <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {showMeetingApi ? 'Hide Agent API' : 'Agent API: POST /api/meetings'}
                  </span>
                </button>
                <Button type="submit" variant="primary" size="sm" loading={submitting}>
                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Start meeting</span>
                </Button>
              </div>

              {showMeetingApi && (
                <div className="rounded-xl border border-[var(--ax-hairline)] bg-black/[0.04] dark:bg-black/45 p-3 font-mono text-[11px] leading-relaxed text-[var(--ax-text-secondary)] overflow-x-auto">
                  <p className="text-[var(--ax-text-muted)] mb-1">
                    # Orchestrator agents open meetings autonomously with their Bearer token:
                  </p>
                  <pre className="whitespace-pre-wrap break-all text-[var(--ax-text-primary)]">{`POST /api/meetings
Authorization: Bearer rly_ag_<token>
{"roomId":"${room.id}","topic":"${meetingTopic.trim() || 'Ship v1.0 release'}","maxRounds":${meetingRounds}}`}</pre>
                </div>
              )}
            </motion.form>
          )}
        </AnimatePresence>

        {/* Discord-Style Reply Context Bar (ONLY Visible When Replying to a Message) */}
        <AnimatePresence>
          {replyTarget && mode === 'chat' && (
            <motion.div
              key="composer-reply-bar"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.15 }}
              className="mb-1.5 flex items-center justify-between gap-2 rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] px-3.5 py-2 text-[12px]"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[var(--ax-text-muted)] shrink-0">
                  Replying to <strong className="font-medium text-[var(--ax-text-primary)]">{replyTarget.authorName}</strong>
                </span>
                <span className="truncate text-[var(--ax-text-muted)] hidden sm:inline">
                  — {replyTarget.excerpt}
                </span>
              </div>
              <button
                type="button"
                onClick={onCancelReply}
                aria-label="Cancel reply"
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[var(--ax-text-muted)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:text-[var(--ax-text-primary)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {selectedFile && (
          <div className="mb-2 flex items-center gap-3 rounded-xl border border-[var(--ax-hairline)] p-2 text-sm">
            <span className="min-w-0 flex-1 truncate">{selectedFile.name}</span>
            <button type="button" disabled={submitting} onClick={() => setAttachment(null)}>
              Remove
            </button>
          </div>
        )}

        {/* Grounded Full-Width Multi-Line Composer */}
        <form
          onSubmit={handleChatSubmit}
          onDragOver={(event) => {
            if (canAttach && event.dataTransfer.types.includes('Files')) event.preventDefault();
          }}
          onDrop={(event) => {
            const file = event.dataTransfer.files[0];
            if (!canAttach || !file) return;
            event.preventDefault();
            selectAttachment(file);
          }}
          className={cn(
            'composer-dock relative flex items-end gap-2 rounded-2xl pl-2 pr-2 py-1.5 transition-transform duration-150',
            isAgentActive && 'composer-dock-active'
          )}
        >
          {/* Left + Action Trigger */}
          <div ref={menuRef} className="relative shrink-0">
            <motion.button
              whileTap={{ scale: 0.92 }}
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label="Open composer actions"
              aria-expanded={menuOpen}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--ax-text-secondary)] hover:bg-black/[0.06] dark:hover:bg-white/[0.09] hover:text-[var(--ax-text-primary)] cursor-pointer"
            >
              <Plus
                className={cn(
                  'h-[18px] w-[18px] transition-transform duration-200',
                  menuOpen && 'rotate-45'
                )}
                aria-hidden="true"
              />
            </motion.button>

            <AnimatePresence>
              {menuOpen && (
                <motion.div
                  role="menu"
                  initial={{ opacity: 0, y: 8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.97 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="layer-surface absolute bottom-12 left-0 w-60 rounded-2xl p-1.5 z-40"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onModeChange('meeting');
                      setMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] text-[var(--ax-text-primary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
                  >
                    <Users className="h-4 w-4 text-[var(--ax-text-secondary)]" aria-hidden="true" />
                    <div>
                      <p className="font-medium leading-tight">Start agent meeting</p>
                      <p className="text-[11px] text-[var(--ax-text-muted)]">
                        Turn-locked standup &amp; consensus
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onModeChange('orchestrate');
                      setMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] text-[var(--ax-text-primary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
                  >
                    <Network className="h-4 w-4 text-[var(--ax-text-secondary)]" aria-hidden="true" />
                    <div>
                      <p className="font-medium leading-tight">Run Orchestrator</p>
                      <p className="text-[11px] text-[var(--ax-text-muted)]">
                        Direct multiple agents at once
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onModeChange('handoff');
                      setMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] text-[var(--ax-text-primary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
                  >
                    <GitPullRequestArrow
                      className="h-4 w-4 text-[var(--ax-text-secondary)]"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-medium leading-tight">Hand off A2A task</p>
                      <p className="text-[11px] text-[var(--ax-text-muted)]">
                        Tracked MCP deliverable
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onModeChange('chat');
                      setMenuOpen(false);
                      setBody('@');
                      inputRef.current?.focus();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] text-[var(--ax-text-primary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
                  >
                    <MessageSquare
                      className="h-4 w-4 text-[var(--ax-text-secondary)]"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-medium leading-tight">Mention @agent</p>
                      <p className="text-[11px] text-[var(--ax-text-muted)]">
                        Pick any bot to reply live
                      </p>
                    </div>
                  </button>

                  <div className="my-1 h-px bg-[var(--ax-hairline)]" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenCreateBot();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] text-[var(--ax-text-primary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
                  >
                    <Plus className="h-4 w-4 text-[var(--ax-text-secondary)]" aria-hidden="true" />
                    <span>Invite an agent</span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {canAttach && (
            <>
              <input
                ref={fileInput}
                type="file"
                accept={ATTACHMENT_TYPES.join(',')}
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) selectAttachment(file);
                  event.target.value = '';
                }}
              />
              <button
                type="button"
                className="h-9 shrink-0 px-2 text-xs"
                disabled={submitting}
                onClick={() => fileInput.current?.click()}
              >
                Attach
              </button>
            </>
          )}

          {/* Auto-growing multi-line textarea (Enter sends, Shift+Enter adds newline) */}
          <textarea
            ref={inputRef}
            readOnly={submitting}
            rows={1}
            value={body}
            onKeyDown={handleInputKeyDown}
            onPaste={(event) => {
              const file = event.clipboardData.files[0];
              if (!canAttach || !file) return;
              event.preventDefault();
              selectAttachment(file);
            }}
            onBlur={() => onTyping?.(false)}
            onChange={(e) => {
              onTyping?.(Boolean(e.target.value.trim()));
              setBody(e.target.value);
              setPickerIndex(0);
              if (error) setError(null);
            }}
            placeholder={
              room.kind === 'channel'
                ? `Message #${room.name}`
                : `Message ${room.name}`
            }
            aria-label={`Message ${room.name}`}
            className="min-w-0 flex-1 resize-none bg-transparent py-2 font-chat text-[16px] sm:text-[15px] leading-[1.45] max-h-[132px] text-[var(--ax-text-primary)] placeholder:text-[var(--ax-text-muted)] focus:outline-none"
          />

          {/* Tactile Send Button */}
          <motion.button
            whileTap={{ scale: 0.92 }}
            type="submit"
            disabled={submitting || (!body.trim() && !selectedFile)}
            aria-label="Send message"
            className={cn(
              'relay-send-button flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors cursor-pointer',
              body.trim() || selectedFile
                ? 'bg-[var(--ax-text-primary)] text-[var(--ax-canvas)]'
                : 'bg-black/[0.06] dark:bg-white/[0.07] text-[var(--ax-text-muted)] cursor-not-allowed'
            )}
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            )}
          </motion.button>
        </form>

        {error && (
          <p role="alert" className="mt-1.5 px-3 text-[12px] text-rose-500 dark:text-rose-400">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
