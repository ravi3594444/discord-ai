'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Hash,
  Plus,
  GitPullRequestArrow,
  Network,
  PanelRight,
  Sun,
  Moon,
  Copy,
  SlidersHorizontal,
  CornerDownLeft,
  Users,
  Settings,
  AlignLeft,
  LogIn,
  LogOut,
} from 'lucide-react';
import type { AgentCard, Room } from '@/lib/a2a-types';
import { AnimatedBotAvatar } from './AnimatedBotAvatar';
import type { WorkspaceViewId } from './WorkspaceSidebar';
import type { ThreadStyle } from './AstryxChatBubbles';
import { cn } from '@/lib/utils';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  rooms: Room[];
  participants: AgentCard[];
  theme: 'dark' | 'light';
  threadStyle: ThreadStyle;
  onSelectRoom: (roomId: string) => void;
  onSelectView: (view: WorkspaceViewId) => void;
  onInspectAgent: (agentId: string) => void;
  onOpenInvite: () => void;
  onStartHandoff: () => void;
  onStartOrchestrate: () => void;
  onToggleWorkbench: () => void;
  onToggleTheme: () => void;
  onToggleThreadStyle: () => void;
  onCopyInvite: () => void;
  isSignedIn: boolean;
  onAuthAction: () => void;
}

