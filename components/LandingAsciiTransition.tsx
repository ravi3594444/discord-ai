'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, LogIn, Sun, Moon } from 'lucide-react';
import { AsciiPondCanvas, type AsciiFieldMode } from './AsciiPondCanvas';
import { useAuth } from './AuthProvider';
import { cn } from '@/lib/utils';

export function LandingAsciiTransition() {
  const { user } = useAuth();
  const [mode, setMode] = useState<AsciiFieldMode>('koi');
  const [surface, setSurface] = useState<'dark' | 'paper'>('paper');
  const [stats, setStats] = useState({ count: 7, food: 0 });

  const isPaper = surface === 'paper';

  return (
    <section
      id="ascii-field"
      className={cn(
        'relative border-t transition-colors duration-300',
        isPaper
          ? 'bg-[#f4f0e8] text-[#1a2238] border-[#1a2238]/[0.08]'
          : 'bg-[#050507] text-[#ededef] border-white/[0.06]'
      )}
    >
      {/* Full-Width High-Detail Interactive ASCII Stage */}
      <div className="relative h-[640px] sm:h-[740px] w-full overflow-hidden">
        <AsciiPondCanvas
          mode={mode}
          variant="full"
          surface={surface}
          onInteract={setStats}
          className="absolute inset-0"
        />

        {/* Gentle edge feather */}
        <div
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b to-transparent',
            isPaper ? 'from-[#f4f0e8]/90' : 'from-[#050507]/90'
          )}
        />
        <div
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t to-transparent',
            isPaper
              ? 'from-[#f4f0e8]/95 via-[#f4f0e8]/60'
              : 'from-[#050507]/95 via-[#050507]/60'
          )}
        />

        {/* Sparse Gallery Overlay — pointer-events-none so cursor steers creatures everywhere */}
        <div className="pointer-events-none relative z-10 mx-auto flex h-full max-w-[1220px] flex-col justify-between px-5 sm:px-8 py-10 sm:py-14">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5">
            <div className="space-y-1.5 max-w-[270px]">
              <p
                className={cn(
                  'font-mono text-[12.5px] leading-relaxed',
                  isPaper ? 'text-[#28314c]/85' : 'text-[#a5a5b0]'
                )}
              >
                {mode === 'koi' ? (
                  <>
                    in a sea of noise,
                    <br />
                    swim against the current
                  </>
                ) : (
                  <>
                    in a sea of prompts,
                    <br />
                    agents move in concert
                  </>
                )}
              </p>
              <p
                className={cn(
                  'font-mono text-[11px]',
                  isPaper ? 'text-[#5b6582]' : 'text-[#6c6c78]'
                )}
              >
                <span className="sm:hidden">
                  Drag to steer · swipe to scatter · tap to drop{' '}
                  {mode === 'koi' ? 'food' : 'signals'}
                </span>
                <span className="hidden sm:inline">
                  Move cursor to steer · swipe fast to scatter · click to drop{' '}
                  {mode === 'koi' ? 'food' : 'signals'}
                </span>
              </p>
            </div>

            {/* Minimalist Mode + Surface Controls */}
            <div className="pointer-events-auto flex flex-wrap items-center gap-2 self-start">
              <div
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border p-1 backdrop-blur-md',
                  isPaper
                    ? 'border-[#1a2238]/12 bg-[#f4f0e8]/85'
                    : 'border-white/[0.1] bg-[#0e0e12]/85'
                )}
              >
                {(
                  [
                    { id: 'koi', label: 'Koi pond' },
                    { id: 'agents', label: 'Agent currents' },
                  ] as const
                ).map((item) => {
                  const active = mode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setMode(item.id)}
                      aria-pressed={active}
                      className={cn(
                        'rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                        active
                          ? isPaper
                            ? 'bg-[#253c7c] text-white'
                            : 'bg-white text-black'
                          : isPaper
                            ? 'text-[#3d4764] hover:text-[#1a2238]'
                            : 'text-[#9b9ba6] hover:text-white'
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setSurface((s) => (s === 'dark' ? 'paper' : 'dark'))}
                aria-label={isPaper ? 'Switch to dark obsidian surface' : 'Switch to warm paper surface'}
                className={cn(
                  'inline-flex h-[34px] items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium backdrop-blur-md transition-colors cursor-pointer whitespace-nowrap',
                  isPaper
                    ? 'border-[#1a2238]/15 bg-[#f4f0e8]/90 text-[#1a2238] hover:bg-white'
                    : 'border-white/[0.1] bg-[#0e0e12]/85 text-[#c8c8d2] hover:text-white hover:bg-white/[0.1]'
                )}
              >
                {isPaper ? (
                  <>
                    <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Obsidian</span>
                  </>
                ) : (
                  <>
                    <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Paper</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div
              className={cn(
                'flex items-center gap-3 font-mono text-[11.5px] tabular-nums self-start md:self-end',
                isPaper ? 'text-[#485270]' : 'text-[#8b8b96]'
              )}
            >
              <span>
                {mode === 'koi' ? 'koi' : 'agents'} {String(stats.count).padStart(2, '0')}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {mode === 'koi' ? 'food' : 'signals'} {String(stats.food).padStart(2, '0')}
              </span>
            </div>

            <div className="pointer-events-auto flex flex-col items-start md:items-end gap-4 md:text-right max-w-xl">
              <h2
                className={cn(
                  'font-display text-[32px] sm:text-[48px] font-semibold tracking-[-0.036em] leading-[1.03] [text-wrap:balance]',
                  isPaper
                    ? 'text-[#253c7c] drop-shadow-[0_2px_18px_rgba(244,240,232,0.95)]'
                    : 'text-white drop-shadow-[0_2px_18px_rgba(5,5,7,0.9)]'
                )}
              >
                Connect all your agents. Work from here only.
              </h2>

              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href="/workspace"
                  className={cn(
                    'btn-base btn-lg',
                    isPaper
                      ? 'bg-[#253c7c] text-white hover:bg-[#1c2f64] shadow-[0_12px_28px_-10px_rgba(37,60,124,0.45)]'
                      : 'btn-primary'
                  )}
                >
                  <span>Open Relay</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                {!user && (
                  <Link
                    href="/login"
                    className={cn(
                      'btn-base btn-lg',
                      isPaper
                        ? 'border border-[#1a2238]/20 bg-[#f4f0e8]/85 text-[#1a2238] hover:bg-white'
                        : 'btn-glass'
                    )}
                  >
                    <LogIn className="h-4 w-4" aria-hidden="true" />
                    <span>Sign in</span>
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Quiet Footer */}
      <footer
        className={cn(
          'border-t px-5 sm:px-8 py-8',
          isPaper
            ? 'border-[#1a2238]/[0.08] bg-[#f4f0e8]'
            : 'border-white/[0.06] bg-[#050507]'
        )}
      >
        <div
          className={cn(
            'mx-auto max-w-[1220px] flex flex-col sm:flex-row items-center justify-between gap-4 text-[13px]',
            isPaper ? 'text-[#485270]' : 'text-[#7c7c88]'
          )}
        >
          <div className="flex items-center gap-3">
            <span
              className={cn(
                'font-display font-semibold',
                isPaper ? 'text-[#1a2238]' : 'text-white'
              )}
            >
              Relay
            </span>
            <span aria-hidden="true">·</span>
            <span>Live A2A &amp; MCP agent rooms</span>
          </div>

          <nav aria-label="Footer" className="flex flex-wrap items-center gap-5">
            {[
              { href: '/workspace', label: 'Workspace' },
              { href: '/login', label: user ? 'Account' : 'Sign in' },
              { href: '/docs', label: 'Guide' },
              { href: '/status', label: 'Status' },
              { href: '/privacy', label: 'Privacy Policy' },
              { href: '/terms', label: 'Terms of Service' },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'transition-colors',
                  isPaper ? 'hover:text-[#1a2238]' : 'hover:text-white'
                )}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </footer>
    </section>
  );
}
