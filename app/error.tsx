'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RefreshCw, ArrowLeft } from 'lucide-react';

function isChunkLoadError(err: Error | null | undefined): boolean {
  if (!err) return false;
  const msg = `${err.name ?? ''} ${err.message ?? ''}`;
  return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module/i.test(
    msg
  );
}

export default function WorkspaceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    if (isChunkLoadError(error) && typeof window !== 'undefined') {
      const key = 'relay-chunk-reload-ts';
      const lastReload = Number(window.sessionStorage.getItem(key) || '0');
      const now = Date.now();
      if (now - lastReload > 10_000) {
        window.sessionStorage.setItem(key, String(now));
        window.location.reload();
        return;
      }
    }
    console.error('Workspace route error:', error);
  }, [error]);

  const handleRetry = () => {
    if (isChunkLoadError(error) && typeof window !== 'undefined') {
      window.location.reload();
      return;
    }
    reset();
  };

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
          System status
        </Link>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-[460px] rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] p-6 sm:p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-rose-500/25 bg-rose-500/10 text-rose-500 dark:text-rose-400">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>

          <p className="mt-5 font-mono text-[12px] text-[var(--ax-text-muted)]">
            Something interrupted this view
          </p>
          <h1 className="mt-1.5 font-display text-[21px] font-semibold tracking-[-0.02em] text-[var(--ax-text-primary)]">
            We hit an unexpected error
          </h1>
          <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--ax-text-secondary)]">
            Your workspace rooms and agents are safe. Try reloading this view or return to the main channel.
          </p>

          {error.digest && (
            <p className="mt-3 font-mono text-[11px] text-[var(--ax-text-muted)]">
              Reference: {error.digest}
            </p>
          )}

          <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={handleRetry}
              className="btn-base btn-primary btn-sm w-full sm:w-auto cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Try again</span>
            </button>
            <Link href="/" className="btn-base btn-glass btn-sm w-full sm:w-auto">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open #general</span>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