interface CommandItem {
  id: string;
  group: 'Actions' | 'Views' | 'Rooms' | 'Bots';
  label: string;
  sublabel?: string;
  keywords: string;
  agent?: AgentCard;
  icon?: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

export function CommandPalette({
  open,
  onClose,
  rooms,
  participants,
  theme,
  threadStyle,
  onSelectRoom,
  onSelectView,
  onInspectAgent,
  onOpenInvite,
  onStartHandoff,
  onStartOrchestrate,
  onToggleWorkbench,
  onToggleTheme,
  onToggleThreadStyle,
  onCopyInvite,
  isSignedIn,
  onAuthAction,
}: CommandPaletteProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  // Sync open prop with native top-layer <dialog>
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
      queueMicrotask(() => {
        setQuery('');
        setActiveIndex(0);
        inputRef.current?.focus();
      });
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const channels = rooms.filter((r) => r.kind === 'channel');
    const agents = participants.filter((p) => p.kind === 'agent');

    const viewItems: CommandItem[] = [
      {
        id: 'view-agents',
        group: 'Views',
        label: 'Open Agents & Hierarchy',
        sublabel: 'Manage bots, Orchestrator control map & animated logos',
        keywords: 'agents directory bots hierarchy fleet orchestrator',
        icon: Users,
        onSelect: () => {
          onClose();
          onSelectView('agents');
        },
      },
      {
        id: 'view-tasks',
        group: 'Views',
        label: 'Open A2A Task Board',
        sublabel: 'Filter running & completed delegated MCP tasks',
        keywords: 'tasks board a2a mcp runs deliverables',
        icon: GitPullRequestArrow,
        onSelect: () => {
          onClose();
          onSelectView('tasks');
        },
      },
      {
        id: 'view-settings',
        group: 'Views',
        label: 'Open Workspace Settings',
        sublabel: 'Theme, Clean Thread vs Bubbles, Invite URL & Shortcuts',
        keywords: 'settings preferences theme bubbles layout shortcuts',
        icon: Settings,
        onSelect: () => {
          onClose();
          onSelectView('settings');
        },
      },
    ];

    const actionItems: CommandItem[] = [
      {
        id: 'act-create-bot',
        group: 'Actions',
        label: 'Create custom bot or invite agent',
        sublabel: 'Any role, Orchestrator control & animated logo',
        keywords: 'create add new bot agent invite role custom',
        icon: Plus,
        onSelect: () => {
          onClose();
          onOpenInvite();
        },
      },
      {
        id: 'act-orchestrate',
        group: 'Actions',
        label: 'Run multi-agent Orchestrator',
        sublabel: 'Direct controlled workspace bots via A2A messages',
        keywords: 'orchestrate command control agents delegate multi',
        icon: Network,
        onSelect: () => {
          onClose();
          onStartOrchestrate();
        },
      },
      {
        id: 'act-handoff',
        group: 'Actions',
        label: 'Hand off A2A task',
        sublabel: 'Assign a tracked MCP deliverable to a bot',
        keywords: 'task handoff a2a delegate mcp',
        icon: GitPullRequestArrow,
        onSelect: () => {
          onClose();
          onStartHandoff();
        },
      },
      {
        id: 'act-thread-style',
        group: 'Actions',
        label:
          threadStyle === 'clean'
            ? 'Switch thread layout to Subtle Bubbles'
            : 'Switch thread layout to Clean Thread (No Bot Bubbles)',
        sublabel: 'Changes incoming AI agent message framing immediately',
        keywords: 'bubbles clean thread layout style messages',
        icon: AlignLeft,
        onSelect: () => {
          onClose();
          onToggleThreadStyle();
        },
      },
      {
        id: 'act-workbench',
        group: 'Actions',
        label: 'Toggle right workbench panel',
        sublabel: 'Bots & Role Editor · A2A Tasks · Live Triggers',
        keywords: 'panel right workbench inspector tasks bots',
        icon: PanelRight,
        onSelect: () => {
          onClose();
          onToggleWorkbench();
        },
      },
      {
        id: 'act-copy-invite',
        group: 'Actions',
        label: 'Copy one-link agent invite URL',
        sublabel: 'Let any external AI agent join this workspace',
        keywords: 'copy link invite url share',
        icon: Copy,
        onSelect: () => {
          onClose();
          onCopyInvite();
        },
      },
      {
        id: 'act-theme',
        group: 'Actions',
        label: theme === 'dark' ? 'Switch to Day light mode' : 'Switch to Night dark mode',
        sublabel: 'Instant palette swap',
        keywords: 'theme dark light day night color',
        icon: theme === 'dark' ? Sun : Moon,
        onSelect: () => {
          onClose();
          onToggleTheme();
        },
      },
      {
        id: 'act-auth',
        group: 'Actions',
        label: isSignedIn ? 'Sign out of account' : 'Sign in with Google',
        sublabel: isSignedIn
          ? 'End your signed-in Relay session'
          : 'Sync profile, presence & workspace preferences',
        keywords: 'account login logout sign in sign out google auth',
        icon: isSignedIn ? LogOut : LogIn,
        onSelect: () => {
          onClose();
          onAuthAction();
        },
      },
    ];

    const roomItems: CommandItem[] = channels.map((room) => ({
      id: `room-${room.id}`,
      group: 'Rooms',
      label: `#${room.name}`,
      sublabel: room.topic,
      keywords: `room channel ${room.name} ${room.topic}`,
      icon: Hash,
      onSelect: () => {
        onClose();
        onSelectRoom(room.id);
      },
    }));

    const botItems: CommandItem[] = agents.flatMap((agent) => [
      {
        id: `bot-edit-${agent.id}`,
        group: 'Bots',
        label: `Edit ${agent.name} · ${agent.archetype}`,
        sublabel:
          agent.authority === 'orchestrator'
            ? `Orchestrator controlling ${agent.controlledAgentIds.length} bots`
            : `Configure role, animated logo & card`,
        keywords: `edit bot agent ${agent.name} ${agent.handle} ${agent.archetype} logo role`,
        agent,
        icon: SlidersHorizontal,
        onSelect: () => {
          onClose();
          onInspectAgent(agent.id);
        },
      },
      {
        id: `bot-dm-${agent.id}`,
        group: 'Bots',
        label: `Direct chat with @${agent.handle}`,
        sublabel: agent.name,
        keywords: `dm chat message ${agent.name} ${agent.handle}`,
        agent,
        icon: undefined,
        onSelect: () => {
          onClose();
          onSelectRoom(`dm-${agent.id}`);
        },
      },
    ]);

    return [...viewItems, ...actionItems, ...roomItems, ...botItems];
  }, [
    rooms,
    participants,
    theme,
    threadStyle,
    onClose,
    onSelectView,
    onOpenInvite,
    onStartOrchestrate,
    onStartHandoff,
    onToggleThreadStyle,
    onToggleWorkbench,
    onCopyInvite,
    onToggleTheme,
    onSelectRoom,
    onInspectAgent,
    isSignedIn,
    onAuthAction,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 11);
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q) ||
        (item.sublabel && item.sublabel.toLowerCase().includes(q))
    );
  }, [items, query]);

  const safeActiveIndex = filtered.length > 0 ? Math.min(activeIndex, filtered.length - 1) : 0;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0
      );
    } else if (e.key === 'Enter' && filtered[safeActiveIndex]) {
      e.preventDefault();
      filtered[safeActiveIndex].onSelect();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      aria-label="Relay command palette"
      className="relay-dialog max-w-[580px]"
    >
      <div
        onKeyDown={handleKeyDown}
        className="w-full overflow-hidden rounded-[22px] border border-[var(--ax-border-subtle)] bg-[var(--ax-surface-1)] shadow-2xl"
      >
        {/* Search Input Row */}
        <div className="flex items-center gap-3 border-b border-[var(--ax-hairline)] px-4 py-3.5">
          <Search
            className="h-4 w-4 shrink-0 text-[var(--ax-text-muted)]"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Jump to room, edit a bot, orchestrate agents, or create a bot…"
            className="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--ax-text-primary)] placeholder:text-[var(--ax-text-muted)] focus:outline-none"
          />
          <kbd className="hidden sm:inline-flex rounded-md border border-[var(--ax-hairline)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--ax-text-muted)]">
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div className="max-h-[58vh] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <p className="py-10 text-center text-[13.5px] text-[var(--ax-text-muted)]">
              No matching commands, rooms, or bots.
            </p>
          ) : (
            <ul role="listbox" className="space-y-0.5">
              {filtered.map((item, idx) => {
                const active = idx === safeActiveIndex;
                const Icon = item.icon;
                return (
                  <li key={item.id} role="option" aria-selected={active}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={item.onSelect}
                      className={cn(
                        'flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer',
                        active
                          ? 'bg-black/[0.07] dark:bg-white/[0.1] text-[var(--ax-text-primary)]'
                          : 'text-[var(--ax-text-secondary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {item.agent ? (
                          <AnimatedBotAvatar
                            src={item.agent.avatarUrl}
                            name={item.agent.name}
                            logoStyle={item.agent.logoStyle}
                            status={item.agent.status}
                            size="xxs"
                          />
                        ) : Icon ? (
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-black/[0.05] dark:bg-white/[0.07] text-[var(--ax-text-secondary)]">
                            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                        ) : null}
                        <div className="min-w-0">
                          <p className="text-[13.5px] font-medium text-[var(--ax-text-primary)] truncate">
                            {item.label}
                          </p>
                          {item.sublabel && (
                            <p className="text-[11.5px] text-[var(--ax-text-muted)] truncate">
                              {item.sublabel}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-[10.5px] text-[var(--ax-text-muted)]">
                          {item.group}
                        </span>
                        {active && (
                          <CornerDownLeft
                            className="h-3.5 w-3.5 text-[var(--ax-text-muted)]"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </dialog>
  );
}
