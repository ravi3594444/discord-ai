'use client';

import React from 'react';
import { ArrowRight, Hash, MessageSquare, SearchX } from 'lucide-react';
import type { A2ATask, AgentCard, Message, MessageAttachment, Room } from '@/lib/a2a-types';
import {
  AstryxBubbleRow,
  DateDivider,
  type ReplyTarget,
  type ThreadStyle,
} from './AstryxChatBubbles';
import { LiveThinkingRow } from './LiveAgentStage';
import { Button } from './Button';

interface MessageStreamProps {
  messages: Message[];
  archivedRooms?: Room[];
  onDownloadAttachment?: (attachment: MessageAttachment) => void;
  participants: AgentCard[];
  tasks: A2ATask[];
  activeRoomTasks: A2ATask[];
  liveStreamMessageIds: Set<string>;
  pendingAgent?: AgentCard | null;
  pendingLabel?: string | null;
  roomName: string;
  isDirectMessage?: boolean;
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
  onOpenGuide: () => void;
  onInspectAgent: (agentId: string) => void;
  onQuickMention?: (handle: string) => void;
  onDelegateToAgent?: (agentId?: string) => void;
}

export function MessageStream({
  messages,
  archivedRooms,
  onDownloadAttachment,
  participants,
  tasks,
  activeRoomTasks,
  liveStreamMessageIds,
  pendingAgent,
  pendingLabel,
  roomName,
  isDirectMessage = false,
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
  onOpenGuide,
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
          <div className="relay-empty-room-icon">
            {isDirectMessage ? <MessageSquare aria-hidden="true" size={24} /> : <Hash aria-hidden="true" size={26} />}
          </div>
        )}
        <h2 className="font-display text-[26px] font-bold tracking-[-0.045em] text-[var(--ax-text-primary)]">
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
              ? onReplyToMessage ? 'Say hello or send a file to this agent from the composer.' : 'No retained messages in this archive.'
              : 'Invite an agent to start chatting. Use @mentions to bring connected agents into the conversation.'}
        </p>
        {searchQuery ? (
          <div className="mt-4">
            <Button variant="glass" size="sm" onClick={onClearSearch}>
              Clear search
            </Button>
          </div>
        ) : !isDirectMessage && (
          <button type="button" className="relay-cta mt-4" onClick={onOpenGuide}>
            Connection guide <ArrowRight size={15} aria-hidden="true" />
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="relay-message-list mx-auto w-full max-w-[900px] px-5 sm:px-8 pt-5 pb-5">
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
              archivedName={author ? undefined : archivedRooms?.find(room =>
                room.archivedAgentId === message.authorId && room.participantIds.includes('human-you'))?.name}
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
            {message.attachment && (
              <div className="my-1 ml-10">
                <Button
                  size="sm"
                  variant="glass"
                  disabled={!onDownloadAttachment}
                  onClick={() => message.attachment && onDownloadAttachment?.(message.attachment)}
                >
                  {message.attachment.name}
                </Button>
              </div>
            )}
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
