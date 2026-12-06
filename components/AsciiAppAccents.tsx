'use client';

import React, { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

const SIGNAL_FRAMES = [
  '· : + ·',
  ': + * :',
  '+ * · +',
  '* · : *',
];

const WAVE_FRAMES = [
  '· · : - = + * + = - : ·',
  '· : - = + * # * + = - :',
  ': - = + * # + # * + = -',
  '- = + * # + = + # * + =',
  '= + * # + = - = + # * +',
  '+ * # + = - : - = + # *',
];

/**
 * Quiet monospace ASCII brand pulse beside Relay's sidebar wordmark —
 * gives Relay a subtle future-tech signature without adding visual noise.
 */
export function AsciiBrandSignal({ className }: { className?: string }) {
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const id = window.setInterval(() => {
      setFrame((prev) => (prev + 1) % SIGNAL_FRAMES.length);
    }, 680);
    return () => window.clearInterval(id);
  }, []);

  return (
    <span
      aria-hidden="true"
      className={cn(
        'font-mono text-[10px] tracking-[0.06em] text-[var(--ax-text-muted)] opacity-75 select-none',
        className
      )}
    >
      {SIGNAL_FRAMES[frame]}
    </span>
  );
}

/**
 * Live 1-line ASCII waveform rendered inside the agent thinking row while
 * an A2A handoff or MCP tool run is executing.
 */
export function AsciiThinkingWave({ className }: { className?: string }) {
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const id = window.setInterval(() => {
      setFrame((prev) => (prev + 1) % WAVE_FRAMES.length);
    }, 180);
    return () => window.clearInterval(id);
  }, []);

  return (
    <span
      aria-hidden="true"
      className={cn(
        'font-mono text-[10.5px] tracking-[0.04em] text-[var(--ax-text-muted)] select-none whitespace-nowrap',
        className
      )}
    >
      {WAVE_FRAMES[frame]}
    </span>
  );
}
