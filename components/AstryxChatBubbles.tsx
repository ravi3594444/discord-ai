'use client';

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  ChevronRight,
  Loader2,
  AlertCircle,
  Reply,
  GitPullRequestArrow,
  SlidersHorizontal,
  Copy,
  Check,
  CornerUpRight,
} from 'lucide-react';
import type { A2ATask, AgentCard, Message } from '@/lib/a2a-types';
import { AnimatedBotAvatar } from './AnimatedBotAvatar';
import { cn } from '@/lib/utils';

export type ThreadStyle = 'clean' | 'bubbles';

export interface ReplyTarget {
  messageId: string;
  authorName: string;
  authorHandle?: string;
  excerpt: string;
}

const QUICK_REACTIONS = ['👍', '⚡', '✅'] as const;

const emptySubscribe = () => () => {};
const getIsClient = () => true;
const getIsServer = () => false;

/**
 * Deterministic UTC time formatter — safe for SSR and hydration in every timezone.
 */
export function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Renders deterministic time during SSR and switches seamlessly to local browser time
 * after hydration with zero React hydration mismatch.
 */
export function ShortTime({ iso, className }: { iso: string; className?: string }) {
  const isClient = useSyncExternalStore(emptySubscribe, getIsClient, getIsServer);
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;

  const label = isClient
    ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : formatShortTime(iso);

  return (
    <time dateTime={iso} className={className}>
      {label}
    </time>
  );
}

/**
 * SSR-safe Date Divider label (Discord / Telegram style hairline divider between days).
 */
export function DateDivider({ iso }: { iso: string }) {
  const isClient = useSyncExternalStore(emptySubscribe, getIsClient, getIsServer);
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;

  let label = date.toISOString().slice(0, 10);
  if (isClient) {
    const now = new Date();
    const sameDay =
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate();
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const isYesterday =
      date.getFullYear() === yesterday.getFullYear() &&
      date.getMonth() === yesterday.getMonth() &&
      date.getDate() === yesterday.getDate();

    if (sameDay) {
      label = 'Today';
    } else if (isYesterday) {
      label = 'Yesterday';
    } else {
      label = date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
    }
  }

  return (
    <div
      role="separator"
      aria-label={label}
      className="my-5 flex items-center gap-3 select-none"
    >
      <div className="h-px flex-1 bg-[var(--ax-hairline)]" />
      <span className="text-[11px] font-medium text-[var(--ax-text-muted)] px-1">
        {label}
      </span>
      <div className="h-px flex-1 bg-[var(--ax-hairline)]" />
    </div>
  );
}

