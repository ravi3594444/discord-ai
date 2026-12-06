'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { motion, AnimatePresence } from 'motion/react';
import {
  Hash,
  GitPullRequestArrow,
  Users,
  Settings,
  Plus,
  X,
  Check,
  PanelLeftClose,
  ChevronDown,
  SlidersHorizontal,
  MessageSquare,
  Radio,
  BookOpen,
  UserPlus,
  Compass,
} from 'lucide-react';
import type { AgentCard, Room } from '@/lib/a2a-types';
import { AnimatedBotAvatar } from './AnimatedBotAvatar';
import { AccountDock } from './AccountDock';
import { cn } from '@/lib/utils';

export type WorkspaceViewId = 'chat' | 'agents' | 'tasks' | 'settings';

interface WorkspaceSidebarProps {
  rooms: Room[];
  participants: AgentCard[];
  activeRoomId: string;
  activeView: WorkspaceViewId;
  runningTasksCount: number;
  meetingsCount: number;
  unreadByRoom: Record<string, number>;
  onSelectRoom: (roomId: string) => void;
  onSelectView: (view: WorkspaceViewId) => void;
  onInspectAgent: (agentId: string) => void;
  onCreateRoom: (name: string) => Promise<{ ok: boolean; error?: string }>;
  onStartMeetingMode: () => void;
  drawerOpen: boolean;
  onToggleDrawer: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenInvite: () => void;
  onNotify?: (text: string, tone?: 'info' | 'error') => void;
}

