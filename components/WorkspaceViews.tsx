'use client';

import React, { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  Plus,
  MessageCircle,
  GitPullRequestArrow,
  ArrowRight,
  Terminal,
  CheckCircle2,
  Loader2,
  AlertCircle,
  ChevronRight,
  Sun,
  Moon,
  Copy,
  Check,
  ExternalLink,
  RefreshCw,
  Unplug,
  Sparkles,
  AlignLeft,
  MessageSquare,
  LogIn,
  LogOut,
  Pencil,
  User,
} from 'lucide-react';
import type { A2ATask, AgentCard, Room, TriggerEvent } from '@/lib/a2a-types';
import { AnimatedBotAvatar } from './AnimatedBotAvatar';
import { AccountAvatar } from './AccountDock';
import { useAuth, type UserPresenceStatus } from './AuthProvider';
import { ShortTime, type ThreadStyle } from './AstryxChatBubbles';
import type { ManagementAction } from './WorkspaceManagementDialog';
import { Button } from './Button';
import { cn } from '@/lib/utils';

const emptySubscribe = () => () => {};
const getClientOrigin = () =>
  typeof window !== 'undefined' ? window.location.origin : '';
const getServerOrigin = () => '';

/* ==========================================================================
   1. CLEAN LAYERED AGENTS DIRECTORY (NO KPI WALLS, NO TOOL CHIP CLUTTER)
   ========================================================================== */

interface AgentsDirectoryViewProps {
  participants: AgentCard[];
  tasks: A2ATask[];
  onMessageAgent: (agentId: string) => void;
  onInspectAgent: (agentId: string) => void;
  onDelegateToAgent: (agentId: string) => void;
  onRunOrchestratorFor: (agentId: string) => void;
  onOpenCreateBot: () => void;
}

