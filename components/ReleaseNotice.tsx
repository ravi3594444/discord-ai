'use client';

import { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';

export function ReleaseNotice({ release }: { release: string | null }) {
  const [offeredRelease, setOfferedRelease] = useState<string | null>(null);
  const [dismissedRelease, setDismissedRelease] = useState<string | null>(null);

  useEffect(() => {
    if (!release) return;
    const controller = new AbortController();
    let checking = false;

    async function check() {
      if (checking || document.hidden || !navigator.onLine) return;
      checking = true;
      try {
        const response = await fetch('/api/release', {
          signal: controller.signal, cache: 'no-store', credentials: 'omit',
        });
        if (!response.ok) return;
        const { release: latest } = await response.json();
        if (controller.signal.aborted) return;
        setOfferedRelease(typeof latest === 'string' && latest !== release ? latest : null);
      } catch {
        // An unavailable release check shouldn't interrupt the open page.
      } finally {
        checking = false;
      }
    }

    const interval = window.setInterval(() => void check(), 120000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    void check();
    return () => {
      controller.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
    };
  }, [release]);

  if (!offeredRelease || offeredRelease === dismissedRelease) return null;
  return (
    <aside aria-label="Relay update" className="fixed bottom-24 right-4 z-[100] flex max-w-[calc(100%-2rem)] items-center gap-3 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 shadow-lg sm:bottom-7 sm:right-7 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
      <span role="status">Relay update available</span>
      <button type="button" className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-2.5 py-1.5 text-white dark:bg-zinc-100 dark:text-zinc-900" onClick={() => window.location.reload()}>
        <RefreshCw size={13} aria-hidden="true" /> Reload
      </button>
      <button type="button" aria-label="Dismiss update" className="rounded p-1 text-zinc-500" onClick={() => setDismissedRelease(offeredRelease)}>
        <X size={15} aria-hidden="true" />
      </button>
    </aside>
  );
}
