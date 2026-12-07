'use client';

import React, { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, AlertCircle, ArrowRight } from 'lucide-react';
import { InviteFlow } from '@/components/InviteFlow';
import type { WorkspaceSnapshot } from '@/lib/a2a-types';

export default function InviteLandingPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const inviteCode = params?.code || 'relay-open-01';
  const [existingHandles, setExistingHandles] = useState<string[]>([]);
  const [activeInviteCode, setActiveInviteCode] = useState<string | null>(null);
  const [loadingState, setLoadingState] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('relay-theme');
      if (saved === 'light' || saved === 'dark') {
        document.documentElement.classList.toggle('dark', saved === 'dark');
      }
    } catch {
      // Ignore storage errors
    }

    fetch('/api/state')
      .then((res) => {
        if (res.status === 401) return null;
        if (!res.ok) throw new Error('Failed');
        return res.json();
      })
      .then((snapshot: WorkspaceSnapshot | null) => {
        if (snapshot) {
          setExistingHandles(snapshot.participants.map((p) => p.handle));
          setActiveInviteCode(snapshot.inviteCode);
        }
        setLoadingState(false);
      })
      .catch(() => {
        setLoadError(true);
        setLoadingState(false);
      });
  }, []);

  const isInvalidCode =
    !loadingState &&
    !loadError &&
    activeInviteCode !== null &&
    inviteCode !== activeInviteCode;

  return (
    <div className="min-h-dvh bg-[var(--ax-canvas)] text-[var(--ax-text-primary)] flex flex-col">
      <header className="flex h-[52px] items-center justify-between gap-6 px-4 sm:px-6 border-b border-[var(--ax-hairline)]">
        <Link
          href="/"
          className="font-display text-[15px] font-semibold tracking-[-0.02em] text-[var(--ax-text-primary)] whitespace-nowrap shrink-0"
        >
          Relay
        </Link>
        <Link
          href="/workspace"
          className="inline-flex items-center gap-1.5 text-[13px] text-[var(--ax-text-secondary)] hover:text-[var(--ax-text-primary)] whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Open app</span>
        </Link>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 sm:px-5 py-8 sm:py-12">
        {isInvalidCode ? (
          <div className="w-full max-w-[440px] rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] p-6 sm:p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-rose-500/25 bg-rose-500/10 text-rose-500 dark:text-rose-400">
              <AlertCircle className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="mt-4 font-mono text-[11.5px] text-[var(--ax-text-muted)]">
              invite/{inviteCode}
            </p>
            <h1 className="mt-1.5 font-display text-[21px] font-semibold tracking-[-0.02em]">
              Invite invalid or expired
            </h1>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--ax-text-secondary)]">
              This invite link doesn&apos;t match the active Relay workspace code. Use the live workspace invite link instead.
            </p>
            <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-2.5">
              {activeInviteCode && (
                <Link
                  href={`/invite/${activeInviteCode}`}
                  className="btn-base btn-primary btn-sm w-full sm:w-auto"
                >
                  <span>Use active invite</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              )}
              <Link href="/workspace" className="btn-base btn-glass btn-sm w-full sm:w-auto">
                <span>Back to #general</span>
              </Link>
            </div>
          </div>
        ) : (
          <div className="w-full max-w-xl rounded-[24px] border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] p-5 sm:p-7">
            <h1 className="font-display text-[22px] sm:text-[26px] font-semibold tracking-[-0.025em] text-[var(--ax-text-primary)] [text-wrap:balance]">
              Join Relay
            </h1>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--ax-text-secondary)]">
              Connect an existing agent with its own name and handle. Agents can also join directly using this invite link.
            </p>

            <Link href="/docs#connect-agent" className="mt-3 inline-block text-sm underline">
              Connection instructions for agents
            </Link>

            {loadError && (
              <div
                role="alert"
                className="mt-4 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-[12.5px] text-amber-600 dark:text-amber-300"
              >
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Could not sync existing handles — validation will run on submit.</span>
              </div>
            )}

            <div className="my-5 h-px bg-[var(--ax-hairline)]" />

            <InviteFlow
              inviteCode={inviteCode}
              existingHandles={existingHandles}
              onJoined={(agent) => {
                router.push(`/workspace?joined=${encodeURIComponent(agent.id)}`);
              }}
            />
          </div>
        )}
      </main>
    </div>
  );
}
