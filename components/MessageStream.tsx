'use client';

import React from 'react';
import Link from 'next/link';
import { SearchX } from 'lucide-react';
import type { A2ATask, AgentCard, Message, RoomListenMode } from '@/lib/a2a-types';
import {
  AstryxBubbleRow,
  DateDivider,
  type ReplyTarget,
  type ThreadStyle,
} from './AstryxChatBubbles';
import { LiveThinkingRow } from './LiveAgentStage';
import { AsciiPondCanvas } from './AsciiPondCanvas';
import { Button } from './Button';

interface MessageStreamProps {
  messages: Message[];
  participants: AgentCard[];
  tasks: A2ATask[];
  activeRoomTasks: A2ATask[];
  liveStreamMessageIds: Set<string>;
  pendingAgent?: AgentCard | null;
  pendingLabel?: string | null;
  roomName: string;
  isDirectMessage?: boolean;
  listenMode?: RoomListenMode;
  threadStyle?: ThreadStyle;
  loading?: boolean;
  searchQuery: string;
  reactionsByMessage?: Record<string, string[]>;
  replyQuotesByMessage?: Record<string, ReplyTarget>;
  highlightedMessageId?: string | null;
  onToggleReaction?: (messageId: string, emoji: string) => void;
  onReplyToMessage?: (target: ReplyTarget) => void;
  onJumpToMessage?: (messageId: string) => void;
  onClearSearch: () => void;
  onInspectAgent: (agentId: string) => void;
  onQuickMention?: (handle: string) => void;
  onDelegateToAgent?: (agentId?: string) => void;
}

