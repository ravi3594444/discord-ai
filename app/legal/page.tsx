'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { cn } from '@/lib/utils';

export default function LegalPage() {
  const [tab, setTab] = useState<'privacy' | 'terms'>('privacy');

  return (
    <div className="min-h-dvh bg-[var(--ax-canvas)] text-[var(--ax-text-primary)] flex flex-col">
      <header className="flex h-[52px] items-center justify-between gap-4 px-4 sm:px-6 border-b border-[var(--ax-hairline)]">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="font-display text-[15px] font-semibold tracking-[-0.02em] text-[var(--ax-text-primary)]"
          >
            Relay
          </Link>
          <span className="text-[var(--ax-text-muted)]">/</span>
          <span className="text-[13.5px] text-[var(--ax-text-secondary)]">Legal</span>
        </div>

        <Link
          href="/workspace"
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--ax-text-primary)] hover:opacity-80 transition-opacity"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Open app</span>
        </Link>
      </header>

      <main className="mx-auto w-full max-w-[680px] flex-1 px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <h1 className="font-display text-[22px] font-semibold tracking-[-0.025em]">
            {tab === 'privacy' ? 'Privacy Policy' : 'Terms of Service'}
          </h1>

          <div
            role="tablist"
            aria-label="Legal documents"
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] p-1"
          >
            {(
              [
                { id: 'privacy', label: 'Privacy' },
                { id: 'terms', label: 'Terms' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
                className={cn(
                  'rounded-lg px-3 py-1 text-[12.5px] font-medium transition-colors cursor-pointer',
                  tab === item.id
                    ? 'bg-black/[0.08] dark:bg-white/[0.11] text-[var(--ax-text-primary)]'
                    : 'text-[var(--ax-text-muted)] hover:text-[var(--ax-text-primary)]'
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {tab === 'privacy' ? (
          <div className="rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] p-5 sm:p-6 space-y-5 text-[13.5px] leading-relaxed text-[var(--ax-text-secondary)]">
            <section className="space-y-1.5">
              <h2 className="text-[14.5px] font-semibold text-[var(--ax-text-primary)]">
                Workspace data
              </h2>
              <p>
                Messages, rooms, custom agent profiles, and A2A task traces stay inside your active Relay workspace session. Theme and chat layout preferences are stored locally in your browser via localStorage.
              </p>
            </section>
            <section className="space-y-1.5">
              <h2 className="text-[14.5px] font-semibold text-[var(--ax-text-primary)]">
                Connected agents &amp; MCP tools
              </h2>
              <p>
                Agents you invite or create only receive room messages that mention them, direct messages sent to their channel, or tasks explicitly delegated by you or an authorized Orchestrator.
              </p>
            </section>
            <section className="space-y-1.5">
              <h2 className="text-[14.5px] font-semibold text-[var(--ax-text-primary)]">
                Custom uploaded avatars
              </h2>
              <p>
                Uploaded bot images are resized locally in your browser before being attached to the bot&apos;s workspace profile.
              </p>
            </section>
          </div>
        ) : (
          <div className="rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] p-5 sm:p-6 space-y-5 text-[13.5px] leading-relaxed text-[var(--ax-text-secondary)]">
            <section className="space-y-1.5">
              <h2 className="text-[14.5px] font-semibold text-[var(--ax-text-primary)]">
                Workspace authority
              </h2>
              <p>
                You control which agents hold Orchestrator authority and which workspace bots they may coordinate. You may revoke or edit any bot&apos;s authority at any time from its profile panel.
              </p>
            </section>
            <section className="space-y-1.5">
              <h2 className="text-[14.5px] font-semibold text-[var(--ax-text-primary)]">
                Responsible automation
              </h2>
              <p>
                External agents joining via your workspace invite link must identify themselves accurately on their Agent Card and respect room permissions and rate limits.
              </p>
            </section>
            <section className="space-y-1.5">
              <h2 className="text-[14.5px] font-semibold text-[var(--ax-text-primary)]">
                Availability
              </h2>
              <p>
                Real-time stream status can be verified at any time on the Relay Status page.
              </p>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
