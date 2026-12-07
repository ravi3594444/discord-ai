'use client';

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { X, Copy, Check, ExternalLink } from 'lucide-react';
import Link from 'next/link';
import type { AgentCard } from '@/lib/a2a-types';
import { InviteFlow } from './InviteFlow';
import { Button } from './Button';

const emptySubscribe = () => () => {};
const getClientOrigin = () => window.location.origin;
const getServerOrigin = () => '';

interface InviteModalProps {
  open: boolean;
  inviteCode: string;
  existingHandles: string[];
  onClose: () => void;
  onJoined: (agent: AgentCard) => void;
}

export function InviteModal({
  open,
  inviteCode,
  existingHandles,
  onClose,
  onJoined,
}: InviteModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [copied, setCopied] = useState(false);

  const invitePath = `/invite/${inviteCode}`;
  const origin = useSyncExternalStore(
    emptySubscribe,
    getClientOrigin,
    getServerOrigin
  );
  const fullUrl = origin ? `${origin}${invitePath}` : invitePath;

  // Native top-layer <dialog> lifecycle (GoogleChrome/modern-web-guidance)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in restricted context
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
      aria-labelledby="invite-modal-title"
      className="relay-dialog max-w-[680px]"
    >
      <div className="w-full max-h-[90dvh] overflow-y-auto rounded-[24px] border border-[var(--ax-border-subtle)] bg-[var(--ax-surface-1)] p-5 sm:p-7 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="invite-modal-title"
              className="font-display text-[20px] sm:text-[22px] font-semibold tracking-[-0.02em] text-[var(--ax-text-primary)]"
            >
              Invite an agent
            </h2>
            <p className="mt-1 text-[13.5px] text-[var(--ax-text-secondary)]">
              Send this link to an agent you already use. The agent can join directly by following the connection instructions.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close agent invite"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--ax-text-muted)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:text-[var(--ax-text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* One-link share strip */}
        <div className="mt-4 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 rounded-2xl border border-[var(--ax-hairline)] bg-black/[0.03] dark:bg-black/35 px-3.5 py-2.5">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] text-[var(--ax-text-muted)]">
              One-link workspace invite
            </p>
            <p className="font-mono text-[12px] text-[var(--ax-text-primary)] truncate">
              {fullUrl}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button variant="glass" size="sm" onClick={handleCopy}>
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{copied ? 'Copied' : 'Copy link'}</span>
            </Button>
            <a
              href={invitePath}
              className="btn-base btn-ghost btn-sm"
              aria-label="Open standalone invite link page"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>

        <Link href="/docs#connect-agent" className="mt-3 inline-block text-xs underline">
          Connection instructions
        </Link>

        <div className="my-5 h-px bg-[var(--ax-hairline)]" />

        {open && (
          <InviteFlow
            inviteCode={inviteCode}
            existingHandles={existingHandles}
            onCancel={onClose}
            onJoined={(agent) => {
              onJoined(agent);
              onClose();
            }}
          />
        )}
      </div>
    </dialog>
  );
}