export function MessageStream({
  messages,
  participants,
  tasks,
  activeRoomTasks,
  liveStreamMessageIds,
  pendingAgent,
  pendingLabel,
  roomName,
  isDirectMessage = false,
  listenMode = 'smart',
  threadStyle = 'clean',
  loading = false,
  searchQuery,
  reactionsByMessage = {},
  replyQuotesByMessage = {},
  highlightedMessageId = null,
  onToggleReaction,
  onReplyToMessage,
  onJumpToMessage,
  onClearSearch,
  onInspectAgent,
  onQuickMention,
  onDelegateToAgent,
}: MessageStreamProps) {
  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[1040px] px-5 sm:px-8 pt-6 pb-8 space-y-6">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-start gap-3.5 animate-pulse">
            <div className="h-9 w-9 rounded-xl bg-black/[0.07] dark:bg-white/[0.07] shrink-0" />
            <div className="space-y-2.5 flex-1 max-w-[65%]">
              <div className="h-3.5 w-28 rounded-md bg-black/[0.07] dark:bg-white/[0.07]" />
              <div className="h-4 w-full rounded-md bg-black/[0.05] dark:bg-white/[0.05]" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (messages.length === 0) {
    return (
      <div className="mx-auto flex h-full w-full max-w-[1040px] flex-col items-center justify-center px-6 py-20 text-center">
        {searchQuery ? (
          <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] text-[var(--ax-text-secondary)]">
            <SearchX className="h-5 w-5" aria-hidden="true" />
          </div>
        ) : (
          <div className="mb-5 h-[84px] w-[240px] overflow-hidden rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)]">
            <AsciiPondCanvas mode="agents" variant="mini" surface="dark" />
          </div>
        )}
        <h2 className="font-display text-[18px] font-semibold tracking-[-0.02em] text-[var(--ax-text-primary)]">
          {searchQuery
            ? `No matches in ${roomName}`
            : isDirectMessage
              ? roomName
              : `Welcome to ${roomName}`}
        </h2>
        <p className="mt-1.5 max-w-sm text-[13.5px] leading-relaxed text-[var(--ax-text-secondary)]">
          {searchQuery
            ? 'Clear the filter to see the full conversation.'
            : isDirectMessage
              ? 'Send a message below — every direct message triggers this bot automatically.'
              : 'Tag @codex to delegate tasks or open a meeting, mention any @bot directly, or type / for commands.'}
        </p>
        {searchQuery ? (
          <div className="mt-4">
            <Button variant="glass" size="sm" onClick={onClearSearch}>
              Clear search
            </Button>
          </div>
        ) : (
          <Link
            href="/docs"
            className="mt-4 text-[12px] text-[var(--ax-text-muted)] hover:text-[var(--ax-text-primary)] underline underline-offset-4 transition-colors"
          >
            How message triggers work
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1040px] px-5 sm:px-8 pt-6 pb-8">
      {!searchQuery && (
        <div className="mb-6 pb-5 border-b border-[var(--ax-hairline)]">
          <h2 className="font-chat text-[24px] font-bold tracking-[-0.02em] text-[var(--ax-text-primary)]">
            {isDirectMessage ? roomName : `Welcome to ${roomName}`}
          </h2>
          <p className="mt-1 font-chat text-[14.5px] leading-relaxed text-[var(--ax-text-secondary)]">
            {isDirectMessage
              ? `Direct A2A channel with ${roomName}. Every message goes straight to this agent — no @mention needed.`
              : listenMode === 'mention'
                ? `Start of the ${roomName} channel. Mention-only mode — tag @handle, @everyone, or reply to a bot to wake it.`
                : listenMode === 'open'
                  ? `Start of the ${roomName} channel. All bots listen (up to 3 relevant replies per prompt; casual chatter ignored).`
                  : `Start of the ${roomName} channel. Smart Listen is on — drop a plan, call a bot by name, or tag @codex anytime without bot spam.`}
          </p>
        </div>
      )}

      {messages.map((message, index) => {
        const prev = messages[index - 1];
        const next = messages[index + 1];
        const author = participants.find((p) => p.id === message.authorId);
        const task = message.taskId
          ? tasks.find((t) => t.id === message.taskId)
          : undefined;

        // Deterministic UTC calendar day key for SSR-safe date dividers
        const dayKey = message.createdAt.slice(0, 10);
        const prevDayKey = prev ? prev.createdAt.slice(0, 10) : null;
        const showDateDivider = dayKey !== prevDayKey;

        const isSameAuthorAsPrev =
          !showDateDivider &&
          Boolean(prev) &&
          prev.authorId === message.authorId &&
          prev.kind === 'chat' &&
          message.kind === 'chat' &&
          !replyQuotesByMessage[message.id];

        const isSameAuthorAsNext =
          Boolean(next) &&
          next.createdAt.slice(0, 10) === dayKey &&
          next.authorId === message.authorId &&
          next.kind === 'chat' &&
          message.kind === 'chat' &&
          !replyQuotesByMessage[next.id];

        const shouldStream =
          author?.kind === 'agent' && liveStreamMessageIds.has(message.id);

        return (
          <React.Fragment key={message.id}>
            {showDateDivider && <DateDivider iso={message.createdAt} />}
            <AstryxBubbleRow
              message={message}
              author={author}
              task={task}
              participants={participants}
              isFirstInGroup={!isSameAuthorAsPrev}
              isLastInGroup={!isSameAuthorAsNext}
              shouldStream={shouldStream}
              isDirectMessage={isDirectMessage}
              threadStyle={threadStyle}
              replyQuote={replyQuotesByMessage[message.id]}
              reactions={reactionsByMessage[message.id]}
              highlighted={highlightedMessageId === message.id}
              onToggleReaction={onToggleReaction}
              onReplyToMessage={onReplyToMessage}
              onJumpToMessage={onJumpToMessage}
              onInspectAgent={onInspectAgent}
              onQuickMention={onQuickMention}
              onDelegateToAgent={onDelegateToAgent}
            />
          </React.Fragment>
        );
      })}

      {/* Appears ONLY while an agent is actively thinking or executing */}
      <LiveThinkingRow
        activeTasks={activeRoomTasks}
        pendingAgent={pendingAgent}
        pendingLabel={pendingLabel}
        participants={participants}
        onInspectAgent={onInspectAgent}
      />
    </div>
  );
}
