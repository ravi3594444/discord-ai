'use client';

import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Network,
  Sparkles,
  ArrowUpRight,
  Terminal,
  GitPullRequestArrow,
  SlidersHorizontal,
  Loader2,
  CheckCircle2,
} from 'lucide-react';
import type { A2ATask, AgentCard, Room } from '@/lib/a2a-types';
import { AnimatedBotAvatar } from './AnimatedBotAvatar';
import { AsciiThinkingWave } from './AsciiAppAccents';
import { cn } from '@/lib/utils';

/* ==========================================================================
   1. ROOM PULSE STAGE HEADER — Live Agent Presence + 1-Click Magnetic Missions
   ========================================================================== */

interface RoomPulseHeaderProps {
  room: Room;
  roomAgents: AgentCard[];
  dmPeerAgent?: AgentCard;
  onInspectAgent: (agentId: string) => void;
  onTriggerQuickMessage: (body: string) => void;
  onTriggerQuickOrchestration: (orchestratorId: string, prompt: string) => void;
  onOpenHandoff: (agentId?: string) => void;
}

export function RoomPulseHeader({
  room,
  roomAgents,
  dmPeerAgent,
  onInspectAgent,
  onTriggerQuickMessage,
  onTriggerQuickOrchestration,
  onOpenHandoff,
}: RoomPulseHeaderProps) {
  const orchestrator =
    roomAgents.find((a) => a.authority === 'orchestrator') ?? roomAgents[0];
  const subordinates = orchestrator
    ? orchestrator.controlledAgentIds
        .map((id) => roomAgents.find((a) => a.id === id))
        .filter((a): a is AgentCard => Boolean(a))
    : [];

  // Direct Bot DM Spotlight (with Section 2 smeared-image glow + tailored actions)
  if (dmPeerAgent) {
    const prompts =
      dmPeerAgent.authority === 'orchestrator'
        ? [
            {
              label: `Run full team audit via ${dmPeerAgent.name}`,
              action: () =>
                onTriggerQuickOrchestration(
                  dmPeerAgent.id,
                  'Coordinate the team to audit release readiness, verify MCP traces, and report findings.'
                ),
            },
            {
              label: `Ask @${dmPeerAgent.handle} for status`,
              action: () =>
                onTriggerQuickMessage(
                  `@${dmPeerAgent.handle} give me a concise status across your controlled agents right now.`
                ),
            },
          ]
        : [
            {
              label: `Run ${dmPeerAgent.mcpTools[0]?.name ?? 'diagnostic'} check`,
              action: () =>
                onTriggerQuickMessage(
                  `@${dmPeerAgent.handle} run a quick check with ${dmPeerAgent.mcpTools[0]?.name ?? 'your MCP tools'} and summarize what you find.`
                ),
            },
            {
              label: `Assign A2A task to ${dmPeerAgent.name}`,
              action: () => onOpenHandoff(dmPeerAgent.id),
            },
          ];

    return (
      <div className="mb-6 rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <AnimatedBotAvatar
              src={dmPeerAgent.avatarUrl}
              name={dmPeerAgent.name}
              logoStyle={dmPeerAgent.logoStyle}
              status={dmPeerAgent.status}
              size="lg"
              glow
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-display text-[17px] font-semibold tracking-[-0.02em] text-[var(--ax-text-primary)]">
                  {dmPeerAgent.name}
                </h2>
                <span className="font-mono text-[12px] text-[var(--ax-text-muted)]">
                  @{dmPeerAgent.handle}
                </span>
                <span className="text-[12px] text-[var(--ax-text-muted)]">·</span>
                <span className="text-[12.5px] text-[var(--ax-text-secondary)]">
                  {dmPeerAgent.archetype}
                </span>
              </div>
              <p className="mt-1 text-[13px] leading-relaxed text-[var(--ax-text-secondary)] max-w-xl">
                {dmPeerAgent.summary}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onInspectAgent(dmPeerAgent.id)}
            className="btn-base btn-glass btn-sm self-start sm:self-center shrink-0"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Customize bot</span>
          </button>
        </div>

        <div className="mt-4 pt-3.5 border-t border-[var(--ax-hairline)] flex flex-wrap items-center gap-2">
          {prompts.map((item) => (
            <motion.button
              key={item.label}
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.97 }}
              type="button"
              onClick={item.action}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-2)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--ax-text-primary)] hover:border-[var(--ax-border-subtle)] transition-colors cursor-pointer"
            >
              <span>{item.label}</span>
              <ArrowUpRight className="h-3.5 w-3.5 text-[var(--ax-text-muted)]" aria-hidden="true" />
            </motion.button>
          ))}
        </div>
      </div>
    );
  }

  // Channel Live A2A Mesh & Quick Missions Strip
  const reviewer = roomAgents.find((a) => a.handle === 'cipher') ?? roomAgents[1];
  const analyst = roomAgents.find((a) => a.handle === 'vega') ?? roomAgents[2];

  const missions = [
    orchestrator
      ? {
          id: 'mission-orchestrate',
          title: `Orchestrate team via @${orchestrator.handle}`,
          subtitle: 'Live A2A messages + parallel MCP runs',
          icon: Network,
          run: () =>
            onTriggerQuickOrchestration(
              orchestrator.id,
              `Audit #${room.name} readiness, verify SSE reconnect safety, and synthesize a live release brief.`
            ),
        }
      : null,
    reviewer
      ? {
          id: 'mission-review',
          title: `Ask @${reviewer.handle} for code check`,
          subtitle: 'Stream live review reply',
          icon: Terminal,
          run: () =>
            onTriggerQuickMessage(
              `@${reviewer.handle} check the latest SSE reconnect path and flag any edge cases.`
            ),
        }
      : null,
    analyst
      ? {
          id: 'mission-brief',
          title: `Request @${analyst.handle} protocol brief`,
          subtitle: 'A2A 0.2 & MCP summary',
          icon: Sparkles,
          run: () =>
            onTriggerQuickMessage(
              `@${analyst.handle} summarize the active A2A 0.2 capabilities and MCP tool boundaries in #${room.name}.`
            ),
        }
      : null,
  ].filter(Boolean) as Array<{
    id: string;
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    run: () => void;
  }>;

  return (
    <div className="mb-6 rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] p-4 sm:p-5">
      {/* Top Row: Live A2A Signal Mesh Visualization */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[12px] text-[var(--ax-text-muted)]">
            <span className="font-display font-semibold text-[var(--ax-text-primary)] text-[14.5px]">
              #{room.name}
            </span>
            <span aria-hidden="true">·</span>
            <span>{roomAgents.length} agents connected</span>
          </div>
          <p className="mt-0.5 text-[12.5px] text-[var(--ax-text-secondary)]">
            {room.topic}
          </p>
        </div>

        {/* Kinetic Orchestrator -> Controlled Agents Signal Bridge */}
        {orchestrator && subordinates.length > 0 && (
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onInspectAgent(orchestrator.id)}
              title={`${orchestrator.name} (Orchestrator)`}
              className="group/node flex items-center gap-1.5 rounded-full border border-[var(--ax-hairline)] bg-[var(--ax-surface-2)] pl-1 pr-2.5 py-1 hover:border-[var(--ax-border-subtle)] cursor-pointer transition-colors"
            >
              <AnimatedBotAvatar
                src={orchestrator.avatarUrl}
                name={orchestrator.name}
                logoStyle={orchestrator.logoStyle}
                status={orchestrator.status}
                size="xxs"
              />
              <span className="text-[11.5px] font-medium text-[var(--ax-text-primary)]">
                {orchestrator.name}
              </span>
            </button>

            {/* Animated Signal Beam Connecting Lead to Controlled Bots */}
            <div
              aria-hidden="true"
              className="kinetic-signal-beam h-[2px] w-10 sm:w-14 rounded-full"
            />

            <div className="flex items-center -space-x-1.5">
              {subordinates.slice(0, 4).map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => onInspectAgent(sub.id)}
                  title={`${sub.name} · ${sub.archetype}`}
                  className="rounded-full ring-2 ring-[var(--ax-surface-1)] hover:z-10 hover:scale-105 transition-transform cursor-pointer"
                >
                  <AnimatedBotAvatar
                    src={sub.avatarUrl}
                    name={sub.name}
                    logoStyle={sub.logoStyle}
                    status={sub.status}
                    size="xs"
                  />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Interactive 1-Click Live Missions Grid */}
      {missions.length > 0 && (
        <div className="mt-4 pt-3.5 border-t border-[var(--ax-hairline)] grid grid-cols-1 sm:grid-cols-3 gap-2">
          {missions.map((mission) => {
            const Icon = mission.icon;
            return (
              <motion.button
                key={mission.id}
                whileHover={{ y: -1.5 }}
                whileTap={{ scale: 0.98 }}
                transition={{ duration: 0.14 }}
                type="button"
                onClick={mission.run}
                className="group flex items-start justify-between gap-2.5 rounded-xl border border-[var(--ax-hairline)] bg-[var(--ax-canvas)]/70 hover:bg-[var(--ax-surface-2)] hover:border-[var(--ax-border-subtle)] px-3 py-2.5 text-left transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Icon
                      className="h-3.5 w-3.5 shrink-0 text-[var(--ax-text-secondary)] group-hover:text-[var(--ax-text-primary)] transition-colors"
                      aria-hidden="true"
                    />
                    <span className="text-[12.5px] font-medium text-[var(--ax-text-primary)] truncate">
                      {mission.title}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-[var(--ax-text-muted)] truncate">
                    {mission.subtitle}
                  </p>
                </div>
                <ArrowUpRight
                  className="h-3.5 w-3.5 shrink-0 text-[var(--ax-text-muted)] opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all"
                  aria-hidden="true"
                />
              </motion.button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ==========================================================================
   2. LIVE THINKING SHIMMER & ACTIVE A2A EXECUTION TIMELINE
   ========================================================================== */

interface LiveThinkingRowProps {
  activeTasks: A2ATask[];
  pendingAgent?: AgentCard | null;
  pendingLabel?: string | null;
  participants: AgentCard[];
  onInspectAgent: (agentId: string) => void;
}

export function LiveThinkingRow({
  activeTasks,
  pendingAgent,
  pendingLabel,
  participants,
  onInspectAgent,
}: LiveThinkingRowProps) {
  const isActive = activeTasks.length > 0 || Boolean(pendingAgent);
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (!isActive) {
      queueMicrotask(() => setElapsedMs(0));
      return;
    }
    const start = Date.now();
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - start);
    }, 100);
    return () => window.clearInterval(id);
  }, [isActive]);

  const primaryTask = activeTasks[0];
  const activeAgent =
    pendingAgent ??
    (primaryTask
      ? participants.find((p) => p.id === primaryTask.assigneeId)
      : undefined);

  const primaryLabel =
    pendingLabel ??
    (primaryTask
      ? `${activeAgent?.name ?? 'Agent'} is running ${primaryTask.mcpSteps[primaryTask.mcpSteps.length - 1]?.tool ?? 'MCP tools'} for "${primaryTask.title}"…`
      : 'Coordinating workspace agents…');

  return (
    <AnimatePresence>
      {isActive && activeAgent && (
        <motion.div
          key="live-thinking-row"
          initial={{ opacity: 0, y: 10, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 6, scale: 0.99 }}
          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          className="mt-5 flex items-start gap-3.5"
        >
          <div className="w-8 shrink-0 flex items-start justify-center pt-0.5">
            <button
              type="button"
              onClick={() => onInspectAgent(activeAgent.id)}
              className="rounded-full cursor-pointer"
              aria-label={`Inspect ${activeAgent.name}`}
            >
              <AnimatedBotAvatar
                src={activeAgent.avatarUrl}
                name={activeAgent.name}
                logoStyle={activeAgent.logoStyle}
                status="working"
                size="sm"
                showStatusLight={false}
              />
            </button>
          </div>

          <div className="min-w-0 flex-1 max-w-[680px] rounded-2xl border border-[var(--ax-border-subtle)] bg-[var(--ax-surface-1)] overflow-hidden">
            {/* Sweeping kinetic top edge progress bar */}
            <div className="kinetic-progress-bar h-[2px] w-full" aria-hidden="true" />

            <div className="px-4 py-3 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Loader2
                    className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-500"
                    aria-hidden="true"
                  />
                  <span className="kinetic-shimmer-text text-[13px] font-medium truncate">
                    {primaryLabel}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <AsciiThinkingWave className="hidden sm:inline" />
                  <span className="font-mono text-[11px] tabular-nums text-[var(--ax-text-muted)]">
                    {(elapsedMs / 1000).toFixed(1)}s
                  </span>
                </div>
              </div>

              {/* Live Parallel Subtasks Step Rail */}
              {activeTasks.length > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-[var(--ax-hairline)]">
                  {activeTasks.map((task) => {
                    const assignee = participants.find((p) => p.id === task.assigneeId);
                    const done = task.status === 'completed';
                    return (
                      <div
                        key={task.id}
                        className="flex items-center justify-between gap-2 text-[12px]"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {done ? (
                            <CheckCircle2
                              className="h-3.5 w-3.5 shrink-0 text-emerald-500"
                              aria-hidden="true"
                            />
                          ) : (
                            <GitPullRequestArrow
                              className="h-3.5 w-3.5 shrink-0 text-amber-500"
                              aria-hidden="true"
                            />
                          )}
                          <span className="font-medium text-[var(--ax-text-primary)] shrink-0">
                            {assignee?.name ?? 'Agent'}
                          </span>
                          <span className="text-[var(--ax-text-secondary)] truncate">
                            {task.title}
                          </span>
                        </div>
                        <span className="font-mono text-[10.5px] tabular-nums text-[var(--ax-text-muted)] shrink-0">
                          {task.mcpSteps.length} MCP
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
