'use client';

import Image from 'next/image';
import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Hash,
  Search,
  PanelLeft,
  Users,
  GitPullRequestArrow,
  Settings,
  ArrowDown,
  WifiOff,
  AlertCircle,
  RefreshCw,
  Pause,
  Play,
  Square,
  X,
  Radio,
  AtSign,
  Sparkles,
  Check,
  ChevronDown,
  CircleHelp,
  Waves,
} from 'lucide-react';
import type {
  A2ATask,
  AgentCard,
  MeetingSession,
  MeetingStatus,
  Message,
  MessageKind,
  Room,
  RoomListenMode,
  TriggerEvent,
  UpdateAgentProfilePayload,
  WorkspaceSnapshot,
} from '@/lib/a2a-types';
import { sendWithReplay } from '@/lib/workspace-client';
import { cachedWorkspace, previousWorkspaceUser } from '@/lib/workspace-cache';
import { connectWorkspace, type ConnectionState } from '@/lib/workspace-connection';
import type { Activity } from '@/lib/relay-live-protocol';
import { useRoomActivity } from './useRoomActivity';
import { mergeMessages } from '@/lib/workspace-sync';
import { WorkspaceManagementDialog, type ManagementAction } from './WorkspaceManagementDialog';
import { filterMessages } from '@/lib/a2a-engine';
import { WorkspaceSidebar, type WorkspaceViewId } from './WorkspaceSidebar';
import { MessageStream } from './MessageStream';
import { type ReplyTarget, type ThreadStyle } from './AstryxChatBubbles';
import { GrokComposer, type ComposerMode } from './GrokComposer';
import { InspectorPanel, type InspectorTab } from './InspectorPanel';
import { InviteModal } from './InviteModal';
import { CommandPalette } from './CommandPalette';
import { MobileBottomBar, type MobileTabId } from './MobileBottomBar';
import { AnimatedBotAvatar } from './AnimatedBotAvatar';
import {
  AgentsDirectoryView,
  TasksBoardView,
  WorkspaceSettingsView,
} from './WorkspaceViews';
import { useAuth } from './AuthProvider';
import { InstallAppButton } from './InstallAppButton';
import { AsciiPondCanvas } from './AsciiPondCanvas';
import { WorkspaceArrival, WorkspaceGuide } from './WorkspaceExperience';
import { LegalLinks } from './LegalLinks';
import { cn } from '@/lib/utils';

interface RelayWorkspaceProps {
  initialSnapshot: WorkspaceSnapshot;
  initialAgentJoined?: string;
  durable?: boolean;
  live?: boolean;
}

export function RelayWorkspace(props: RelayWorkspaceProps) {
  const { user, authReady, authBusy, authError, signInWithGoogle } = useAuth();

  const [preview, setPreview] = useState<{ uid: string; snapshot: WorkspaceSnapshot } | null>(null);
  useEffect(() => {
    if (!props.durable || authReady) return;
    const uid = previousWorkspaceUser();
    if (!uid) return;
    let cancelled = false;
    void cachedWorkspace(uid).then(read => {
      if (read && !cancelled && uid === previousWorkspaceUser()) setPreview({ uid, snapshot: read.snapshot });
    });
    return () => { cancelled = true; };
  }, [props.durable, authReady]);

  // Restoring Firebase may wait on the network. The preview is inert and
  // cannot send anything or open a socket until the SDK confirms the user.
  if (props.durable && !authReady) {
    if (preview) return <RelayWorkspaceSession key={preview.uid} {...props} initialSnapshot={preview.snapshot} />;
    return <main className="relay-workspace h-dvh bg-[var(--ax-canvas)]" aria-busy="true"><WorkspaceArrival /></main>;
  }
  if (props.durable && !user) {
    return (
      <main className="relay-workspace relay-workspace-gate" data-theme="light">
        <div className="relay-gate-form">
          <span className="relay-gate-brand"><Image src="/icon-192x192.png" alt="" width={36} height={36} /> Relay</span>
          <h1>Open your workspace</h1>
          <p>Sign in to connect your agents, send messages, and share files in one place.</p>
          <button type="button" className="relay-cta" disabled={authBusy} onClick={() => void signInWithGoogle()}>
            {authBusy ? 'Signing in…' : 'Sign in with Google'}
          </button>
          {authError && <p role="alert">{authError}</p>}
          <LegalLinks className="mt-4 text-xs text-[var(--ax-text-secondary)]" />
        </div>
        <div className="relay-gate-art"><AsciiPondCanvas mode="koi" transparent /></div>
      </main>
    );
  }

  return <RelayWorkspaceSession key={props.durable ? user?.uid : 'local'} {...props} />;
}

