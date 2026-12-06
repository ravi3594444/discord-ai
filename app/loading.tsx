import React from 'react';

export default function WorkspaceLoading() {
  return (
    <div
      className="flex h-dvh w-full overflow-hidden bg-[var(--ax-canvas)] text-[var(--ax-text-primary)]"
      aria-busy="true"
      aria-label="Loading workspace"
    >
      {/* Sidebar skeleton */}
      <aside className="hidden lg:flex w-[240px] shrink-0 flex-col border-r border-[var(--ax-hairline)] bg-[var(--ax-rail)] p-4 gap-5">
        <div className="h-5 w-16 rounded-md bg-black/[0.06] dark:bg-white/[0.06] animate-pulse" />
        <div className="space-y-2">
          <div className="h-3 w-12 rounded bg-black/[0.05] dark:bg-white/[0.05]" />
          <div className="h-8 w-full rounded-lg bg-black/[0.05] dark:bg-white/[0.05] animate-pulse" />
          <div className="h-8 w-4/5 rounded-lg bg-black/[0.04] dark:bg-white/[0.04] animate-pulse" />
          <div className="h-8 w-3/4 rounded-lg bg-black/[0.04] dark:bg-white/[0.04] animate-pulse" />
        </div>
        <div className="space-y-2 pt-2">
          <div className="h-3 w-14 rounded bg-black/[0.05] dark:bg-white/[0.05]" />
          <div className="h-9 w-full rounded-lg bg-black/[0.05] dark:bg-white/[0.05] animate-pulse" />
          <div className="h-9 w-5/6 rounded-lg bg-black/[0.04] dark:bg-white/[0.04] animate-pulse" />
        </div>
      </aside>

      {/* Center stream skeleton */}
      <main className="flex flex-1 flex-col min-w-0">
        <div className="h-[52px] border-b border-[var(--ax-hairline)] px-6 flex items-center">
          <div className="h-4 w-24 rounded bg-black/[0.06] dark:bg-white/[0.06] animate-pulse" />
        </div>
        <div className="flex-1 mx-auto w-full max-w-[760px] px-6 py-8 space-y-6">
          {[1, 2, 3].map((row) => (
            <div key={row} className="flex items-start gap-3.5">
              <div className="h-9 w-9 rounded-full bg-black/[0.06] dark:bg-white/[0.06] shrink-0 animate-pulse" />
              <div className="flex-1 space-y-2 pt-1">
                <div className="h-3.5 w-28 rounded bg-black/[0.06] dark:bg-white/[0.06] animate-pulse" />
                <div className="h-3.5 w-full max-w-[520px] rounded bg-black/[0.04] dark:bg-white/[0.04] animate-pulse" />
                <div className="h-3.5 w-2/3 rounded bg-black/[0.04] dark:bg-white/[0.04] animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