export function WorkspaceSidebar({
  rooms,
  participants,
  activeRoomId,
  activeView,
  runningTasksCount,
  meetingsCount,
  unreadByRoom,
  onSelectRoom,
  onSelectView,
  onInspectAgent,
  onCreateRoom,
  onStartMeetingMode,
  drawerOpen,
  onToggleDrawer,
  mobileOpen,
  onCloseMobile,
  onOpenInvite,
  onNotify,
}: WorkspaceSidebarProps) {
  const channels = rooms.filter((r) => r.kind === 'channel');
  const dmRooms = rooms.filter((r) => r.kind === 'dm');
  const agents = participants.filter((p) => p.kind === 'agent');

  const [roomsOpen, setRoomsOpen] = useState(true);
  const [agentsOpen, setAgentsOpen] = useState(true);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [roomError, setRoomError] = useState<string | null>(null);
  const [roomSubmitting, setRoomSubmitting] = useState(false);

  const handleRoomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoomName.trim() || roomSubmitting) return;
    setRoomSubmitting(true);
    setRoomError(null);
    const res = await onCreateRoom(newRoomName);
    setRoomSubmitting(false);
    if (!res.ok) {
      setRoomError(res.error ?? 'Could not create room.');
      return;
    }
    setNewRoomName('');
    setCreatingRoom(false);
    onCloseMobile();
  };

  const renderChannelColumn = (isMobile: boolean) => (
    <div className="flex h-full flex-col bg-[var(--ax-rail)] select-none">
      {/* Atmospheric Saturn Hub Banner Header — Monochrome Depth Anchor */}
      <div className="relative h-[108px] shrink-0 overflow-hidden border-b border-[var(--ax-hairline)] bg-[#0b0b0e]">
        <Image
          src="/saturn-cinema.jpg"
          alt="Relay workspace banner"
          fill
          sizes="260px"
          referrerPolicy="no-referrer"
          className="object-cover object-center opacity-80"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-black/70 via-black/25 to-[#111114]"
        />

        {/* Top Bar Inside Banner */}
        <div className="relative z-10 flex h-[48px] items-center justify-between px-3.5">
          <button
            type="button"
            onClick={() => {
              onSelectView('chat');
              if (isMobile) onCloseMobile();
            }}
            className="inline-flex items-center gap-1.5 font-display text-[15px] font-semibold tracking-[-0.02em] text-white cursor-pointer hover:opacity-90 transition-opacity"
          >
            <span>Relay</span>
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                if (isMobile) onCloseMobile();
                onOpenInvite();
              }}
              aria-label="Add bot or invite agent"
              title="Add bot"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-white/80 hover:bg-white/15 hover:text-white active:scale-[0.95] transition cursor-pointer"
            >
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={isMobile ? onCloseMobile : onToggleDrawer}
              aria-label={isMobile ? 'Close menu' : 'Hide sidebar'}
              title={isMobile ? 'Close' : 'Hide sidebar ( [ )'}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-white/75 hover:bg-white/15 hover:text-white active:scale-[0.95] transition cursor-pointer"
            >
              {isMobile ? (
                <X className="h-4 w-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Quiet Subtitle Anchored at Bottom of Banner */}
        <div className="relative z-10 flex items-end justify-between px-3.5 pt-7">
          <span className="text-[11.5px] font-medium text-white/75 tracking-[-0.005em]">
            Open-source A2A mesh
          </span>
          <span className="font-mono text-[10.5px] tabular-nums text-white/60">
            {agents.length} agents
          </span>
        </div>
      </div>

      {/* Scrollable Navigation Tree */}
      <nav aria-label="Workspace navigation" className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-4">
        {/* Quick Hub Utility Links */}
        <div className="space-y-0.5">
          <button
            type="button"
            onClick={() => {
              onStartMeetingMode();
              if (isMobile) onCloseMobile();
            }}
            className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-[var(--ax-text-secondary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] hover:text-[var(--ax-text-primary)] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Radio className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
              <span className="truncate">Agent Meetings</span>
            </span>
            {meetingsCount > 0 && (
              <span className="font-mono text-[11px] tabular-nums text-[var(--ax-text-muted)]">
                {meetingsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectView('agents');
              if (isMobile) onCloseMobile();
            }}
            aria-current={activeView === 'agents' ? 'page' : undefined}
            className={cn(
              'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors cursor-pointer',
              activeView === 'agents'
                ? 'bg-black/[0.07] dark:bg-white/[0.09] text-[var(--ax-text-primary)] font-medium'
                : 'text-[var(--ax-text-secondary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] hover:text-[var(--ax-text-primary)]'
            )}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Compass className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
              <span className="truncate">Browse Agents</span>
            </span>
            <span className="font-mono text-[11px] tabular-nums text-[var(--ax-text-muted)]">
              {agents.length}
            </span>
          </button>
        </div>

        <div className="mx-1.5 h-px bg-[var(--ax-hairline)]" />

        {/* Channels Section */}
        <div>
          <div className="flex items-center justify-between px-1.5 pb-1">
            <button
              type="button"
              onClick={() => setRoomsOpen((prev) => !prev)}
              aria-expanded={roomsOpen}
              className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-[11.5px] font-medium text-[var(--ax-text-muted)] hover:text-[var(--ax-text-primary)] transition-colors cursor-pointer"
            >
              <ChevronDown
                className={cn(
                  'h-3 w-3 transition-transform duration-200',
                  !roomsOpen && '-rotate-90'
                )}
                aria-hidden="true"
              />
              <span>Channels</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setRoomsOpen(true);
                setCreatingRoom((prev) => !prev);
                setRoomError(null);
              }}
              aria-label="Create new channel"
              title="New channel"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ax-text-muted)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] hover:text-[var(--ax-text-primary)] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="estrela-panel" data-open={creatingRoom}>
            <div className="estrela-inner">
              <form onSubmit={handleRoomSubmit} className="px-1 pb-2.5 pt-0.5 space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newRoomName}
                    onChange={(e) => {
                      setNewRoomName(e.target.value);
                      if (roomError) setRoomError(null);
                    }}
                    placeholder="channel-name"
                    className="min-w-0 flex-1 rounded-lg bg-black/[0.04] dark:bg-white/[0.06] border border-[var(--ax-border-subtle)] px-2.5 py-1.5 text-[13px] text-[var(--ax-text-primary)] placeholder:text-[var(--ax-text-muted)] focus:outline-none focus:border-[var(--ax-text-primary)]"
                  />
                  <button
                    type="submit"
                    disabled={roomSubmitting || newRoomName.trim().length < 2}
                    aria-label="Confirm new channel"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--ax-text-primary)] text-[var(--ax-canvas)] disabled:opacity-40 active:scale-[0.95] cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                {roomError && (
                  <p role="alert" className="px-1 text-[11.5px] text-rose-500 dark:text-rose-400">
                    {roomError}
                  </p>
                )}
              </form>
            </div>
          </div>

          <div className="estrela-panel" data-open={roomsOpen}>
            <div className="estrela-inner">
              <ul className="space-y-0.5 pt-0.5">
                {channels.map((room) => {
                  const active = activeView === 'chat' && room.id === activeRoomId;
                  const unread = unreadByRoom[room.id] ?? 0;
                  return (
                    <li key={room.id} className="group/chan relative">
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute -left-2.5 top-1/2 -translate-y-1/2 h-4 w-[3px] rounded-r-full bg-[var(--ax-text-primary)]"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onSelectRoom(room.id);
                          if (isMobile) onCloseMobile();
                        }}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13.5px] transition-colors cursor-pointer',
                          active
                            ? 'bg-black/[0.07] dark:bg-white/[0.09] text-[var(--ax-text-primary)] font-medium'
                            : unread > 0
                              ? 'text-[var(--ax-text-primary)] font-medium hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
                              : 'text-[var(--ax-text-secondary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.05] hover:text-[var(--ax-text-primary)]'
                        )}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Hash className="h-3.5 w-3.5 shrink-0 opacity-55" aria-hidden="true" />
                          <span className="truncate">{room.name}</span>
                        </span>
                        {unread > 0 && (
                          <span className="rounded-full bg-[var(--ax-text-primary)] px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums text-[var(--ax-canvas)]">
                            {unread}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>

        {/* Agents Direct Channels Section */}
        <div>
          <div className="flex items-center justify-between px-1.5 pb-1">
            <button
              type="button"
              onClick={() => setAgentsOpen((prev) => !prev)}
              aria-expanded={agentsOpen}
              className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-[11.5px] font-medium text-[var(--ax-text-muted)] hover:text-[var(--ax-text-primary)] transition-colors cursor-pointer"
            >
              <ChevronDown
                className={cn(
                  'h-3 w-3 transition-transform duration-200',
                  !agentsOpen && '-rotate-90'
                )}
                aria-hidden="true"
              />
              <span>Direct Messages</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (isMobile) onCloseMobile();
                onOpenInvite();
              }}
              aria-label="Create or invite agent"
              title="Add bot"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ax-text-muted)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] hover:text-[var(--ax-text-primary)] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="estrela-panel" data-open={agentsOpen}>
            <div className="estrela-inner">
              <ul className="space-y-0.5 pt-0.5">
                {dmRooms.map((dm) => {
                  const peer = agents.find((a) => dm.participantIds.includes(a.id));
                  if (!peer) return null;
                  const active = activeView === 'chat' && dm.id === activeRoomId;
                  const unread = unreadByRoom[dm.id] ?? 0;

                  return (
                    <li key={dm.id} className="group/agent relative">
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute -left-2.5 top-1/2 -translate-y-1/2 h-4 w-[3px] rounded-r-full bg-[var(--ax-text-primary)]"
                        />
                      )}
                      <div
                        className={cn(
                          'flex w-full items-center justify-between gap-1 rounded-lg pr-1.5 transition-colors',
                          active
                            ? 'bg-black/[0.07] dark:bg-white/[0.09] text-[var(--ax-text-primary)] font-medium'
                            : 'text-[var(--ax-text-secondary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.05] hover:text-[var(--ax-text-primary)]'
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectRoom(dm.id);
                            if (isMobile) onCloseMobile();
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            onInspectAgent(peer.id);
                          }}
                          aria-current={active ? 'page' : undefined}
                          className="flex flex-1 items-center gap-2.5 min-w-0 pl-2 py-1.5 text-left cursor-pointer"
                        >
                          <AnimatedBotAvatar
                            src={peer.avatarUrl}
                            name={peer.name}
                            logoStyle={peer.logoStyle}
                            status={peer.status}
                            size="xxs"
                          />
                          <span className="truncate text-[13.5px]">{peer.name}</span>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          {unread > 0 && (
                            <span className="rounded-full bg-[var(--ax-text-primary)] px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums text-[var(--ax-canvas)]">
                              {unread}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onInspectAgent(peer.id);
                              if (isMobile) onCloseMobile();
                            }}
                            aria-label={`Open ${peer.name} profile`}
                            title={`${peer.name} profile`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ax-text-muted)] opacity-0 group-hover/agent:opacity-100 focus-visible:opacity-100 hover:bg-black/[0.07] dark:hover:bg-white/[0.1] hover:text-[var(--ax-text-primary)] transition-opacity cursor-pointer"
                          >
                            <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>
      </nav>

      {/* Mobile-only Quick View Row (Desktop uses the Slim Far-Left Hub Rail) */}
      {isMobile && (
        <div className="px-2.5 py-2 border-t border-[var(--ax-hairline)] flex items-center justify-between gap-1 shrink-0">
          {[
            { id: 'agents' as const, label: 'Agents', icon: Users },
            { id: 'tasks' as const, label: 'Tasks', icon: GitPullRequestArrow },
            { id: 'settings' as const, label: 'Settings', icon: Settings },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectView(item.id);
                  onCloseMobile();
                }}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-[12px] font-medium transition-colors cursor-pointer',
                  active
                    ? 'bg-black/[0.07] dark:bg-white/[0.09] text-[var(--ax-text-primary)]'
                    : 'text-[var(--ax-text-muted)] hover:bg-black/[0.04] dark:hover:bg-white/[0.05] hover:text-[var(--ax-text-primary)]'
                )}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Docked Bottom-Left Account Control Bar */}
      <div className="bg-[var(--ax-rail-deep)]/65">
        <AccountDock
          onOpenSettings={() => {
            onSelectView('settings');
            if (isMobile) onCloseMobile();
          }}
          onNotify={onNotify}
          onAfterAction={() => {
            if (isMobile) onCloseMobile();
          }}
        />
      </div>
    </div>
  );

  const railItems: Array<{
    id: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    active: boolean;
    badge?: boolean;
    onClick: () => void;
  }> = [
    {
      id: 'chat',
      label: 'Channels',
      icon: MessageSquare,
      active: activeView === 'chat',
      onClick: () => onSelectView('chat'),
    },
    {
      id: 'agents',
      label: 'Agents',
      icon: Users,
      active: activeView === 'agents',
      onClick: () => onSelectView('agents'),
    },
    {
      id: 'tasks',
      label: 'Tasks',
      icon: GitPullRequestArrow,
      active: activeView === 'tasks',
      badge: runningTasksCount > 0,
      onClick: () => onSelectView('tasks'),
    },
    {
      id: 'meeting',
      label: 'Start Meeting',
      icon: Radio,
      active: false,
      onClick: onStartMeetingMode,
    },
  ];

  return (
    <>
      {/* Tier 0: Far-Left Slim Hub Rail (Desktop md+) */}
      <aside
        aria-label="Primary workspace switcher"
        className="hidden md:flex h-full w-[60px] shrink-0 flex-col items-center border-r border-[var(--ax-hairline)] bg-[var(--ax-rail-deep)] py-3 select-none z-20"
      >
        {/* Relay Home Hub Emblem */}
        <div className="relative flex w-full items-center justify-center">
          <span
            aria-hidden="true"
            className={cn(
              'absolute left-0 h-5 w-[3px] rounded-r-full bg-[var(--ax-text-primary)] transition-opacity',
              activeView === 'chat' ? 'opacity-100' : 'opacity-0'
            )}
          />
          <button
            type="button"
            onClick={() => onSelectView('chat')}
            aria-label="Relay workspace home"
            title="Relay Workspace"
            className="relative h-10 w-10 overflow-hidden rounded-[13px] ring-1 ring-white/15 bg-[#0b0b0e] hover:rounded-[11px] active:scale-[0.95] transition-all cursor-pointer"
          >
            <Image
              src="/saturn-cinema.jpg"
              alt="Relay Hub"
              fill
              sizes="40px"
              referrerPolicy="no-referrer"
              className="object-cover"
            />
          </button>
        </div>

        <div className="my-2.5 h-px w-7 bg-[var(--ax-hairline)]" />

        {/* Navigation Hubs */}
        <div className="flex flex-1 flex-col items-center gap-2 w-full">
          {railItems.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.id} className="relative flex w-full items-center justify-center">
                {item.active && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 h-5 w-[3px] rounded-r-full bg-[var(--ax-text-primary)]"
                  />
                )}
                <button
                  type="button"
                  onClick={item.onClick}
                  aria-label={item.label}
                  aria-current={item.active ? 'page' : undefined}
                  title={item.label}
                  className={cn(
                    'relative flex h-10 w-10 items-center justify-center rounded-[13px] transition-all active:scale-[0.95] cursor-pointer',
                    item.active
                      ? 'bg-[var(--ax-text-primary)] text-[var(--ax-canvas)] rounded-[11px]'
                      : 'bg-black/[0.04] dark:bg-white/[0.05] text-[var(--ax-text-secondary)] hover:bg-black/[0.08] dark:hover:bg-white/[0.11] hover:text-[var(--ax-text-primary)] hover:rounded-[11px]'
                  )}
                >
                  <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                  {item.badge && (
                    <span
                      aria-hidden="true"
                      className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-[var(--ax-rail-deep)]"
                    />
                  )}
                </button>
              </div>
            );
          })}

          <div className="my-1 h-px w-6 bg-[var(--ax-hairline)]" />

          {/* Add Bot Button in Hub Rail */}
          <button
            type="button"
            onClick={onOpenInvite}
            aria-label="Add custom bot or invite agent"
            title="Add bot"
            className="flex h-10 w-10 items-center justify-center rounded-[13px] border border-dashed border-[var(--ax-border-subtle)] text-[var(--ax-text-secondary)] hover:border-[var(--ax-text-primary)] hover:text-[var(--ax-text-primary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] active:scale-[0.95] transition-all cursor-pointer"
          >
            <Plus className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        </div>

        {/* Bottom Utility Links: Docs + Settings */}
        <div className="mt-auto flex flex-col items-center gap-2 pt-2">
          <Link
            href="/docs"
            aria-label="Protocol documentation"
            title="Protocol Docs"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ax-text-muted)] hover:bg-black/[0.05] dark:hover:bg-white/[0.07] hover:text-[var(--ax-text-primary)] transition-colors"
          >
            <BookOpen className="h-[17px] w-[17px]" aria-hidden="true" />
          </Link>
          <button
            type="button"
            onClick={() => onSelectView('settings')}
            aria-label="Workspace settings"
            aria-current={activeView === 'settings' ? 'page' : undefined}
            title="Settings"
            className={cn(
              'flex h-9 w-9 items-center justify-center rounded-xl transition-colors cursor-pointer',
              activeView === 'settings'
                ? 'bg-black/[0.08] dark:bg-white/[0.11] text-[var(--ax-text-primary)]'
                : 'text-[var(--ax-text-muted)] hover:bg-black/[0.05] dark:hover:bg-white/[0.07] hover:text-[var(--ax-text-primary)]'
            )}
          >
            <Settings className="h-[17px] w-[17px]" aria-hidden="true" />
          </button>
        </div>
      </aside>

      {/* Tier 1: Channel & Agent Column (Desktop md+) */}
      <AnimatePresence initial={false}>
        {drawerOpen && (
          <motion.aside
            key="desktop-sidebar"
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 244, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="hidden md:block h-full shrink-0 overflow-hidden border-r border-[var(--ax-hairline)] bg-[var(--ax-rail)]"
          >
            <div className="w-[244px] h-full">{renderChannelColumn(false)}</div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Mobile (< md): Slide-over Navigation Sheet */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 md:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={onCloseMobile}
              className="absolute inset-0 bg-black/50"
            />
            <motion.aside
              role="dialog"
              aria-modal="true"
              aria-label="Workspace navigation"
              initial={{ transform: 'translateX(-100%)' }}
              animate={{ transform: 'translateX(0%)' }}
              exit={{ transform: 'translateX(-100%)' }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="relative h-full w-[82vw] max-w-[280px] border-r border-[var(--ax-hairline)] shadow-2xl"
            >
              {renderChannelColumn(true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