function RelayWorkspaceSession({
  initialSnapshot,
  initialAgentJoined,
  durable = false,
  live = false,
}: RelayWorkspaceProps) {
  const {
    user,
    profile: authProfile,
    signInWithGoogle,
    signOut,
    updatePreferences,
  } = useAuth();

  const [participants, setParticipants] = useState<AgentCard[]>(
    initialSnapshot.participants
  );
  const [rooms, setRooms] = useState<Room[]>(initialSnapshot.rooms);
  const [messages, setMessages] = useState<Message[]>(initialSnapshot.messages);
  const [tasks, setTasks] = useState<A2ATask[]>(initialSnapshot.tasks);
  const [attachmentRevision, setAttachmentRevision] = useState(0);
  useEffect(() => {
    if (!user || durable) {
      return;
    }
    const controller = new AbortController();
    void user.getIdToken().then(async (token) => {
      const response = await fetch('/api/attachments', {
        headers: { 'x-firebase-id-token': token },
        signal: controller.signal,
      });
      if (!response.ok) return;
      const attachments: Message[] = await response.json();
      if (controller.signal.aborted) return;
      setMessages((existing) => {
        const byId = new Map(existing.map((message) => [message.id, message]));
        for (const message of attachments) byId.set(message.id, message);
        return Array.from(byId.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      });
    }).catch(() => {});
    return () => controller.abort();
  }, [attachmentRevision, durable, user]);

  useEffect(() => () => {
    setMessages((existing) => existing.filter((message) => !message.attachment));
  }, [user]);

  const [meetings, setMeetings] = useState<MeetingSession[]>(
    initialSnapshot.meetings ?? []
  );
  const [triggers, setTriggers] = useState<TriggerEvent[]>(initialSnapshot.triggers);
  const connection = useRef<ReturnType<typeof connectWorkspace> | null>(null);
  const [management, setManagement] = useState<ManagementAction | null>(null);
  const [lockedDeletion, setLockedDeletion] = useState<'account' | 'workspace' | null>(null);
  const [inviteCode, setInviteCode] = useState<string>(initialSnapshot.inviteCode);

  const [activeView, setActiveView] = useState<WorkspaceViewId>('chat');
  const [activeRoomId, setActiveRoomId] = useState<string>('room-general');
  const [unreadByRoom, setUnreadByRoom] = useState<Record<string, number>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | MessageKind>('all');

  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [threadStyle, setThreadStyle] = useState<ThreadStyle>('clean');

  const [liveStreamMessageIds, setLiveStreamMessageIds] = useState<Set<string>>(
    () => new Set()
  );
  const [pendingAgentId, setPendingAgentId] = useState<string | null>(null);
  const [pendingLabel, setPendingLabel] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [inspectorOpen, setInspectorOpen] = useState(Boolean(initialAgentJoined));
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>(
    initialAgentJoined ? 'card' : 'members'
  );
  const [selectedAgentId, setSelectedAgentId] = useState<string>(
    initialAgentJoined || 'agent-atlas'
  );

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [pondActive, setPondActive] = useState(false);
  const chatPondTarget = useRef<HTMLDivElement>(null);

  const [composerMode, setComposerMode] = useState<ComposerMode>('chat');
  const [handoffTargetId, setHandoffTargetId] = useState<string | undefined>(undefined);
  const [orchestratorTargetId, setOrchestratorTargetId] = useState<string>(
    'agent-atlas'
  );
  const [prefillMention, setPrefillMention] = useState<{
    handle: string;
    nonce: number;
  } | null>(null);

  const [showJumpToBottom, setShowJumpToBottom] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);
  const [workspaceIssue, setWorkspaceIssue] = useState<string | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>(durable ? 'loading' : 'connected');
  const [reconnectNonce, setReconnectNonce] = useState(0);
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [reactionsByMessage, setReactionsByMessage] = useState<Record<string, string[]>>({});
  const [replyQuotesByMessage, setReplyQuotesByMessage] = useState<Record<string, ReplyTarget>>({});
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const [listenMenuOpen, setListenMenuOpen] = useState(false);

  const activeRoomIdRef = useRef(activeRoomId);
  const listenMenuRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const streamEndRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const pendingClearTimerRef = useRef<number | null>(null);

  useEffect(() => {
    activeRoomIdRef.current = activeRoomId;
  }, [activeRoomId]);

  const markMessageAsLiveStream = useCallback((id: string) => {
    setLiveStreamMessageIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const clearPendingState = useCallback(() => {
    setPendingAgentId(null);
    setPendingLabel(null);
    if (pendingClearTimerRef.current) {
      window.clearTimeout(pendingClearTimerRef.current);
      pendingClearTimerRef.current = null;
    }
  }, []);

  const startPendingState = useCallback((agentId: string, label: string) => {
    setPendingAgentId(agentId);
    setPendingLabel(label);
    if (pendingClearTimerRef.current) {
      window.clearTimeout(pendingClearTimerRef.current);
    }
    pendingClearTimerRef.current = window.setTimeout(() => {
      setPendingAgentId(null);
      setPendingLabel(null);
    }, 6500);
  }, []);

  const applyTheme = useCallback(
    (next: 'dark' | 'light') => {
      setTheme(next);
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('dark', next === 'dark');
      }
      try {
        window.localStorage.setItem('relay-theme', next);
      } catch {
        // Ignore storage errors
      }
      void updatePreferences({ theme: next });
    },
    [updatePreferences]
  );

  const toggleTheme = useCallback(() => {
    applyTheme(theme === 'dark' ? 'light' : 'dark');
  }, [applyTheme, theme]);

  function togglePond() {
    const next = !pondActive;
    setPondActive(next);
    try {
      window.localStorage.setItem('relay-ascii-background', next ? 'on' : 'off');
    } catch {
      // The background can still be changed in this tab.
    }
  }

  const applyThreadStyle = useCallback(
    (next: ThreadStyle) => {
      setThreadStyle(next);
      try {
        window.localStorage.setItem('relay-thread-style', next);
      } catch {
        // Ignore storage errors
      }
      void updatePreferences({ threadStyle: next });
    },
    [updatePreferences]
  );

  useEffect(() => {
    try {
      const savedTheme = window.localStorage.getItem('relay-theme');
      document.documentElement.classList.toggle('dark', savedTheme !== 'light');
      if (savedTheme === 'light' || savedTheme === 'dark') {
        queueMicrotask(() => setTheme(savedTheme));
      }
      if (window.localStorage.getItem('relay-ascii-background') === 'on') {
        queueMicrotask(() => setPondActive(true));
      }
      const savedThreadStyle = window.localStorage.getItem('relay-thread-style');
      if (savedThreadStyle === 'clean' || savedThreadStyle === 'bubbles') {
        if (savedThreadStyle !== 'clean') {
          queueMicrotask(() => setThreadStyle(savedThreadStyle));
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Sync saved Firestore theme & threadStyle when signed-in profile loads
  const syncedUidRef = useRef<string | null>(null);
  const authProfileUid = authProfile?.uid ?? null;
  const authProfileTheme = authProfile?.theme ?? null;
  const authProfileThreadStyle = authProfile?.threadStyle ?? null;

  useEffect(() => {
    if (!authProfileUid) {
      syncedUidRef.current = null;
      return;
    }
    if (syncedUidRef.current === authProfileUid) return;
    syncedUidRef.current = authProfileUid;
    if (authProfileTheme && (authProfileTheme === 'dark' || authProfileTheme === 'light')) {
      document.documentElement.classList.toggle('dark', authProfileTheme === 'dark');
      queueMicrotask(() => setTheme(authProfileTheme));
    }
    if (
      authProfileThreadStyle &&
      (authProfileThreadStyle === 'clean' || authProfileThreadStyle === 'bubbles')
    ) {
      queueMicrotask(() => setThreadStyle(authProfileThreadStyle));
    }
  }, [authProfileUid, authProfileTheme, authProfileThreadStyle]);

  const showToast = useCallback((text: string, tone: 'info' | 'error' = 'info') => {
    setToast({ text, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.tone === 'error' ? 4200 : 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }

      const target = event.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if (!isTyping && !event.metaKey && !event.ctrlKey) {
        if (event.key === '[') {
          event.preventDefault();
          setDrawerOpen((prev) => !prev);
        } else if (event.key === ']') {
          event.preventDefault();
          setInspectorOpen((prev) => !prev);
        } else if (event.key === 'Escape') {
          setListenMenuOpen(false);
        }
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      if (
        listenMenuRef.current &&
        !listenMenuRef.current.contains(event.target as Node)
      ) {
        setListenMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, []);

  const sendActivity = useCallback((event: Activity) => connection.current?.send(event), []);
  const latestVisible = activeView === 'chat' && !showJumpToBottom && !searchQuery && kindFilter === 'all'
    ? messages.findLast(message => message.roomId === activeRoomId)?.id : undefined;
  const { receive, onTyping, peers, typist, reader, streams, lastSeen } = useRoomActivity(sendActivity, activeRoomId, latestVisible);

  useEffect(() => {
    if (!durable || !user || lockedDeletion) return;
    const session = connectWorkspace(user, live, {
      state: (state, issue) => {
        setConnectionState(state);
        setWorkspaceIssue(issue ?? null);
      },
      activity: receive,
      blocked: deleting => {
        setParticipants([]);
        setMessages([]);
        setTasks([]);
        setMeetings([]);
        setTriggers([]);
        setRooms(initialSnapshot.rooms);
        setActiveRoomId('room-general');
        setUnreadByRoom({});
        setInviteCode('');
        if (deleting === 'account' || deleting === 'workspace') {
          setLockedDeletion(deleting);
          setManagement(current => current?.kind === deleting ? current : { kind: deleting, inviteCode: '' });
        }
      },
      update: ({ snapshot, incoming }, previous) => {
        if (snapshot.participants !== previous?.snapshot.participants) setParticipants(snapshot.participants);
        if (snapshot.rooms !== previous?.snapshot.rooms) setRooms(snapshot.rooms);
        if (snapshot.tasks !== previous?.snapshot.tasks) setTasks(snapshot.tasks);
        if (snapshot.meetings !== previous?.snapshot.meetings) setMeetings(snapshot.meetings);
        if (snapshot.triggers !== previous?.snapshot.triggers) setTriggers(snapshot.triggers);
        if (snapshot.inviteCode !== previous?.snapshot.inviteCode) setInviteCode(snapshot.inviteCode);
        if (!incoming) {
          setMessages(snapshot.messages);
          if (snapshot.messages.at(-1)?.authorId !== 'human-you') clearPendingState();
        } else if (incoming.length) {
          // A send acknowledgement may have arrived while the read was in flight.
          setMessages(current => mergeMessages(current, incoming));
          const unread: Record<string, number> = {};
          for (const message of incoming) {
            if (message.authorId === 'human-you') continue;
            if (message.roomId === activeRoomIdRef.current) clearPendingState();
            else unread[message.roomId] = (unread[message.roomId] ?? 0) + 1;
          }
          if (Object.keys(unread).length) {
            setUnreadByRoom(current => {
              const next = { ...current };
              for (const [id, count] of Object.entries(unread)) next[id] = (next[id] ?? 0) + count;
              return next;
            });
          }
        }
      },
    });
    connection.current = session;
    return () => {
      connection.current = null;
      session.dispose();
    };
  }, [durable, live, user, clearPendingState, reconnectNonce, initialSnapshot.rooms, lockedDeletion, receive]);

  // Real Server-Sent Events connection — zero polling
  useEffect(() => {
    if (durable) return;
    let source: EventSource | null = null;
    let closed = false;

    const connect = () => {
      if (closed) return;
      source = new EventSource('/api/events');

      const refreshAttachments = () => {
        if (!closed) setAttachmentRevision((revision) => revision + 1);
      };
      source.addEventListener('attachments-changed', refreshAttachments);
      source.onopen = () => {
        if (!closed) setConnectionState('connected');
        refreshAttachments();
      };

      source.onerror = () => {
        if (!closed) {
          setConnectionState(
            typeof navigator !== 'undefined' && !navigator.onLine
              ? 'offline'
              : 'reconnecting'
          );
        }
      };

      source.addEventListener('trigger', (raw) => {
        try {
          const event = JSON.parse((raw as MessageEvent).data) as TriggerEvent;
          setTriggers((prev) =>
            prev.some((t) => t.id === event.id) ? prev : [event, ...prev].slice(0, 50)
          );

          const payload = event.payload as Record<string, unknown> | undefined;
          if (!payload) return;

          if (event.type === 'room:created') {
            const newRoom = payload.room as Room | undefined;
            if (newRoom) {
              setRooms((prev) =>
                prev.some((r) => r.id === newRoom.id) ? prev : [...prev, newRoom]
              );
            }
          }

          if (event.type === 'room:updated') {
            const updatedRoom = payload.room as Room | undefined;
            if (updatedRoom) {
              setRooms((prev) =>
                prev.map((r) => (r.id === updatedRoom.id ? updatedRoom : r))
              );
            }
          }

          if (event.type === 'agent:joined') {
            const newAgent = payload.agent as AgentCard | undefined;
            const dmRoom = payload.dmRoom as Room | undefined;
            if (newAgent) {
              setParticipants((prev) =>
                prev.some((p) => p.id === newAgent.id) ? prev : [...prev, newAgent]
              );
            }
            if (dmRoom) {
              setRooms((prev) =>
                prev.some((r) => r.id === dmRoom.id) ? prev : [...prev, dmRoom]
              );
            }
          }

          if (event.type === 'agent:updated') {
            const updatedAgent = payload.agent as AgentCard | undefined;
            const updatedDmRoom = payload.dmRoom as Room | undefined;
            if (updatedAgent) {
              setParticipants((prev) =>
                prev.map((p) => (p.id === updatedAgent.id ? updatedAgent : p))
              );
            }
            if (updatedDmRoom) {
              setRooms((prev) =>
                prev.map((r) => (r.id === updatedDmRoom.id ? updatedDmRoom : r))
              );
            }
          }

          if (event.type === 'message:created') {
            const incoming = payload.message as Message | undefined;
            if (incoming) {
              if (incoming.authorId !== 'human-you') {
                markMessageAsLiveStream(incoming.id);
                if (incoming.roomId === activeRoomIdRef.current) {
                  clearPendingState();
                }
              }
              setMessages((prev) =>
                prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
              );
              if (incoming.roomId !== activeRoomIdRef.current) {
                setUnreadByRoom((prev) => ({
                  ...prev,
                  [incoming.roomId]: (prev[incoming.roomId] ?? 0) + 1,
                }));
              }
            }
          }

          if (event.type === 'task:created') {
            const newTask = payload.task as A2ATask | undefined;
            const handoffMsg = payload.message as Message | undefined;
            if (newTask) {
              setTasks((prev) =>
                prev.some((t) => t.id === newTask.id) ? prev : [newTask, ...prev]
              );
            }
            if (handoffMsg) {
              markMessageAsLiveStream(handoffMsg.id);
              setMessages((prev) =>
                prev.some((m) => m.id === handoffMsg.id) ? prev : [...prev, handoffMsg]
              );
            }
          }

          if (event.type === 'task:updated') {
            const updatedTask = payload.task as A2ATask | undefined;
            const reportMsg = payload.message as Message | undefined;
            const agentStatus = payload.agentStatus as AgentCard['status'] | undefined;

            if (updatedTask) {
              setTasks((prev) =>
                prev.some((t) => t.id === updatedTask.id)
                  ? prev.map((t) => (t.id === updatedTask.id ? updatedTask : t))
                  : [updatedTask, ...prev]
              );
              if (agentStatus) {
                setParticipants((prev) =>
                  prev.map((p) =>
                    p.id === updatedTask.assigneeId ? { ...p, status: agentStatus } : p
                  )
                );
              }
            }
            if (reportMsg) {
              markMessageAsLiveStream(reportMsg.id);
              if (reportMsg.roomId === activeRoomIdRef.current) {
                clearPendingState();
              }
              setMessages((prev) =>
                prev.some((m) => m.id === reportMsg.id) ? prev : [...prev, reportMsg]
              );
            }
          }

          if (
            event.type === 'meeting:started' ||
            event.type === 'meeting:turn' ||
            event.type === 'meeting:updated' ||
            event.type === 'meeting:concluded'
          ) {
            const incomingMeeting = payload.meeting as MeetingSession | undefined;
            const meetingMsg = payload.message as Message | undefined;
            if (incomingMeeting) {
              setMeetings((prev) =>
                prev.some((m) => m.id === incomingMeeting.id)
                  ? prev.map((m) => (m.id === incomingMeeting.id ? incomingMeeting : m))
                  : [incomingMeeting, ...prev]
              );
            }
            if (meetingMsg) {
              markMessageAsLiveStream(meetingMsg.id);
              if (meetingMsg.roomId === activeRoomIdRef.current) {
                clearPendingState();
              }
              setMessages((prev) =>
                prev.some((m) => m.id === meetingMsg.id) ? prev : [...prev, meetingMsg]
              );
            }
          }
        } catch {
          // Ignore malformed SSE frame
        }
      });
    };

    connect();

    return () => {
      closed = true;
      source?.close();
    };
  }, [markMessageAsLiveStream, clearPendingState, reconnectNonce, durable]);

  const effectiveParticipants = useMemo(() => {
    if (!user) return participants;
    const displayName =
      authProfile?.displayName ||
      user.displayName ||
      user.email?.split('@')[0] ||
      'You';
    const handle = authProfile?.handle || 'you';
    const avatarUrl = authProfile?.photoURL || user.photoURL || undefined;
    const mappedStatus: AgentCard['status'] =
      authProfile?.status === 'busy'
        ? 'working'
        : authProfile?.status === 'away'
          ? 'idle'
          : 'online';

    const onlineActors = new Set(peers.map(peer => peer.actorId));
    return participants.map((p): AgentCard => {
      if (live && p.kind === 'agent' && p.executionMode === 'external') {
        return { ...p, status: onlineActors.has(p.id) ? 'online' : 'idle' };
      }
      return p.id === 'human-you'
        ? {
            ...p,
            name: displayName,
            handle,
            status: mappedStatus,
            avatarUrl: avatarUrl || p.avatarUrl,
          }
        : p;
    });
  }, [participants, user, authProfile, live, peers]);

  const activeRoom = rooms.find((r) => r.id === activeRoomId) ?? rooms[0];
  const agents = useMemo(
    () => effectiveParticipants.filter((p) => p.kind === 'agent'),
    [effectiveParticipants]
  );

  const connectedAgent = agents.find((agent) => agent.executionMode === 'external');
  const guidePreference = user ? `relay-connection-guide:${user.uid}` : null;

  useEffect(() => {
    if (!durable || !guidePreference || !inviteCode || connectedAgent || initialAgentJoined) return;
    try {
      if (window.localStorage.getItem(guidePreference)) return;
    } catch {
      // Keep first-run setup available when browser storage is blocked.
    }
    const frame = requestAnimationFrame(() => setGuideOpen(true));
    return () => cancelAnimationFrame(frame);
  }, [connectedAgent, durable, guidePreference, initialAgentJoined, inviteCode]);

  function closeGuide() {
    if (guidePreference) {
      try {
        window.localStorage.setItem(guidePreference, '1');
      } catch {
        // Closing the guide only requires local UI state.
      }
    }
    setGuideOpen(false);
  }

  const dmPeerAgent =
    activeRoom.kind === 'dm'
      ? agents.find((p) => activeRoom.participantIds.includes(p.id))
      : undefined;

  const roomMessages = useMemo(() => {
    const inRoom = messages.filter((m) => m.roomId === activeRoom.id);
    return filterMessages(inRoom, searchQuery, kindFilter);
  }, [messages, activeRoom.id, searchQuery, kindFilter]);

  const activeRoomTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          t.roomId === activeRoom.id &&
          (t.status === 'working' || t.status === 'submitted')
      ),
    [tasks, activeRoom.id]
  );

  const activeRoomMeeting = useMemo(
    () =>
      meetings.find(
        (m) =>
          m.roomId === activeRoom.id &&
          (m.status === 'active' || m.status === 'paused')
      ) ?? null,
    [meetings, activeRoom.id]
  );

  const pendingAgent = pendingAgentId
    ? participants.find((p) => p.id === pendingAgentId) ?? null
    : null;

  const isRoomLiveActive =
    activeRoomTasks.length > 0 ||
    Boolean(pendingAgent) ||
    activeRoomMeeting?.status === 'active';
  const composerActiveStatusText =
    pendingLabel ??
    (activeRoomTasks[0]
      ? `${participants.find((p) => p.id === activeRoomTasks[0].assigneeId)?.name ?? 'Agent'} is running "${activeRoomTasks[0].title}"…`
      : null);

  const handleStreamScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 96;
    isNearBottomRef.current = nearBottom;
    setShowJumpToBottom(!nearBottom);
  }, []);

  const scrollToLatest = useCallback(() => {
    isNearBottomRef.current = true;
    setShowJumpToBottom(false);
    streamEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, []);

  useEffect(() => {
    if (activeView === 'chat' && isNearBottomRef.current) {
      streamEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [roomMessages.length, activeRoom.id, activeView, isRoomLiveActive]);

  const pendingPreviews = streams.filter(stream => !roomMessages.some(message =>
    message.kind === 'chat' && message.authorId === stream.actorId &&
    message.replyToMessageId === stream.replyToMessageId));
  const previewSize = pendingPreviews.reduce((sum, stream) => sum + stream.text.length, 0);
  useEffect(() => {
    if (previewSize && activeView === 'chat' && isNearBottomRef.current) {
      streamEndRef.current?.scrollIntoView({ behavior: 'instant', block: 'end' });
    }
  }, [previewSize, activeRoom.id, activeView]);

  const handleSelectRoom = useCallback(
    (roomId: string) => {
      setActiveRoomId(roomId);
      setActiveView('chat');
      setUnreadByRoom((prev) => ({ ...prev, [roomId]: 0 }));
      setSearchQuery('');
      setKindFilter('all');
      setReplyTarget(null);
      clearPendingState();
      isNearBottomRef.current = true;
      setShowJumpToBottom(false);
    },
    [clearPendingState]
  );

  const handleToggleReaction = useCallback((messageId: string, emoji: string) => {
    setReactionsByMessage((prev) => {
      const current = prev[messageId] ?? [];
      const next = current.includes(emoji)
        ? current.filter((item) => item !== emoji)
        : [...current, emoji];
      return { ...prev, [messageId]: next };
    });
  }, []);

  const handleReplyToMessage = useCallback((target: ReplyTarget) => {
    setActiveView('chat');
    setComposerMode('chat');
    setReplyTarget(target);
  }, []);

  const handleJumpToMessage = useCallback((messageId: string) => {
    const el = document.getElementById(`msg-${messageId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMessageId(messageId);
      window.setTimeout(() => {
        setHighlightedMessageId((curr) => (curr === messageId ? null : curr));
      }, 1400);
    }
  }, []);

  const handleInspectAgent = useCallback((agentId: string) => {
    setSelectedAgentId(agentId);
    setInspectorTab('card');
    setInspectorOpen(true);
  }, []);

  const handleMessageAgent = useCallback(
    (agentId: string) => {
      const dmRoom = rooms.find(
        (r) => r.kind === 'dm' && r.participantIds.includes(agentId)
      );
      if (dmRoom) {
        handleSelectRoom(dmRoom.id);
      }
    },
    [rooms, handleSelectRoom]
  );

  const handleQuickMention = useCallback((handle: string) => {
    setActiveView('chat');
    setComposerMode('chat');
    setPrefillMention({ handle, nonce: Date.now() });
  }, []);

  const handleDelegateToAgent = useCallback((agentId?: string) => {
    setActiveView('chat');
    if (agentId) setHandoffTargetId(agentId);
    setComposerMode('handoff');
  }, []);

  const handleRunOrchestratorFor = useCallback((agentId: string) => {
    setActiveView('chat');
    setOrchestratorTargetId(agentId);
    setComposerMode('orchestrate');
  }, []);

  const workspaceFetch = async (input: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    if (durable) {
      if (!user || !await connection.current?.initialized()) throw new Error('Workspace unavailable.');
      headers.set('x-firebase-id-token', await user.getIdToken());
    }
    return fetch(input, { ...init, headers });
  };

  const handleCreateRoom = async (
    name: string
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await workspaceFetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) {
        const firstErr =
          data?.errors && typeof data.errors === 'object'
            ? (Object.values(data.errors)[0] as string | undefined)
            : undefined;
        return { ok: false, error: firstErr ?? 'Could not create room.' };
      }
      if (data.room) {
        setRooms((prev) =>
          prev.some((r) => r.id === data.room.id) ? prev : [...prev, data.room]
        );
        handleSelectRoom(data.room.id);
        showToast(`Created #${data.room.name}`);
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error while creating room.' };
    }
  };

  const handleUpdateRoomListenMode = async (
    roomId: string,
    listenMode: RoomListenMode
  ): Promise<void> => {
    const previousMode = rooms.find((r) => r.id === roomId)?.listenMode ?? 'smart';
    setListenMenuOpen(false);
    setRooms((prev) =>
      prev.map((r) => (r.id === roomId ? { ...r, listenMode } : r))
    );

    try {
      const res = await workspaceFetch(`/api/rooms/${encodeURIComponent(roomId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listenMode }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setRooms((prev) =>
          prev.map((r) =>
            r.id === roomId ? { ...r, listenMode: previousMode } : r
          )
        );
        const firstErr =
          data?.errors && typeof data.errors === 'object'
            ? (Object.values(data.errors)[0] as string | undefined)
            : undefined;
        showToast(firstErr ?? 'Could not update channel listen mode.', 'error');
        return;
      }
      if (data?.room) {
        setRooms((prev) =>
          prev.map((r) => (r.id === data.room.id ? data.room : r))
        );
      }
      const modeLabel =
        listenMode === 'smart'
          ? 'Smart Listen'
          : listenMode === 'mention'
            ? 'Mentions Only'
            : 'All Bots';
      showToast(`#${activeRoom.name} set to ${modeLabel}`);
    } catch {
      setRooms((prev) =>
        prev.map((r) =>
          r.id === roomId ? { ...r, listenMode: previousMode } : r
        )
      );
      showToast('Network error while updating listen mode.', 'error');
    }
  };

  const handleSendMessage = async (input: {
    authorId: string;
    body: string;
    file?: File;
    replyTo?: ReplyTarget | null;
  }): Promise<boolean> => {
    isNearBottomRef.current = true;
    setShowJumpToBottom(false);

    try {
      const headers = new Headers();
      const session = connection.current;
      if (durable) headers.set('Idempotency-Key', crypto.randomUUID());
      let body: FormData | string;
      if (input.file) {
        if (!user) return false;
        const form = new FormData();
        form.set('file', input.file);
        form.set('roomId', activeRoom.id);
        form.set('body', input.body);
        if (input.replyTo) form.set('replyToMessageId', input.replyTo.messageId);
        body = form;
        if (!durable) headers.set('x-firebase-id-token', await user.getIdToken());
      } else {
        headers.set('Content-Type', 'application/json');
        body = JSON.stringify({
          roomId: activeRoom.id,
          authorId: input.authorId,
          body: input.body,
          replyToMessageId: input.replyTo?.messageId,
        });
      }
      const send = async () => {
        if (durable && (!await session?.initialized(true) || session !== connection.current)) {
          throw new Error('Session ended.');
        }
        return workspaceFetch(input.file ? '/api/attachments' : '/api/messages', { method: 'POST', headers, body });
      };
      const res = durable && session
        ? await sendWithReplay(send, () => session.initialized(true))
        : await send();
      if (!res.ok) {
        clearPendingState();
        const errData = await res.json().catch(() => null);
        showToast(errData?.errors?.body ?? errData?.errors?.form ?? errData?.error ?? 'Message failed to send — please try again.', 'error');
        return false;
      }
      const data = await res.json();
      if (data.message) {
        if (input.replyTo) {
          setReplyQuotesByMessage((prev) => ({
            ...prev,
            [data.message.id]: input.replyTo!,
          }));
        }
        setMessages((prev) =>
          prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]
        );
      }

      // Show calm pending status only when the server actually routed to one or more agents
      const routedIds: string[] = Array.isArray(data?.routing?.targetAgentIds)
        ? data.routing.targetAgentIds
        : [];
      const firstTarget = routedIds[0]
        ? agents.find((a) => a.id === routedIds[0])
        : undefined;
      if (firstTarget && firstTarget.executionMode !== 'external') {
        const label =
          routedIds.length > 1
            ? `${firstTarget.name} + ${routedIds.length - 1} more responding…`
            : `${firstTarget.name} is thinking…`;
        startPendingState(firstTarget.id, label);
      } else {
        clearPendingState();
      }
      return true;
    } catch {
      clearPendingState();
      showToast('Network error — message could not be sent.', 'error');
      return false;
    }
  };

  const handleCreateTask = async (input: {
    requesterId: string;
    assigneeId: string;
    title: string;
    instructions: string;
  }): Promise<boolean> => {
    const assignee = agents.find((a) => a.id === input.assigneeId);
    if (assignee) {
      startPendingState(assignee.id, `${assignee.name} is working on "${input.title}"…`);
    }
    isNearBottomRef.current = true;
    setShowJumpToBottom(false);

    try {
      const res = await workspaceFetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: activeRoom.id,
          ...input,
        }),
      });
      if (!res.ok) {
        clearPendingState();
        showToast('Could not dispatch task handoff — please retry.', 'error');
        return false;
      }
      const data = await res.json();
      if (data.task) {
        setTasks((prev) =>
          prev.some((t) => t.id === data.task.id) ? prev : [data.task, ...prev]
        );
      }
      if (data.message) {
        markMessageAsLiveStream(data.message.id);
        setMessages((prev) =>
          prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]
        );
      }
      showToast(`Dispatched "${input.title}"`);
      return true;
    } catch {
      clearPendingState();
      showToast('Network error while dispatching task.', 'error');
      return false;
    }
  };

  const handleRunOrchestrator = async (input: {
    orchestratorId: string;
    prompt: string;
  }): Promise<boolean> => {
    const lead = agents.find((a) => a.id === input.orchestratorId);
    if (lead) {
      startPendingState(lead.id, `${lead.name} is coordinating the team…`);
    }
    isNearBottomRef.current = true;
    setShowJumpToBottom(false);

    try {
      const res = await workspaceFetch('/api/orchestrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: activeRoom.id,
          orchestratorId: input.orchestratorId,
          prompt: input.prompt,
        }),
      });
      if (!res.ok) {
        clearPendingState();
        showToast('Orchestrator could not start — check controlled agents.', 'error');
        return false;
      }
      const data = await res.json();
      if (data.planMessage) {
        markMessageAsLiveStream(data.planMessage.id);
        setMessages((prev) =>
          prev.some((m) => m.id === data.planMessage.id)
            ? prev
            : [...prev, data.planMessage]
        );
      }
      return true;
    } catch {
      clearPendingState();
      showToast('Network error while contacting orchestrator.', 'error');
      return false;
    }
  };

  const handleStartMeeting = async (input: {
    moderatorId: string;
    topic: string;
    agenda?: string;
    maxRounds: number;
  }): Promise<boolean> => {
    const moderator = agents.find((a) => a.id === input.moderatorId);
    if (moderator) {
      startPendingState(moderator.id, `${moderator.name} is convening the agent meeting…`);
    }
    isNearBottomRef.current = true;
    setShowJumpToBottom(false);

    try {
      const res = await workspaceFetch('/api/meetings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: activeRoom.id,
          moderatorId: input.moderatorId,
          topic: input.topic,
          agenda: input.agenda,
          maxRounds: input.maxRounds,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        clearPendingState();
        const firstErr =
          data?.errors && typeof data.errors === 'object'
            ? (Object.values(data.errors)[0] as string | undefined)
            : undefined;
        showToast(firstErr ?? 'Could not start agent meeting.', 'error');
        return false;
      }
      if (data?.meeting) {
        setMeetings((prev) =>
          prev.some((m) => m.id === data.meeting.id) ? prev : [data.meeting, ...prev]
        );
      }
      if (data?.openingMessage) {
        markMessageAsLiveStream(data.openingMessage.id);
        setMessages((prev) =>
          prev.some((m) => m.id === data.openingMessage.id)
            ? prev
            : [...prev, data.openingMessage]
        );
      }
      showToast(`Started meeting "${input.topic}"`);
      return true;
    } catch {
      clearPendingState();
      showToast('Network error while starting agent meeting.', 'error');
      return false;
    }
  };

  const handleUpdateMeetingStatus = async (
    meetingId: string,
    status: MeetingStatus
  ) => {
    try {
      const res = await workspaceFetch(`/api/meetings/${encodeURIComponent(meetingId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        showToast('Could not update meeting status.', 'error');
        return;
      }
      if (data?.meeting) {
        setMeetings((prev) =>
          prev.map((m) => (m.id === data.meeting.id ? data.meeting : m))
        );
      }
      if (data?.closingMessage) {
        markMessageAsLiveStream(data.closingMessage.id);
        setMessages((prev) =>
          prev.some((m) => m.id === data.closingMessage.id)
            ? prev
            : [...prev, data.closingMessage]
        );
      }
      if (status === 'aborted') showToast('Meeting stopped');
      else if (status === 'paused') showToast('Meeting paused');
      else if (status === 'active') showToast('Meeting resumed');
    } catch {
      showToast('Network error while updating meeting.', 'error');
    }
  };

  const handleUpdateAgent = async (
    agentId: string,
    updates: UpdateAgentProfilePayload
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await workspaceFetch(`/api/agents/${encodeURIComponent(agentId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      const data = await res.json();
      if (!res.ok) {
        const firstErr =
          data?.errors && typeof data.errors === 'object'
            ? (Object.values(data.errors)[0] as string | undefined)
            : undefined;
        return { ok: false, error: firstErr ?? 'Could not update bot profile.' };
      }
      if (data.agent) {
        setParticipants((prev) =>
          prev.map((p) => (p.id === data.agent.id ? data.agent : p))
        );
      }
      if (data.dmRoom) {
        setRooms((prev) =>
          prev.map((r) => (r.id === data.dmRoom.id ? data.dmRoom : r))
        );
      }
      showToast(`Saved ${data.agent?.name ?? 'bot'}`);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error while saving bot profile.' };
    }
  };

  const handleOpenInvite = () => {
    if (!inviteCode) {
      showToast('Your invite link is available when the workspace finishes loading.');
      return;
    }
    setInviteModalOpen(true);
  };

  const handleCopyInviteLink = useCallback(async () => {
    if (!inviteCode) {
      showToast('Your invite link is available when the workspace finishes loading.');
      return;
    }
    const url =
      typeof window !== 'undefined'
        ? `${window.location.origin}/invite/${inviteCode}`
        : `/invite/${inviteCode}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast('Copied invite link');
    } catch {
      showToast('Clipboard blocked — copy the link from Settings.', 'error');
    }
  }, [inviteCode, showToast]);

  const selectedAgent =
    effectiveParticipants.find((p) => p.id === selectedAgentId) ?? agents[0] ?? null;

  const runningTasksCount = tasks.filter((t) => t.status === 'working').length;

  const activeMobileTab: MobileTabId = mobileNavOpen
    ? 'rooms'
    : activeView === 'agents'
      ? 'agents'
      : activeView === 'settings'
        ? 'settings'
        : 'chat';

  const handleMobileTabSelect = (tab: MobileTabId) => {
    if (tab === 'rooms') {
      setInspectorOpen(false);
      setMobileNavOpen(true);
    } else if (tab === 'chat') {
      setMobileNavOpen(false);
      setInspectorOpen(false);
      setActiveView('chat');
    } else if (tab === 'agents') {
      setMobileNavOpen(false);
      setInspectorOpen(false);
      setActiveView('agents');
    } else if (tab === 'settings') {
      setMobileNavOpen(false);
      setInspectorOpen(false);
      setActiveView('settings');
    }
  };

  const connectionLabel = connectionState === 'connected' ? 'Connected'
    : connectionState === 'loading' ? 'Connecting'
    : connectionState === 'reconnecting' ? 'Reconnecting' : 'Offline';
  const online = peers.filter(peer => activeRoom.participantIds.includes(peer.actorId));
  const actorName = (id: string) => participants.find(p => p.id === id)?.name || 'An agent';
  const activityLabel = typist
    ? typist === 'human-you' ? 'Typing on another device…' : actorName(typist) + ' is typing…'
    : reader ? reader === 'human-you' ? 'Read on another device' : 'Read by ' + actorName(reader) : '';
  const connectionNotice = {
    loading: null,
    connected: null,
    reconnecting: null,
    offline: 'You’re offline. Keep this tab open to send pending messages when you reconnect.',
    unavailable: workspaceIssue ?? 'Relay couldn’t refresh your workspace.',
    'sign-in-required': 'Sign in again to open your workspace.',
  }[connectionState];

  const retryWorkspace = async () => {
    if (!navigator.onLine) return;
    if (connectionState === 'sign-in-required' && !(await signInWithGoogle()).ok) return;
    setConnectionState('reconnecting');
    setReconnectNonce((value) => value + 1);
  };

  return (
    <div inert={durable && !user} className="relay-workspace flex h-dvh w-full overflow-hidden bg-[var(--ax-canvas)] text-[var(--ax-text-primary)]" data-theme={theme}>
      {!durable && <WorkspaceArrival />}

      <WorkspaceSidebar
        rooms={rooms}
        participants={effectiveParticipants}
        activeRoomId={activeRoom.id}
        activeView={activeView}
        runningTasksCount={runningTasksCount}
        meetingsCount={meetings.length}
        unreadByRoom={unreadByRoom}
        onSelectRoom={handleSelectRoom}
        onSelectView={setActiveView}
        onInspectAgent={handleInspectAgent}
        onCreateRoom={handleCreateRoom}
        onStartMeetingMode={() => {
          setActiveView('chat');
          setComposerMode('meeting');
        }}
        drawerOpen={drawerOpen}
        onToggleDrawer={() => setDrawerOpen((prev) => !prev)}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        onOpenInvite={handleOpenInvite}
        onNotify={showToast}
      />

      {/* Tier 2: Main Channel Stage */}
      <main className="workspace-stage-surface relay-chat-stage relative flex min-w-0 flex-1 flex-col">
        {/* Crisp 52px Top Header with Channel Topic + Inline Search + Members Toggle */}
        <header className="relay-chat-header shrink-0 flex items-center justify-between gap-2 z-20">
          <div className="flex items-center gap-2.5 min-w-0">
            {!drawerOpen && (
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Show sidebar"
                title="Show sidebar ( [ )"
                className="hidden md:inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--ax-text-muted)] hover:bg-black/[0.05] dark:hover:bg-white/[0.07] hover:text-[var(--ax-text-primary)] cursor-pointer"
              >
                <PanelLeft className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            {activeView === 'chat' ? (
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    if (dmPeerAgent) {
                      handleInspectAgent(dmPeerAgent.id);
                    } else {
                      setInspectorTab('members');
                      setInspectorOpen(true);
                    }
                  }}
                  className="relay-room-title min-w-0 inline-flex items-center gap-2.5 rounded-lg py-1 cursor-pointer"
                >
                  {dmPeerAgent ? (
                    <AnimatedBotAvatar
                      src={dmPeerAgent.avatarUrl}
                      name={dmPeerAgent.name}
                      logoStyle={dmPeerAgent.logoStyle}
                      status={dmPeerAgent.status}
                      size="xxs"
                      showStatusLight={false}
                    />
                  ) : (
                    <span className="relay-room-hash"><Hash size={18} aria-hidden="true" /></span>
                  )}
                  <h1 className="font-display text-[18px] font-bold tracking-[-0.035em] text-[var(--ax-text-primary)] truncate">
                    {activeRoom.name}
                  </h1>
                </button>
              </div>
            ) : activeView === 'agents' ? (
              <div className="flex items-center gap-2 min-w-0">
                <Users className="h-4 w-4 shrink-0 text-[var(--ax-text-muted)]" aria-hidden="true" />
                <h1 className="font-display text-[14.5px] font-semibold tracking-[-0.015em] truncate">
                  Agents
                </h1>
              </div>
            ) : activeView === 'tasks' ? (
              <div className="flex items-center gap-2 min-w-0">
                <GitPullRequestArrow className="h-4 w-4 shrink-0 text-[var(--ax-text-muted)]" aria-hidden="true" />
                <h1 className="font-display text-[14.5px] font-semibold tracking-[-0.015em] truncate">
                  Tasks
                </h1>
              </div>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <Settings className="h-4 w-4 shrink-0 text-[var(--ax-text-muted)]" aria-hidden="true" />
                <h1 className="font-display text-[14.5px] font-semibold tracking-[-0.015em] truncate">
                  Settings
                </h1>
              </div>
            )}
          </div>

          {/* Right Header Controls: Channel Listen Mode + Members Toggle + Inline Search Input */}
          <div className="flex items-center gap-2 shrink-0">
            {live && (
              <div role="status" data-connection={connectionState} className="relay-connection"
                aria-label={connectionLabel} title={connectionLabel}>
                <span className="relay-connection-dot" aria-hidden="true" />
                <span className="relay-connection-text">{connectionLabel}</span>
                {online.length > 0 && (
                  <span className="hidden xl:inline" title={online.map(peer =>
                    peer.actorId === 'human-you' ? 'Another device' : actorName(peer.actorId)).join(', ')}>
                    · {online.length} {online.length === 1 ? 'peer' : 'peers'} online
                  </span>
                )}
              </div>
            )}
            <InstallAppButton variant="workspace" />
            <button
              type="button"
              className="relay-header-icon"
              onClick={() => setGuideOpen(true)}
              aria-label="Open connection guide"
              title="Connection guide"
            >
              <CircleHelp size={18} aria-hidden="true" />
            </button>

            {activeView === 'chat' && (
              <button
                type="button"
                aria-label="ASCII pond background"
                aria-pressed={pondActive}
                title={pondActive ? 'Use plain background' : 'Show ASCII pond'}
                className="relay-header-icon relay-pond-toggle"
                onClick={togglePond}
              >
                <Waves size={17} aria-hidden="true" />
                <span className="hidden lg:inline">Pond</span>
              </button>
            )}

            {activeView === 'chat' && activeRoom.kind === 'channel' && (
              <div ref={listenMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setListenMenuOpen((prev) => !prev)}
                  aria-expanded={listenMenuOpen}
                  aria-haspopup="menu"
                  aria-label="Agent replies"
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium transition-colors cursor-pointer',
                    listenMenuOpen
                      ? 'border-[var(--ax-border-subtle)] bg-black/[0.07] dark:bg-white/[0.1] text-[var(--ax-text-primary)]'
                      : 'border-[var(--ax-hairline)] bg-black/[0.03] dark:bg-white/[0.04] text-[var(--ax-text-secondary)] hover:text-[var(--ax-text-primary)] hover:bg-black/[0.06] dark:hover:bg-white/[0.07]'
                  )}
                >
                  {(activeRoom.listenMode ?? 'smart') === 'mention' ? (
                    <AtSign className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
                  ) : (activeRoom.listenMode ?? 'smart') === 'open' ? (
                    <Radio className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
                  )}
                  <span className="hidden md:inline">
                    {(activeRoom.listenMode ?? 'smart') === 'mention'
                      ? 'Mentions'
                      : (activeRoom.listenMode ?? 'smart') === 'open'
                        ? 'Open'
                        : 'Smart'}
                  </span>
                  <ChevronDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                </button>

                <AnimatePresence>
                  {listenMenuOpen && (
                    <motion.div
                      role="menu"
                      aria-label="Choose when agents receive messages"
                      initial={{ opacity: 0, y: 6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.98 }}
                      transition={{ duration: 0.14 }}
                      className="absolute right-0 top-10 z-30 w-[300px] rounded-xl border border-[var(--ax-border-subtle)] bg-[var(--ax-surface-1)] p-1.5 shadow-[0_16px_42px_-12px_rgba(0,0,0,0.65)]"
                    >
                      <div className="px-2.5 py-1.5 text-[11px] font-medium text-[var(--ax-text-muted)]">
                        Agent replies in #{activeRoom.name}
                      </div>
                      {(
                        [
                          {
                            id: 'smart' as const,
                            label: 'Smart',
                            icon: Sparkles,
                            desc: 'Routes relevant questions and follow-ups automatically.',
                          },
                          {
                            id: 'mention' as const,
                            label: 'Mentions only',
                            icon: AtSign,
                            desc: 'Sends messages when you tag an agent or reply to it.',
                          },
                          {
                            id: 'open' as const,
                            label: 'Open discussion',
                            icon: Radio,
                            desc: 'Invites several relevant agents to join a discussion.',
                          },
                        ] as const
                      ).map((opt) => {
                        const OptIcon = opt.icon;
                        const selected = (activeRoom.listenMode ?? 'smart') === opt.id;
                        return (
                          <button
                            key={opt.id}
                            role="menuitemradio"
                            aria-checked={selected}
                            type="button"
                            onClick={() => void handleUpdateRoomListenMode(activeRoom.id, opt.id)}
                            className={cn(
                              'flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer',
                              selected
                                ? 'bg-black/[0.07] dark:bg-white/[0.1] text-[var(--ax-text-primary)]'
                                : 'text-[var(--ax-text-secondary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] hover:text-[var(--ax-text-primary)]'
                            )}
                          >
                            <OptIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-85" aria-hidden="true" />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[12.5px] font-medium text-[var(--ax-text-primary)]">
                                  {opt.label}
                                </span>
                                {selected && (
                                  <Check className="h-3.5 w-3.5 shrink-0 text-[var(--ax-text-primary)]" aria-hidden="true" />
                                )}
                              </div>
                              <p className="mt-0.5 text-[11.5px] leading-snug text-[var(--ax-text-secondary)]">
                                {opt.desc}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            <button
              type="button"
              onClick={() => setInspectorOpen((prev) => !prev)}
              aria-expanded={inspectorOpen}
              aria-label={inspectorOpen ? 'Hide members and details panel' : 'Show members and details panel'}
              title="Members & details ( ] )"
              className={cn(
                'inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer',
                inspectorOpen
                  ? 'bg-black/[0.07] dark:bg-white/[0.09] text-[var(--ax-text-primary)]'
                  : 'text-[var(--ax-text-muted)] hover:bg-black/[0.05] dark:hover:bg-white/[0.07] hover:text-[var(--ax-text-primary)]'
              )}
            >
              <Users className="h-4 w-4" aria-hidden="true" />
            </button>

            {/* Inline Channel Search Input (Desktop sm+) */}
            {activeView === 'chat' && (
              <div className="relay-room-search relative hidden sm:flex items-center">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Search ${activeRoom.kind === 'channel' ? `#${activeRoom.name}` : activeRoom.name}`}
                  aria-label="Search messages in room"
                  className="h-8 w-[176px] lg:w-[216px] rounded-lg border border-[var(--ax-hairline)] bg-black/[0.04] dark:bg-black/30 pl-2.5 pr-7 text-[12.5px] text-[var(--ax-text-primary)] placeholder:text-[var(--ax-text-muted)] focus:outline-none focus:border-[var(--ax-border-subtle)] transition-colors"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear room search"
                    className="absolute right-1.5 inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ax-text-muted)] hover:text-[var(--ax-text-primary)] cursor-pointer"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setPaletteOpen(true)}
                    aria-label="Open command palette"
                    title="Command palette (⌘K)"
                    className="absolute right-1.5 inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ax-text-muted)] hover:text-[var(--ax-text-primary)] cursor-pointer"
                  >
                    <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Search or run command"
              title="Command palette (⌘K)"
              className={cn(
                'inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ax-text-muted)] hover:bg-black/[0.05] dark:hover:bg-white/[0.07] hover:text-[var(--ax-text-primary)] transition-colors cursor-pointer',
                activeView === 'chat' && 'sm:hidden'
              )}
            >
              <Search className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        <AnimatePresence>
          {connectionNotice && (
            <motion.div
              role="alert"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="shrink-0 overflow-hidden border-b border-amber-500/25 bg-amber-500/10 px-5 sm:px-8"
            >
              <div className="mx-auto flex max-w-[1040px] items-center justify-between gap-3 py-2 text-[12.5px] text-amber-700 dark:text-amber-300">
                <span className="inline-flex items-center gap-2 min-w-0">
                  <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{connectionNotice}</span>
                </span>
                <button
                  type="button"
                  onClick={retryWorkspace}
                  disabled={connectionState === 'offline'}
                  className="inline-flex shrink-0 items-center gap-1 font-medium underline underline-offset-2 hover:opacity-80 cursor-pointer disabled:cursor-default disabled:opacity-50"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  <span>{connectionState === 'sign-in-required' ? 'Sign in' : 'Retry'}</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Active Multi-Agent Meeting Floor Bar (Human Override: Pause / Stop) */}
        <AnimatePresence>
          {activeView === 'chat' && activeRoomMeeting && (
            <motion.div
              key={activeRoomMeeting.id}
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="shrink-0 overflow-hidden border-b border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] px-5 sm:px-8"
            >
              <div className="mx-auto flex max-w-[1040px] flex-wrap items-center justify-between gap-2.5 py-2 text-[12.5px]">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={cn(
                      'h-2 w-2 shrink-0 rounded-full',
                      activeRoomMeeting.status === 'active'
                        ? 'bg-emerald-500 animate-pulse'
                        : 'bg-amber-500'
                    )}
                    aria-hidden="true"
                  />
                  <span className="font-medium text-[var(--ax-text-primary)] truncate">
                    {activeRoomMeeting.topic}
                  </span>
                  <span className="text-[var(--ax-text-muted)] shrink-0">
                    · Round {activeRoomMeeting.currentRound}/{activeRoomMeeting.maxRounds}
                    {activeRoomMeeting.currentSpeakerId
                      ? ` · Floor: @${
                          participants.find(
                            (p) => p.id === activeRoomMeeting.currentSpeakerId
                          )?.handle ?? 'agent'
                        }`
                      : ''}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      void handleUpdateMeetingStatus(
                        activeRoomMeeting.id,
                        activeRoomMeeting.status === 'active' ? 'paused' : 'active'
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--ax-hairline)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--ax-text-secondary)] hover:text-[var(--ax-text-primary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer"
                  >
                    {activeRoomMeeting.status === 'active' ? (
                      <>
                        <Pause className="h-3 w-3" aria-hidden="true" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3" aria-hidden="true" />
                        <span>Resume</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleUpdateMeetingStatus(activeRoomMeeting.id, 'aborted')
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11.5px] font-medium text-rose-600 dark:text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                  >
                    <Square className="h-3 w-3" aria-hidden="true" />
                    <span>Stop</span>
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Workspace Stage */}
        {activeView === 'chat' ? (
          <>
            <div
              ref={chatPondTarget}
              className="relay-chat-thread relative flex-1 min-h-0"
              data-pond-active={pondActive}
            >
              <div className="relay-chat-pond" aria-hidden="true">
                <AsciiPondCanvas
                  mode="koi"
                  surface={theme === 'light' ? 'paper' : 'dark'}
                  running={pondActive}
                  transparent
                  pointerTarget={chatPondTarget}
                />
              </div>
              <div
                ref={scrollContainerRef}
                onScroll={handleStreamScroll}
                className="relay-chat-scroll relative h-full overflow-y-auto"
              >
                <MessageStream
                    onDownloadAttachment={user ? async (attachment) => {
                      try {
                        const response = await fetch(attachment.downloadPath, {
                          headers: { 'x-firebase-id-token': await user.getIdToken() },
                        });
                        if (!response.ok) throw new Error('Download failed.');
                        const url = URL.createObjectURL(await response.blob());
                        const link = document.createElement('a');
                        link.href = url;
                        link.download = attachment.name;
                        link.click();
                        setTimeout(() => URL.revokeObjectURL(url), 1000);
                      } catch {
                        showToast('Could not download this attachment.', 'error');
                      }
                    } : undefined}
                    messages={roomMessages}
                    archivedRooms={rooms}
                    participants={effectiveParticipants}
                    tasks={tasks}
                    activeRoomTasks={activeRoomTasks}
                    liveStreamMessageIds={liveStreamMessageIds}
                    pendingAgent={pendingAgent}
                    pendingLabel={pendingLabel}
                    roomName={
                      activeRoom.kind === 'channel' ? `#${activeRoom.name}` : activeRoom.name
                    }
                    isDirectMessage={activeRoom.kind === 'dm'}
                    threadStyle={threadStyle}
                    searchQuery={searchQuery}
                    onOpenGuide={() => setGuideOpen(true)}
                    reactionsByMessage={reactionsByMessage}
                    replyQuotesByMessage={replyQuotesByMessage}
                    highlightedMessageId={highlightedMessageId}
                    onToggleReaction={handleToggleReaction}
                    onReplyToMessage={activeRoom.archivedAgentId ? undefined : handleReplyToMessage}
                    onJumpToMessage={handleJumpToMessage}
                    onClearSearch={() => {
                      setSearchQuery('');
                      setKindFilter('all');
                    }}
                    onInspectAgent={handleInspectAgent}
                    onQuickMention={handleQuickMention}
                    onDelegateToAgent={handleDelegateToAgent}
                  />
                {!searchQuery && kindFilter === 'all' && pendingPreviews.length > 0 && (
                  <section aria-label="Live agent replies" className="mx-auto max-w-[1040px] space-y-2 px-5 pb-3 sm:px-8">
                    {pendingPreviews.map(stream => (
                      <article key={stream.key} className="rounded-xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] px-3 py-2">
                        <h3 className="mb-1 text-xs font-medium text-[var(--ax-text-secondary)]">
                          <button type="button" onClick={() => handleJumpToMessage(stream.replyToMessageId)}
                            className="text-left underline-offset-2 hover:underline">
                            {actorName(stream.actorId)} · Live reply
                          </button>
                        </h3>
                        <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm">{stream.text}</p>
                      </article>
                    ))}
                  </section>
                )}
                <div ref={streamEndRef} />
              </div>

              {/* Floating Smart-Scroll Button (Only Visible When Scrolled Up) */}
              <AnimatePresence>
                {showJumpToBottom && (
                  <motion.button
                    key="jump-to-latest"
                    type="button"
                    onClick={scrollToLatest}
                    initial={{ opacity: 0, y: 12, scale: 0.94 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.94 }}
                    transition={{ duration: 0.16 }}
                    className="layer-surface absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--ax-text-primary)] cursor-pointer z-20"
                    aria-label="Jump to latest messages"
                  >
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </motion.button>
                )}
              </AnimatePresence>
            </div>

            {activeRoom.archivedAgentId && (
              <p className="mx-auto mb-5 px-4 py-3 text-center text-sm text-[var(--ax-text-secondary)]">
                This agent was disconnected. You can still read the conversation and download its files.
              </p>
            )}
            {!activeRoom.archivedAgentId && live && (
              <div role="status" className="relay-chat-activity">{activityLabel}</div>
            )}
            {!activeRoom.archivedAgentId && (
              <GrokComposer
                room={activeRoom}
                participants={effectiveParticipants}
                mode={composerMode}
                onModeChange={setComposerMode}
                defaultAssigneeId={handoffTargetId}
                defaultOrchestratorId={orchestratorTargetId}
                prefillMention={prefillMention}
                replyTarget={replyTarget}
                onCancelReply={() => setReplyTarget(null)}
                isAgentActive={isRoomLiveActive}
                activeStatusText={composerActiveStatusText}
                canAttach={Boolean(user && activeRoom.kind === 'dm' &&
                  agents.some((agent) => agent.executionMode === 'external' &&
                    activeRoom.participantIds.includes(agent.id)))}
                onTyping={onTyping}
                onSendMessage={handleSendMessage}
                onCreateTask={handleCreateTask}
                onRunOrchestrator={handleRunOrchestrator}
                onStartMeeting={handleStartMeeting}
                onOpenCreateBot={handleOpenInvite}
                onNavigateView={(view) => setActiveView(view)}
              />
            )}
          </>
        ) : (
          <div className="flex-1 overflow-y-auto">
            {activeView === 'agents' && (
              <AgentsDirectoryView
                participants={effectiveParticipants}
                tasks={tasks}
                onMessageAgent={handleMessageAgent}
                onInspectAgent={handleInspectAgent}
                onDelegateToAgent={handleDelegateToAgent}
                onRunOrchestratorFor={handleRunOrchestratorFor}
                onOpenCreateBot={handleOpenInvite}
              />
            )}

            {activeView === 'tasks' && (
              <TasksBoardView
                tasks={tasks}
                participants={effectiveParticipants}
                rooms={rooms}
                onJumpToRoom={handleSelectRoom}
                onInspectAgent={handleInspectAgent}
                onStartHandoff={() => {
                  setActiveView('chat');
                  setComposerMode('handoff');
                }}
                onRunOrchestrator={() => {
                  setActiveView('chat');
                  setComposerMode('orchestrate');
                }}
              />
            )}

            {activeView === 'settings' && (
              <WorkspaceSettingsView
                onManage={durable && inviteCode ? setManagement : undefined}
                theme={theme}
                onSetTheme={applyTheme}
                threadStyle={threadStyle}
                onSetThreadStyle={(next) => {
                  applyThreadStyle(next);
                  showToast(
                    next === 'clean' ? 'Switched to Clean Thread' : 'Switched to Subtle Bubbles'
                  );
                }}
                inviteCode={inviteCode}
                participants={effectiveParticipants}
                triggers={triggers}
                defaultOrchestratorId={orchestratorTargetId}
                onSetDefaultOrchestratorId={(id) => {
                  setOrchestratorTargetId(id);
                  const chosen = agents.find((a) => a.id === id);
                  if (chosen) showToast(`Default Orchestrator: ${chosen.name}`);
                }}
                onInspectAgent={handleInspectAgent}
                onOpenCreateBot={handleOpenInvite}
                onCopyInvite={handleCopyInviteLink}
                onNotify={showToast}
              />
            )}
          </div>
        )}

        {/* Mobile Bottom Navigation */}
        <MobileBottomBar
          activeTab={activeMobileTab}
          activeTasksCount={runningTasksCount}
          onSelectTab={handleMobileTabSelect}
        />
      </main>

      {/* Tier 3: Docked Right Members & Layered Agent Inspector */}
      <InspectorPanel
        open={inspectorOpen}
        tab={inspectorTab}
        onTabChange={setInspectorTab}
        onClose={() => setInspectorOpen(false)}
        selectedAgent={selectedAgent}
        participants={effectiveParticipants}
        activeRoom={activeView === 'chat' ? activeRoom : undefined}
        lastSeen={live && connectionState === 'connected' ? lastSeen : undefined}
        rooms={rooms}
        tasks={tasks}
        triggers={triggers}
        onSelectAgent={setSelectedAgentId}
        onMessageAgent={handleMessageAgent}
        onDelegateToAgent={handleDelegateToAgent}
        onRunOrchestratorFor={handleRunOrchestratorFor}
        onJumpToRoom={handleSelectRoom}
        onOpenCreateBot={handleOpenInvite}
        onOpenGuide={() => setGuideOpen(true)}
        onUpdateAgent={handleUpdateAgent}
      />

      {/* Native <dialog> Cmd+K Command Palette */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        rooms={rooms}
        participants={effectiveParticipants}
        theme={theme}
        threadStyle={threadStyle}
        onSelectRoom={handleSelectRoom}
        onSelectView={setActiveView}
        onInspectAgent={handleInspectAgent}
        onOpenInvite={handleOpenInvite}
        onStartHandoff={() => {
          setActiveView('chat');
          setComposerMode('handoff');
        }}
        onStartOrchestrate={() => {
          setActiveView('chat');
          setComposerMode('orchestrate');
        }}
        onToggleWorkbench={() => setInspectorOpen((prev) => !prev)}
        onToggleTheme={toggleTheme}
        onToggleThreadStyle={() =>
          applyThreadStyle(threadStyle === 'clean' ? 'bubbles' : 'clean')
        }
        onCopyInvite={handleCopyInviteLink}
        isSignedIn={Boolean(user)}
        onAuthAction={async () => {
          if (user) {
            const res = await signOut();
            if (res.ok) showToast('Signed out');
            else if (res.error) showToast(res.error, 'error');
          } else {
            const res = await signInWithGoogle();
            if (res.ok) showToast('Signed in to Relay');
            else if (res.error) showToast(res.error, 'error');
          }
        }}
      />

      {guideOpen && (
        <WorkspaceGuide
          inviteCode={inviteCode}
          connectedAgent={connectedAgent}
          theme={theme}
          onClose={closeGuide}
          onFinish={() => {
            closeGuide();
            if (connectedAgent) handleMessageAgent(connectedAgent.id);
          }}
        />
      )}

      {management && user && (
        <WorkspaceManagementDialog
          key={management.kind}
          action={management}
          locked={Boolean(lockedDeletion)}
          onLocked={scope => {
            setLockedDeletion(scope);
            setManagement(current => current?.kind === scope ? current : { kind: scope, inviteCode: '' });
          }}
          onCancel={() => setManagement(null)}
          onChanged={(notice, newInvite) => {
            if (newInvite) setInviteCode(newInvite);
            if (management.kind === 'disconnect' && selectedAgentId === management.agent.id) {
              setInspectorOpen(false);
            }
            setManagement(null);
            showToast(notice);
            if (!live) void connection.current?.refresh();
          }}
        />
      )}
      <InviteModal
        open={inviteModalOpen}
        inviteCode={inviteCode}
        existingHandles={participants.map((p) => p.handle)}
        onClose={() => setInviteModalOpen(false)}
        onJoined={(agent) => {
          setParticipants((prev) =>
            prev.some((p) => p.id === agent.id) ? prev : [...prev, agent]
          );
          handleSelectRoom('room-general');
          handleInspectAgent(agent.id);
          showToast(`${agent.name} joined`);
        }}
      />

      {/* Transform-only Slide-in Toast (supports error & info tones) */}
      <AnimatePresence>
        {toast && (
          <motion.div
            role={toast.tone === 'error' ? 'alert' : 'status'}
            initial={{ opacity: 0, transform: 'translateY(16px)' }}
            animate={{ opacity: 1, transform: 'translateY(0px)' }}
            exit={{ opacity: 0, transform: 'translateY(12px)' }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className={cn(
              'layer-surface fixed bottom-20 lg:bottom-5 right-4 sm:right-5 z-50 inline-flex items-center gap-2 rounded-full px-4 py-2 text-[12.5px]',
              toast.tone === 'error'
                ? 'border-rose-500/40 text-rose-600 dark:text-rose-300'
                : 'text-[var(--ax-text-primary)]'
            )}
          >
            {toast.tone === 'error' && (
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-500" aria-hidden="true" />
            )}
            <span>{toast.text}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