function renderHighlightedBody(
  text: string,
  participants: AgentCard[],
  onInspectAgent: (agentId: string) => void
): React.ReactNode {
  const parts = text.split(/(@[a-zA-Z0-9-_]+|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('@') && part.length > 1) {
      const handle = part.slice(1).toLowerCase();
      const matched = participants.find((p) => p.handle.toLowerCase() === handle);
      if (matched && matched.kind === 'agent') {
        return (
          <button
            key={idx}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onInspectAgent(matched.id);
            }}
            className="inline rounded-md bg-black/[0.06] dark:bg-white/[0.09] px-1 py-0.2 font-medium text-[var(--ax-text-primary)] hover:bg-black/[0.11] dark:hover:bg-white/[0.16] transition-colors cursor-pointer"
          >
            {part}
          </button>
        );
      }
      return (
        <span
          key={idx}
          className="rounded-md bg-black/[0.05] dark:bg-white/[0.08] px-1 py-0.2 font-medium text-[var(--ax-text-primary)]"
        >
          {part}
        </span>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded-md bg-black/[0.055] dark:bg-white/[0.08] px-1.5 py-0.5 font-mono text-[12.5px] text-[var(--ax-text-primary)]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

/**
 * Smooth token-by-token streaming renderer for newly arrived live agent replies.
 * Existing history renders immediately with zero delay.
 */
function StreamingMessageBody({
  text,
  shouldStream,
  participants,
  onInspectAgent,
}: {
  text: string;
  shouldStream: boolean;
  participants: AgentCard[];
  onInspectAgent: (agentId: string) => void;
}) {
  const [visibleChars, setVisibleChars] = useState(shouldStream ? 0 : text.length);

  useEffect(() => {
    if (!shouldStream) {
      queueMicrotask(() => setVisibleChars(text.length));
      return;
    }

    let current = 0;
    const total = text.length;
    const stepSize = total > 240 ? 6 : 4;

    const timer = window.setInterval(() => {
      current = Math.min(total, current + stepSize);
      setVisibleChars(current);
      if (current >= total) {
        window.clearInterval(timer);
      }
    }, 18);

    return () => window.clearInterval(timer);
  }, [text, shouldStream]);

  const isStreaming = shouldStream && visibleChars < text.length;
  const displayed = isStreaming ? text.slice(0, visibleChars) : text;

  return (
    <>
      {renderHighlightedBody(displayed, participants, onInspectAgent)}
      {isStreaming && <span className="stream-caret" aria-hidden="true" />}
    </>
  );
}

/**
 * Strictly Layered MCP Execution Trace — Collapsed by default into ONE quiet inline line.
 * Expands smoothly via Section 13 Estrela (400ms) only when clicked.
 */
function LayeredMcpDisclosure({
  task,
  assignee,
  onInspectAgent,
}: {
  task: A2ATask;
  assignee?: AgentCard;
  onInspectAgent: (agentId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const isRunning = task.status === 'working';

  return (
    <div className="mt-2.5 max-w-[680px] rounded-xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] overflow-hidden font-chat">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="group/mcp flex w-full items-start justify-between gap-3 px-3.5 py-3 text-left hover:bg-black/[0.02] dark:hover:bg-white/[0.025] transition-colors cursor-pointer"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            {isRunning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-500 shrink-0" aria-hidden="true" />
            ) : task.status === 'failed' ? (
              <AlertCircle className="h-3.5 w-3.5 text-rose-500 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" aria-hidden="true" />
            )}
            <span className={cn('text-[13.5px] font-medium text-[var(--ax-text-primary)] truncate', isRunning && 'kinetic-shimmer-text')}>
              {task.title}
            </span>
          </div>

          {task.artifactSummary && (
            <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--ax-text-secondary)] line-clamp-2">
              {task.artifactSummary}
            </p>
          )}

          <div className="mt-1.5 flex items-center gap-2 text-[11.5px] text-[var(--ax-text-muted)]">
            <span className="font-mono tabular-nums">
              {task.mcpSteps.length} {task.mcpSteps.length === 1 ? 'MCP step' : 'MCP steps'}
            </span>
            {assignee && (
              <>
                <span aria-hidden="true">·</span>
                <span>{assignee.name}</span>
              </>
            )}
          </div>
        </div>

        <span className="inline-flex shrink-0 items-center gap-1 pt-0.5 text-[11.5px] font-medium text-[var(--ax-text-muted)] group-hover/mcp:text-[var(--ax-text-primary)] transition-colors">
          <span>{open ? 'Hide' : 'Details'}</span>
          <ChevronRight
            className={cn(
              'h-3.5 w-3.5 transition-transform duration-200',
              open && 'rotate-90'
            )}
            aria-hidden="true"
          />
        </span>
      </button>

      {/* Smooth 400ms layered reveal for individual MCP tool calls */}
      <div className="estrela-panel" data-open={open}>
        <div className="estrela-inner">
          <div className="border-t border-[var(--ax-hairline)] bg-black/[0.02] dark:bg-black/20 px-3.5 py-3 space-y-2">
            {task.mcpSteps.length > 0 ? (
              <div className="space-y-1.5">
                {task.mcpSteps.map((step) => (
                  <div
                    key={step.id}
                    className="flex flex-col gap-0.5 rounded-lg bg-black/[0.03] dark:bg-white/[0.035] px-2.5 py-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11.5px] text-[var(--ax-text-primary)] truncate">
                        {step.tool}
                      </span>
                      <span className="font-mono text-[10.5px] tabular-nums text-[var(--ax-text-muted)] shrink-0">
                        {step.durationMs}ms
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--ax-text-secondary)] leading-snug">
                      {step.outputSummary}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="kinetic-shimmer-text text-[12px]">
                Waiting for {assignee?.name ?? 'agent'}…
              </p>
            )}

            {assignee && (
              <button
                type="button"
                onClick={() => onInspectAgent(assignee.id)}
                className="text-[11.5px] font-medium text-[var(--ax-text-muted)] hover:text-[var(--ax-text-primary)] underline underline-offset-2 cursor-pointer"
              >
                Inspect {assignee.name}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface AstryxBubbleRowProps {
  message: Message;
  author?: AgentCard;
  archivedName?: string;
  task?: A2ATask;
  participants: AgentCard[];
  isFirstInGroup: boolean;
  isLastInGroup: boolean;
  shouldStream?: boolean;
  isDirectMessage: boolean;
  threadStyle?: ThreadStyle;
  replyQuote?: ReplyTarget;
  reactions?: string[];
  highlighted?: boolean;
  onToggleReaction?: (messageId: string, emoji: string) => void;
  onReplyToMessage?: (target: ReplyTarget) => void;
  onJumpToMessage?: (messageId: string) => void;
  onInspectAgent: (agentId: string) => void;
  onQuickMention?: (handle: string) => void;
  onDelegateToAgent?: (agentId: string) => void;
}

export function AstryxBubbleRow({
  message,
  author,
  archivedName,
  task,
  participants,
  isFirstInGroup,
  isLastInGroup,
  shouldStream = false,
  isDirectMessage,
  threadStyle = 'clean',
  replyQuote,
  reactions = [],
  highlighted = false,
  onToggleReaction,
  onReplyToMessage,
  onJumpToMessage,
  onInspectAgent,
  onQuickMention,
  onDelegateToAgent,
}: AstryxBubbleRowProps) {
  const [copied, setCopied] = useState(false);
  const authorName = author?.name ?? (archivedName ? archivedName + ' (disconnected)' : 'Agent');
  const isOutgoing = author?.kind === 'human';
  const assignee = task
    ? participants.find((p) => p.id === task.assigneeId)
    : undefined;

  // Only show the collapsible trace once on the completed report (or while actively running)
  const showTrace =
    Boolean(task) &&
    (message.kind === 'task_report' ||
      (message.kind === 'task_handoff' && task?.status === 'working'));

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.body);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked
    }
  };

  const triggerReply = () => {
    const excerpt =
      message.body.length > 72 ? `${message.body.slice(0, 72)}…` : message.body;
    if (onReplyToMessage) {
      onReplyToMessage({
        messageId: message.id,
        authorName: isOutgoing ? 'You' : authorName,
        authorHandle: author?.kind === 'agent' ? author.handle : undefined,
        excerpt,
      });
    } else if (author && onQuickMention) {
      onQuickMention(author.handle);
    }
  };

  const renderReactionsRow = (alignRight = false) => {
    if (reactions.length === 0 || !onToggleReaction) return null;
    return (
      <div
        className={cn(
          'mt-1.5 flex flex-wrap items-center gap-1',
          alignRight && 'justify-end'
        )}
      >
        {reactions.map((emoji) => (
          <button
            key={emoji}
            type="button"
            onClick={() => onToggleReaction(message.id, emoji)}
            aria-label={`Remove ${emoji} reaction`}
            className="inline-flex items-center gap-1 rounded-full border border-[var(--ax-border-subtle)] bg-black/[0.04] dark:bg-white/[0.07] px-2 py-0.5 text-[11.5px] text-[var(--ax-text-primary)] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] active:scale-[0.95] transition cursor-pointer"
          >
            <span>{emoji}</span>
            <span className="font-mono text-[10.5px] tabular-nums text-[var(--ax-text-secondary)]">
              1
            </span>
          </button>
        ))}
      </div>
    );
  };

  // Outgoing Human Message in Optional Bubbles Mode
  if (isOutgoing && threadStyle === 'bubbles') {
    const outgoingRadius = cn(
      'rounded-[20px]',
      !isFirstInGroup && 'rounded-tr-[6px]',
      !isLastInGroup && 'rounded-br-[6px]'
    );

    return (
      <motion.div
        id={`msg-${message.id}`}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
        className={cn(
          'group relative flex w-full flex-col items-end rounded-2xl px-2 py-1 -mx-2 transition-colors',
          isFirstInGroup ? 'mt-5' : 'mt-1.5',
          highlighted && 'bg-black/[0.05] dark:bg-white/[0.06]'
        )}
      >
        {replyQuote && (
          <button
            type="button"
            onClick={() => onJumpToMessage?.(replyQuote.messageId)}
            className="mb-1 inline-flex max-w-[75%] items-center gap-1.5 text-[11.5px] text-[var(--ax-text-muted)] hover:text-[var(--ax-text-primary)] transition-colors cursor-pointer"
          >
            <CornerUpRight className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
            <span className="font-medium shrink-0">{replyQuote.authorName}</span>
            <span className="truncate opacity-80">{replyQuote.excerpt}</span>
          </button>
        )}

        <div className="relative flex items-end justify-end gap-2 w-full">
          <div className="hidden sm:flex items-center gap-0.5 rounded-xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] p-0.5 shadow-sm opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-150 shrink-0 self-center">
            {onToggleReaction &&
              QUICK_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onToggleReaction(message.id, emoji)}
                  aria-label={`React with ${emoji}`}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[12px] hover:bg-black/[0.06] dark:hover:bg-white/[0.09] active:scale-[0.9] transition cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            {onReplyToMessage && <button
              type="button"
              onClick={triggerReply}
              title="Reply"
              aria-label="Reply to message"
              className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[var(--ax-text-muted)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] hover:text-[var(--ax-text-primary)] cursor-pointer"
            >
              <Reply className="h-3.5 w-3.5" aria-hidden="true" />
            </button>}
            <button
              type="button"
              onClick={handleCopy}
              title="Copy"
              aria-label="Copy message"
              className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[var(--ax-text-muted)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] hover:text-[var(--ax-text-primary)] cursor-pointer"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>

          <div className="flex flex-col items-end min-w-0 max-w-[82%] sm:max-w-[68%]">
            <div
              className={cn(
                'dm-bubble-out px-4 py-2.5 text-[15px] leading-[1.55] break-words',
                outgoingRadius
              )}
            >
              <p className="whitespace-pre-wrap">
                {renderHighlightedBody(message.body, participants, onInspectAgent)}
              </p>
            </div>
            {renderReactionsRow(true)}
            {isLastInGroup && (
              <ShortTime
                iso={message.createdAt}
                className="mt-1 px-1 text-[11px] text-[var(--ax-text-muted)] opacity-0 group-hover:opacity-100 transition-opacity duration-150 tabular-nums"
              />
            )}
          </div>
        </div>
      </motion.div>
    );
  }

  // Unified Full-Width Left-Aligned Editorial Channel Feed (Default Clean Mode)
  if (threadStyle === 'clean') {
    return (
      <motion.article
        id={`msg-${message.id}`}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
        className={cn(
          'group relative flex w-full items-start gap-3.5 rounded-xl px-3 py-1.5 -mx-3 transition-colors hover:bg-black/[0.025] dark:hover:bg-white/[0.028]',
          isFirstInGroup ? 'mt-4' : 'mt-0.5',
          highlighted && 'bg-black/[0.055] dark:bg-white/[0.065]'
        )}
      >
        {/* Floating Top-Right Hover Action Toolbar */}
        <div className="hidden sm:flex items-center gap-0.5 rounded-xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] p-0.5 shadow-md absolute -top-3 right-3 z-10 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-150">
          {onToggleReaction &&
            QUICK_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => onToggleReaction(message.id, emoji)}
                aria-label={`React with ${emoji}`}
                className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[12px] hover:bg-black/[0.06] dark:hover:bg-white/[0.09] active:scale-[0.9] transition cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          {onToggleReaction && (
            <span className="mx-0.5 h-3.5 w-px bg-[var(--ax-hairline)]" aria-hidden="true" />
          )}
          {onReplyToMessage && <button
            type="button"
            onClick={triggerReply}
            title={`Reply to ${authorName}`}
            aria-label={`Reply to ${authorName}`}
            className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[var(--ax-text-muted)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] hover:text-[var(--ax-text-primary)] cursor-pointer"
          >
            <Reply className="h-3.5 w-3.5" aria-hidden="true" />
          </button>}
          {author && !isOutgoing && onDelegateToAgent && (
            <button
              type="button"
              onClick={() => onDelegateToAgent(author.id)}
              title={`Assign task to ${author.name}`}
              aria-label={`Assign task to ${author.name}`}
              className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[var(--ax-text-muted)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] hover:text-[var(--ax-text-primary)] cursor-pointer"
            >
              <GitPullRequestArrow className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          {author && !isOutgoing && (
            <button
              type="button"
              onClick={() => onInspectAgent(author.id)}
              title={`Inspect ${author.name}`}
              aria-label={`Inspect ${author.name}`}
              className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[var(--ax-text-muted)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] hover:text-[var(--ax-text-primary)] cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            title="Copy"
            aria-label="Copy message"
            className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[var(--ax-text-muted)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] hover:text-[var(--ax-text-primary)] cursor-pointer"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Left Avatar Gutter */}
        <div className="w-9 shrink-0 flex items-start justify-center pt-0.5">
          {isFirstInGroup ? (
            isOutgoing ? (
              <AnimatedBotAvatar
                src={author?.avatarUrl}
                name={author?.name ?? 'You'}
                kind="human"
                status={author?.status ?? 'online'}
                size="sm"
              />
            ) : (
              <button
                type="button"
                disabled={!author}
                onClick={() => author && onInspectAgent(author.id)}
                aria-label={`Inspect ${author?.name ?? 'agent'}`}
                className="rounded-xl focus-visible:outline-2 focus-visible:outline-[var(--ax-text-primary)] focus-visible:outline-offset-2 cursor-pointer transition-transform hover:scale-105 active:scale-95"
              >
                <AnimatedBotAvatar
                  src={author?.avatarUrl}
                  name={authorName}
                  kind={author?.kind ?? 'agent'}
                  logoStyle={author?.logoStyle ?? 'grok-core'}
                  status={author?.status ?? 'online'}
                  size="sm"
                  showStatusLight={false}
                />
              </button>
            )
          ) : (
            <ShortTime
              iso={message.createdAt}
              className="pt-1 text-[10px] text-[var(--ax-text-muted)] opacity-0 group-hover:opacity-100 transition-opacity tabular-nums"
            />
          )}
        </div>

        <div className="min-w-0 flex-1">
          {replyQuote && (
            <button
              type="button"
              onClick={() => onJumpToMessage?.(replyQuote.messageId)}
              className="mb-1 inline-flex max-w-full items-center gap-1.5 text-[11.5px] text-[var(--ax-text-muted)] hover:text-[var(--ax-text-primary)] transition-colors cursor-pointer"
            >
              <CornerUpRight className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
              <span className="font-medium shrink-0">{replyQuote.authorName}</span>
              <span className="truncate opacity-80">{replyQuote.excerpt}</span>
            </button>
          )}

          {isFirstInGroup && (
            <div className="mb-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0 font-chat">
              {isOutgoing ? (
                <span className="text-[15.5px] font-semibold leading-[1.375] text-[var(--ax-text-primary)]">
                  {author?.name ?? 'You'}
                </span>
              ) : (
                <button
                  type="button"
                  disabled={!author}
                  onClick={() => author && onInspectAgent(author.id)}
                  className="text-[15.5px] font-semibold leading-[1.375] text-[var(--ax-text-primary)] hover:underline underline-offset-2 cursor-pointer"
                >
                  {authorName}
                </button>
              )}
              {!isOutgoing && author?.authority === 'orchestrator' && (
                <span className="text-[11.5px] font-medium text-[var(--ax-text-muted)]">
                  · Orchestrator
                </span>
              )}
              <ShortTime
                iso={message.createdAt}
                className="text-[11.5px] font-medium text-[var(--ax-text-muted)] tabular-nums"
              />
            </div>
          )}

          <p className="font-chat text-[15.5px] font-normal leading-[1.48] text-[var(--ax-text-primary)]/95 whitespace-pre-wrap break-words">
            {isOutgoing ? (
              renderHighlightedBody(message.body, participants, onInspectAgent)
            ) : (
              <StreamingMessageBody
                text={message.body}
                shouldStream={shouldStream}
                participants={participants}
                onInspectAgent={onInspectAgent}
              />
            )}
          </p>

          {showTrace && task && (
            <LayeredMcpDisclosure
              task={task}
              assignee={assignee}
              onInspectAgent={onInspectAgent}
            />
          )}

          {renderReactionsRow(false)}
        </div>
      </motion.article>
    );
  }

  // Optional Subtle Bubbles Mode (Settings toggle)
  const incomingRadius = cn(
    'rounded-[20px]',
    !isFirstInGroup && 'rounded-tl-[6px]',
    !isLastInGroup && 'rounded-bl-[6px]'
  );

  return (
    <motion.div
      id={`msg-${message.id}`}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
      className={cn(
        'group flex w-full items-end gap-2.5 justify-start',
        isFirstInGroup ? 'mt-5' : 'mt-1'
      )}
    >
      <div className="w-7 shrink-0 flex items-end justify-center">
        {isLastInGroup ? (
          <button
            type="button"
            disabled={!author}
            onClick={() => author && onInspectAgent(author.id)}
            aria-label={`Inspect ${author?.name ?? 'agent'}`}
            className="rounded-full cursor-pointer"
          >
            <AnimatedBotAvatar
              src={author?.avatarUrl}
              name={authorName}
              kind={author?.kind ?? 'agent'}
              logoStyle={author?.logoStyle ?? 'mascot-alive'}
              status={author?.status ?? 'online'}
              size="xs"
              showStatusLight={false}
            />
          </button>
        ) : (
          <span className="w-7" aria-hidden="true" />
        )}
      </div>

      <div className="flex flex-col items-start min-w-0 max-w-[84%] sm:max-w-[74%]">
        {isFirstInGroup && !isDirectMessage && (
          <button
            type="button"
            disabled={!author}
            onClick={() => author && onInspectAgent(author.id)}
            className="mb-1 ml-1 font-display text-[12px] font-medium text-[var(--ax-text-secondary)] hover:text-[var(--ax-text-primary)] cursor-pointer"
          >
            {authorName}
          </button>
        )}

        <div
          className={cn(
            'dm-bubble-in px-4 py-2.5 text-[15px] leading-[1.55] break-words',
            incomingRadius
          )}
        >
          <p className="whitespace-pre-wrap">
            <StreamingMessageBody
              text={message.body}
              shouldStream={shouldStream}
              participants={participants}
              onInspectAgent={onInspectAgent}
            />
          </p>
        </div>

        {showTrace && task && (
          <LayeredMcpDisclosure
            task={task}
            assignee={assignee}
            onInspectAgent={onInspectAgent}
          />
        )}

        {renderReactionsRow(false)}

        {isLastInGroup && (
          <ShortTime
            iso={message.createdAt}
            className="mt-1 px-1 text-[10.5px] text-[var(--ax-text-muted)] opacity-0 group-hover:opacity-100 transition-opacity duration-150 tabular-nums"
          />
        )}
      </div>
    </motion.div>
  );
}