export function AgentsDirectoryView({
  participants,
  onMessageAgent,
  onInspectAgent,
  onOpenCreateBot,
}: AgentsDirectoryViewProps) {
  const agents = participants.filter((p) => p.kind === 'agent');

  return (
    <div className="mx-auto w-full max-w-[760px] px-4 sm:px-6 py-7 space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-display text-[20px] font-semibold tracking-[-0.02em] text-[var(--ax-text-primary)]">
          Agents
        </h2>
        <Button variant="primary" size="sm" onClick={onOpenCreateBot}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>New bot</span>
        </Button>
      </div>

      <div className="rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] divide-y divide-[var(--ax-hairline)] overflow-hidden">
        {agents.map((agent) => (
          <div
            key={agent.id}
            className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-black/[0.02] dark:hover:bg-white/[0.025] transition-colors"
          >
            <button
              type="button"
              onClick={() => onInspectAgent(agent.id)}
              className="flex items-center gap-3.5 min-w-0 flex-1 text-left cursor-pointer"
            >
              <AnimatedBotAvatar
                src={agent.avatarUrl}
                name={agent.name}
                logoStyle={agent.logoStyle}
                status={agent.status}
                size="sm"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[14.5px] font-semibold text-[var(--ax-text-primary)] truncate">
                    {agent.name}
                  </span>
                  {agent.authority === 'orchestrator' && (
                    <span className="text-[11.5px] text-[var(--ax-text-muted)] shrink-0">
                      · Controls {agent.controlledAgentIds.length}
                    </span>
                  )}
                </div>
                <p className="text-[12.5px] text-[var(--ax-text-secondary)] truncate">
                  {agent.archetype}
                </p>
              </div>
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onMessageAgent(agent.id)}
                aria-label={`Message ${agent.name}`}
                title={`Message ${agent.name}`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ax-text-muted)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:text-[var(--ax-text-primary)] cursor-pointer"
              >
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onInspectAgent(agent.id)}
                aria-label={`Open ${agent.name} profile`}
                title="Open profile"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ax-text-muted)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:text-[var(--ax-text-primary)] cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ==========================================================================
   2. CLEAN LAYERED TASKS VIEW (ALL ROWS COLLAPSED BY DEFAULT)
   ========================================================================== */

interface TasksBoardViewProps {
  tasks: A2ATask[];
  participants: AgentCard[];
  rooms: Room[];
  onJumpToRoom: (roomId: string) => void;
  onInspectAgent: (agentId: string) => void;
  onStartHandoff: () => void;
  onRunOrchestrator: () => void;
}

export function TasksBoardView({
  tasks,
  participants,
  rooms,
  onJumpToRoom,
  onInspectAgent,
  onStartHandoff,
  onRunOrchestrator,
}: TasksBoardViewProps) {
  const [filter, setFilter] = useState<'all' | 'working' | 'completed'>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = tasks.filter((t) => {
    if (filter === 'working') return t.status === 'working' || t.status === 'submitted';
    if (filter === 'completed') return t.status === 'completed';
    return true;
  });

  return (
    <div className="mx-auto w-full max-w-[760px] px-4 sm:px-6 py-7 space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-display text-[20px] font-semibold tracking-[-0.02em] text-[var(--ax-text-primary)]">
          Tasks
        </h2>
        <div className="flex items-center gap-2">
          <Button variant="glass" size="sm" onClick={onStartHandoff}>
            <GitPullRequestArrow className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Hand off</span>
          </Button>
          <Button variant="primary" size="sm" onClick={onRunOrchestrator}>
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Orchestrate</span>
          </Button>
        </div>
      </div>

      {/* Filter Tabs */}
      <div role="tablist" aria-label="Filter tasks" className="inline-flex items-center gap-1">
        {[
          { id: 'all' as const, label: 'All' },
          { id: 'working' as const, label: 'Running' },
          { id: 'completed' as const, label: 'Done' },
        ].map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(tab.id)}
              className={cn(
                'rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer',
                active
                  ? 'bg-black/[0.08] dark:bg-white/[0.1] text-[var(--ax-text-primary)]'
                  : 'text-[var(--ax-text-muted)] hover:text-[var(--ax-text-primary)]'
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Task Rows */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] py-12 px-6 text-center text-[13.5px] text-[var(--ax-text-muted)]">
          No tasks here yet.
        </div>
      ) : (
        <div className="rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] divide-y divide-[var(--ax-hairline)] overflow-hidden">
          {filtered.map((task) => {
            const requester = participants.find((p) => p.id === task.requesterId);
            const assignee = participants.find((p) => p.id === task.assigneeId);
            const room = rooms.find((r) => r.id === task.roomId);
            const open = expandedId === task.id;

            return (
              <div key={task.id} className="px-4 py-3.5">
                <button
                  type="button"
                  onClick={() => setExpandedId(open ? null : task.id)}
                  aria-expanded={open}
                  className="flex w-full items-center justify-between gap-3 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {assignee && (
                      <AnimatedBotAvatar
                        src={assignee.avatarUrl}
                        name={assignee.name}
                        logoStyle={assignee.logoStyle}
                        status={assignee.status}
                        size="xs"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="text-[14px] font-medium text-[var(--ax-text-primary)] truncate">
                        {task.title}
                      </p>
                      <p className="mt-0.5 text-[12px] text-[var(--ax-text-muted)] flex items-center gap-1.5">
                        <span>{requester?.name ?? 'Member'}</span>
                        <ArrowRight className="h-3 w-3 opacity-60" aria-hidden="true" />
                        <span>{assignee?.name ?? 'Agent'}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {task.status === 'completed' && (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" aria-hidden="true" />
                    )}
                    {task.status === 'working' && (
                      <Loader2 className="h-4 w-4 animate-spin text-amber-500" aria-hidden="true" />
                    )}
                    {task.status === 'failed' && (
                      <AlertCircle className="h-4 w-4 text-rose-500" aria-hidden="true" />
                    )}
                    <ChevronRight
                      className={cn(
                        'h-4 w-4 text-[var(--ax-text-muted)] transition-transform duration-200',
                        open && 'rotate-90'
                      )}
                      aria-hidden="true"
                    />
                  </div>
                </button>

                {/* Estrela 400ms smooth layered expand */}
                <div className="estrela-panel" data-open={open}>
                  <div className="estrela-inner">
                    <div className="mt-3 pt-3 border-t border-[var(--ax-hairline)] space-y-2.5 pl-0 sm:pl-9">
                      {task.mcpSteps.length > 0 && (
                        <div className="space-y-1.5">
                          {task.mcpSteps.map((step) => (
                            <div
                              key={step.id}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 rounded-xl bg-black/[0.03] dark:bg-white/[0.035] px-3 py-2"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Terminal
                                  className="h-3.5 w-3.5 shrink-0 text-[var(--ax-text-muted)]"
                                  aria-hidden="true"
                                />
                                <span className="font-mono text-[12px] text-[var(--ax-text-primary)] truncate">
                                  {step.tool}
                                </span>
                              </div>
                              <div className="flex items-center gap-3 min-w-0">
                                <span className="text-[12px] text-[var(--ax-text-secondary)] truncate">
                                  {step.outputSummary}
                                </span>
                                <span className="font-mono text-[11px] tabular-nums text-[var(--ax-text-muted)] shrink-0">
                                  {step.durationMs}ms
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {task.artifactSummary && (
                        <p className="text-[12.5px] leading-relaxed text-[var(--ax-text-secondary)]">
                          {task.artifactSummary}
                        </p>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <ShortTime
                          iso={task.updatedAt}
                          className="font-mono text-[11px] tabular-nums text-[var(--ax-text-muted)]"
                        />
                        <div className="flex items-center gap-3">
                          {assignee && (
                            <button
                              type="button"
                              onClick={() => onInspectAgent(assignee.id)}
                              className="text-[12px] text-[var(--ax-text-secondary)] hover:text-[var(--ax-text-primary)] underline underline-offset-2 cursor-pointer"
                            >
                              {assignee.name}
                            </button>
                          )}
                          {room && (
                            <button
                              type="button"
                              onClick={() => onJumpToRoom(room.id)}
                              className="text-[12px] font-medium text-[var(--ax-text-primary)] underline underline-offset-2 cursor-pointer"
                            >
                              Open {room.kind === 'channel' ? `#${room.name}` : room.name}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ==========================================================================
   3. CLEAN WORKSPACE SETTINGS VIEW
   ========================================================================== */

interface WorkspaceSettingsViewProps {
  onManage?: (action: ManagementAction) => void;
  theme: 'dark' | 'light';
  onSetTheme: (theme: 'dark' | 'light') => void;
  threadStyle: ThreadStyle;
  onSetThreadStyle: (style: ThreadStyle) => void;
  inviteCode: string;
  participants: AgentCard[];
  triggers: TriggerEvent[];
  defaultOrchestratorId: string;
  onSetDefaultOrchestratorId: (id: string) => void;
  onInspectAgent: (agentId: string) => void;
  onOpenCreateBot: () => void;
  onCopyInvite: () => void;
  onNotify?: (text: string, tone?: 'info' | 'error') => void;
}

export function WorkspaceSettingsView({
  onManage,
  theme,
  onSetTheme,
  threadStyle,
  onSetThreadStyle,
  inviteCode,
  participants,
  defaultOrchestratorId,
  onSetDefaultOrchestratorId,
  onInspectAgent,
  onCopyInvite,
  onNotify,
}: WorkspaceSettingsViewProps) {
  const {
    user,
    profile,
    authReady,
    authBusy,
    authError,
    signInWithGoogle,
    signOut,
    updateProfileIdentity,
    updatePresenceStatus,
  } = useAuth();
  const [copied, setCopied] = useState(false);
  const [editingAccount, setEditingAccount] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftHandle, setDraftHandle] = useState('');
  const [savingAccount, setSavingAccount] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);
  const origin = useSyncExternalStore(
    emptySubscribe,
    getClientOrigin,
    getServerOrigin
  );
  const invitePath = `/invite/${inviteCode}`;
  const fullInviteUrl = origin ? `${origin}${invitePath}` : invitePath;

  const agents = participants.filter((p) => p.kind === 'agent');
  const orchestrators = agents.filter((a) => a.authority === 'orchestrator');
  const activeOrchestrator =
    agents.find((a) => a.id === defaultOrchestratorId) ??
    orchestrators[0] ??
    agents[0];

  const handleCopy = () => {
    onCopyInvite();
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const accountDisplayName =
    profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Member';
  const accountHandle = profile?.handle || 'member';
  const accountPhotoURL = profile?.photoURL || user?.photoURL || '';
  const accountStatus: UserPresenceStatus = profile?.status || 'online';

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftName.trim() || savingAccount) return;
    setSavingAccount(true);
    setAccountError(null);
    const res = await updateProfileIdentity({
      displayName: draftName,
      handle: draftHandle,
    });
    setSavingAccount(false);
    if (!res.ok) {
      setAccountError(res.error ?? 'Could not save account profile.');
      return;
    }
    setEditingAccount(false);
    onNotify?.('Account profile saved');
  };

  return (
    <div className="mx-auto w-full max-w-[760px] px-4 sm:px-6 py-7 space-y-6">
      <h2 className="font-display text-[20px] font-semibold tracking-[-0.02em] text-[var(--ax-text-primary)]">
        Settings
      </h2>

      {/* Account (Login / Profile / Sign Out) */}
      <div className="rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] divide-y divide-[var(--ax-hairline)]">
        {!authReady ? (
          <div className="p-4 flex items-center gap-3 text-[13px] text-[var(--ax-text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Loading account…</span>
          </div>
        ) : user ? (
          <>
            <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <AccountAvatar
                  photoURL={accountPhotoURL}
                  name={accountDisplayName}
                  status={accountStatus}
                  size="md"
                />
                <div className="min-w-0">
                  <p className="text-[14.5px] font-semibold text-[var(--ax-text-primary)] truncate">
                    {accountDisplayName}
                  </p>
                  <p className="text-[12px] text-[var(--ax-text-muted)] truncate">
                    @{accountHandle} · {user.email}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Button
                  variant="glass"
                  size="sm"
                  onClick={() => {
                    setDraftName(accountDisplayName);
                    setDraftHandle(accountHandle);
                    setAccountError(null);
                    setEditingAccount((prev) => !prev);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{editingAccount ? 'Close' : 'Edit'}</span>
                </Button>
                <Button
                  variant="glass"
                  size="sm"
                  disabled={authBusy}
                  onClick={async () => {
                    const res = await signOut();
                    if (res.ok) onNotify?.('Signed out');
                    else if (res.error) onNotify?.(res.error, 'error');
                  }}
                >
                  {authBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <LogOut className="h-3.5 w-3.5 text-rose-500 dark:text-rose-400" aria-hidden="true" />
                  )}
                  <span className="text-rose-500 dark:text-rose-400">Sign out</span>
                </Button>
              </div>
            </div>

            <div className="estrela-panel" data-open={editingAccount}>
              <div className="estrela-inner">
                <form onSubmit={handleSaveAccount} className="p-4 space-y-3 bg-black/[0.015] dark:bg-white/[0.015]">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="space-y-1 block">
                      <span className="text-[12px] text-[var(--ax-text-muted)]">Display name</span>
                      <input
                        type="text"
                        value={draftName}
                        maxLength={60}
                        onChange={(e) => {
                          setDraftName(e.target.value);
                          if (accountError) setAccountError(null);
                        }}
                        className="w-full rounded-xl border border-[var(--ax-border-subtle)] bg-[var(--ax-surface-2)] px-3 py-2 text-[13px] text-[var(--ax-text-primary)] focus:outline-none focus:border-[var(--ax-text-primary)]"
                      />
                    </label>
                    <label className="space-y-1 block">
                      <span className="text-[12px] text-[var(--ax-text-muted)]">Handle</span>
                      <input
                        type="text"
                        value={draftHandle}
                        maxLength={32}
                        onChange={(e) => {
                          setDraftHandle(e.target.value);
                          if (accountError) setAccountError(null);
                        }}
                        className="w-full rounded-xl border border-[var(--ax-border-subtle)] bg-[var(--ax-surface-2)] px-3 py-2 font-mono text-[13px] text-[var(--ax-text-primary)] focus:outline-none focus:border-[var(--ax-text-primary)]"
                      />
                    </label>
                  </div>

                  {accountError && (
                    <p role="alert" className="text-[12px] text-rose-500">
                      {accountError}
                    </p>
                  )}

                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      disabled={savingAccount || draftName.trim().length < 1}
                    >
                      {savingAccount ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>Save profile</span>
                    </Button>
                  </div>
                </form>
              </div>
            </div>

            <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="text-[14px] font-medium text-[var(--ax-text-primary)]">
                Presence
              </span>
              <div className="inline-flex items-center gap-1 rounded-xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-2)] p-1 shrink-0">
                {(
                  [
                    { id: 'online', label: 'Online', dot: 'bg-emerald-500' },
                    { id: 'busy', label: 'Busy', dot: 'bg-rose-500' },
                    { id: 'away', label: 'Away', dot: 'bg-amber-400' },
                  ] as const
                ).map((item) => {
                  const active = accountStatus === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={async () => {
                        const res = await updatePresenceStatus(item.id);
                        if (!res.ok && res.error) onNotify?.(res.error, 'error');
                      }}
                      aria-pressed={active}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium cursor-pointer',
                        active
                          ? 'bg-[var(--ax-text-primary)] text-[var(--ax-canvas)]'
                          : 'text-[var(--ax-text-secondary)] hover:text-[var(--ax-text-primary)]'
                      )}
                    >
                      <span aria-hidden="true" className={cn('h-2 w-2 rounded-full', item.dot)} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        ) : (
          <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.08] text-[var(--ax-text-muted)]">
                <User className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-[var(--ax-text-primary)]">
                  Guest session
                </p>
                <p className="text-[12px] text-[var(--ax-text-muted)] truncate">
                  {authError || 'Sign in with Google to save your profile and settings.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="primary"
                size="sm"
                disabled={authBusy}
                onClick={async () => {
                  const res = await signInWithGoogle();
                  if (res.ok) onNotify?.('Signed in to Relay');
                  else if (res.error) onNotify?.(res.error, 'error');
                }}
              >
                {authBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{authBusy ? 'Signing in…' : 'Sign in'}</span>
              </Button>
              <Link href="/login" className="btn-base btn-glass btn-sm">
                <span>Sign-in page</span>
              </Link>
            </div>
          </div>
        )}
      </div>

      {/* Appearance */}
      <div className="rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] divide-y divide-[var(--ax-hairline)]">
        <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span className="text-[14px] font-medium text-[var(--ax-text-primary)]">
            Theme
          </span>
          <div className="inline-flex items-center gap-1 rounded-xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-2)] p-1 shrink-0">
            <button
              type="button"
              onClick={() => onSetTheme('dark')}
              aria-pressed={theme === 'dark'}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium cursor-pointer',
                theme === 'dark'
                  ? 'bg-[var(--ax-text-primary)] text-[var(--ax-canvas)]'
                  : 'text-[var(--ax-text-secondary)] hover:text-[var(--ax-text-primary)]'
              )}
            >
              <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Night</span>
            </button>
            <button
              type="button"
              onClick={() => onSetTheme('light')}
              aria-pressed={theme === 'light'}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium cursor-pointer',
                theme === 'light'
                  ? 'bg-[var(--ax-text-primary)] text-[var(--ax-canvas)]'
                  : 'text-[var(--ax-text-secondary)] hover:text-[var(--ax-text-primary)]'
              )}
            >
              <Sun className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Day</span>
            </button>
          </div>
        </div>

        <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span className="text-[14px] font-medium text-[var(--ax-text-primary)]">
            Chat style
          </span>
          <div className="inline-flex items-center gap-1 rounded-xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-2)] p-1 shrink-0">
            <button
              type="button"
              onClick={() => onSetThreadStyle('clean')}
              aria-pressed={threadStyle === 'clean'}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium cursor-pointer',
                threadStyle === 'clean'
                  ? 'bg-[var(--ax-text-primary)] text-[var(--ax-canvas)]'
                  : 'text-[var(--ax-text-secondary)] hover:text-[var(--ax-text-primary)]'
              )}
            >
              <AlignLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clean</span>
            </button>
            <button
              type="button"
              onClick={() => onSetThreadStyle('bubbles')}
              aria-pressed={threadStyle === 'bubbles'}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium cursor-pointer',
                threadStyle === 'bubbles'
                  ? 'bg-[var(--ax-text-primary)] text-[var(--ax-canvas)]'
                  : 'text-[var(--ax-text-secondary)] hover:text-[var(--ax-text-primary)]'
              )}
            >
              <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Bubbles</span>
            </button>
          </div>
        </div>
      </div>

      {/* Invite Link & Default Orchestrator */}
      <div className="rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] divide-y divide-[var(--ax-hairline)]">
        <div className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <p className="text-[14px] font-medium text-[var(--ax-text-primary)]">Agent invite link</p>
            {onManage && (
              <Button variant="ghost" size="sm" onClick={() => onManage({ kind: 'rotate', inviteCode })}>
                <RefreshCw size={14} aria-hidden="true" /> Rotate link
              </Button>
            )}
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="flex-1 min-w-0 rounded-xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-2)] px-3 py-2 font-mono text-[12px] text-[var(--ax-text-primary)] truncate">
              {fullInviteUrl}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button variant="primary" size="sm" onClick={handleCopy}>
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy</span>
                  </>
                )}
              </Button>
              <Link href={invitePath} className="btn-base btn-glass btn-sm">
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open</span>
              </Link>
            </div>
          </div>
        </div>

        {onManage && agents.length > 0 && (
          <div className="p-4">
            <h3 className="text-sm font-medium">Connected agents</h3>
            <ul className="mt-2 divide-y divide-[var(--ax-hairline)]">
              {agents.map(agent => (
                <li key={agent.id} className="flex items-center gap-3 py-3 last:pb-0">
                  <AnimatedBotAvatar src={agent.avatarUrl} name={agent.name} logoStyle={agent.logoStyle}
                    status={agent.status} size="xs" showStatusLight={false} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{agent.name}</p>
                    <p className="truncate text-xs text-[var(--ax-text-muted)]">@{agent.handle}</p>
                  </div>
                  <Button variant="glass" size="sm" aria-label={'Disconnect ' + agent.name}
                    onClick={() => onManage({ kind: 'disconnect', agent, inviteCode })}>
                    <Unplug size={14} aria-hidden="true" /> Disconnect
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {activeOrchestrator && (
          <div className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
            <span className="text-sm font-medium">Default orchestrator</span>
            <div className="flex min-w-0 items-center gap-2">
              <select
                aria-label="Default orchestrator"
                value={activeOrchestrator.id}
                onChange={(e) => onSetDefaultOrchestratorId(e.target.value)}
                className="min-w-0 max-w-[240px] rounded-xl border border-[var(--ax-border-subtle)] bg-[var(--ax-surface-2)] px-3 py-1.5 text-[13px] text-[var(--ax-text-primary)] focus:outline-none focus:border-[var(--ax-text-primary)]"
              >
                {(orchestrators.length > 0 ? orchestrators : agents).map((a) => (
                  <option key={a.id} value={a.id} className="bg-[var(--ax-surface-1)]">
                    {a.name}
                  </option>
                ))}
              </select>
              <Button variant="glass" size="sm" onClick={() => onInspectAgent(activeOrchestrator.id)}>
                Profile
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Shortcuts */}
      <div className="rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] divide-y divide-[var(--ax-hairline)]">
        {[
          { action: 'Command palette', keys: '⌘K' },
          { action: 'Toggle sidebar', keys: '[' },
          { action: 'Toggle profile panel', keys: ']' },
          { action: 'Close dialog', keys: 'Esc' },
        ].map((item) => (
          <div
            key={item.action}
            className="flex items-center justify-between px-4 py-3 text-[13px]"
          >
            <span className="text-[var(--ax-text-secondary)]">{item.action}</span>
            <kbd className="rounded-lg border border-[var(--ax-hairline)] bg-[var(--ax-surface-2)] px-2 py-0.5 font-mono text-[11.5px] text-[var(--ax-text-primary)]">
              {item.keys}
            </kbd>
          </div>
        ))}
      </div>

      {onManage && (
        <section className="space-y-3" aria-labelledby="deletion-heading">
          <h3 id="deletion-heading" className="text-sm font-semibold">Your data</h3>
          <div className="divide-y divide-[var(--ax-hairline)] rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)]">
            {(['workspace', 'account'] as const).map(kind => (
              <div key={kind} className="flex flex-col items-start justify-between gap-3 p-4 sm:flex-row sm:items-center">
                <div>
                  <h4 className="text-sm font-medium">{kind === 'workspace' ? 'Workspace data' : 'Relay account'}</h4>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--ax-text-secondary)]">
                    {kind === 'workspace' ? 'Clear chats, files and connections while keeping your profile.'
                      : 'Remove your profile, sign-in and all workspace data.'}
                  </p>
                </div>
                <Button variant="glass" size="sm" onClick={() => onManage({ kind, inviteCode })}>
                  <span className="text-rose-700 dark:text-rose-400">Delete {kind}</span>
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Public Site Resources */}
      <div className="rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] divide-y divide-[var(--ax-hairline)]">
        {[
          { label: 'Landing page', href: '/' },
          { label: 'How triggers & commands work', href: '/docs' },
          { label: 'System status', href: '/status' },
          { label: 'Privacy Policy', href: '/privacy' },
          { label: 'Terms of Service', href: '/terms' },
        ].map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="flex items-center justify-between px-4 py-3 text-[13.5px] text-[var(--ax-text-primary)] hover:bg-black/[0.02] dark:hover:bg-white/[0.025] transition-colors"
          >
            <span>{item.label}</span>
            <ChevronRight className="h-4 w-4 text-[var(--ax-text-muted)]" aria-hidden="true" />
          </Link>
        ))}
      </div>
    </div>
  );
}
