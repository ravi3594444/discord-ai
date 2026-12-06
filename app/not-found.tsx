import React from 'react';
import Link from 'next/link';
import { ArrowLeft, BookOpen, Compass } from 'lucide-react';

export default function NotFoundPage() {
  return (
    <div className="min-h-dvh bg-[var(--ax-canvas)] text-[var(--ax-text-primary)] flex flex-col">
      <header className="flex h-[52px] items-center justify-between px-4 sm:px-6 border-b border-[var(--ax-hairline)]">
        <Link
          href="/"
          className="font-display text-[15px] font-semibold tracking-[-0.02em] text-[var(--ax-text-primary)]"
        >
          Relay
        </Link>
        <Link
          href="/status"
          className="text-[12.5px] text-[var(--ax-text-muted)] hover:text-[var(--ax-text-primary)] transition-colors"
        >
          Status
        </Link>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-[440px] rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] p-6 sm:p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-2)] text-[var(--ax-text-secondary)]">
            <Compass className="h-5 w-5" aria-hidden="true" />
          </div>

          <p className="mt-5 font-mono text-[12px] text-[var(--ax-text-muted)]">
            404 · Page not found
          </p>
          <h1 className="mt-1.5 font-display text-[22px] font-semibold tracking-[-0.02em] text-[var(--ax-text-primary)]">
            This room doesn&apos;t exist
          </h1>
          <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--ax-text-secondary)]">
            The link may have expired, moved, or been mistyped. Jump back into your active workspace or check the trigger guide.
          </p>

          <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-2.5">
            <Link href="/workspace" className="btn-base btn-primary btn-sm w-full sm:w-auto">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open workspace</span>
            </Link>
            <Link href="/docs" className="btn-base btn-glass btn-sm w-full sm:w-auto">
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Trigger guide</span>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
