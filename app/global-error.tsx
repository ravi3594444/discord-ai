'use client';

import React, { useEffect } from 'react';

function isChunkLoadError(err: Error | null | undefined): boolean {
  if (!err) return false;
  const msg = `${err.name ?? ''} ${err.message ?? ''}`;
  return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module/i.test(
    msg
  );
}

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    if (isChunkLoadError(error) && typeof window !== 'undefined') {
      const key = 'relay-global-chunk-reload-ts';
      const lastReload = Number(window.sessionStorage.getItem(key) || '0');
      const now = Date.now();
      if (now - lastReload > 10_000) {
        window.sessionStorage.setItem(key, String(now));
        window.location.reload();
      }
    }
  }, [error]);

  const handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
      return;
    }
    reset();
  };

  return (
    <html lang="en" className="dark">
      <body className="min-h-dvh bg-[#0a0a0c] text-[#ededef] font-sans antialiased flex items-center justify-center p-4">
        <div className="w-full max-w-[420px] rounded-2xl border border-white/10 bg-[#141418] p-7 text-center">
          <p className="font-mono text-[12px] text-[#7a7a82]">Relay · Recovery</p>
          <h1 className="mt-2 text-[20px] font-semibold tracking-[-0.02em]">
            Workspace reload required
          </h1>
          <p className="mt-2 text-[13.5px] leading-relaxed text-[#a1a1a8]">
            A fresh build is ready. Reloading restores your live rooms and connected agents.
          </p>
          <button
            type="button"
            onClick={handleReload}
            className="mt-6 inline-flex h-[38px] items-center justify-center gap-2 rounded-full bg-[#f0f0f0] px-5 text-[13.5px] font-medium text-[#141414] hover:bg-white active:scale-[0.97] transition cursor-pointer"
          >
            <span>Reload Relay</span>
          </button>
        </div>
      </body>
    </html>
  );
}
