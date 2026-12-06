'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share, PlusSquare, X, Smartphone } from 'lucide-react';
import { cn } from '@/lib/utils';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface InstallAppButtonProps {
  variant?: 'hero' | 'hero-sheet' | 'workspace';
  className?: string;
  onAction?: () => void;
}

export function InstallAppButton({
  variant = 'workspace',
  className,
  onAction,
}: InstallAppButtonProps) {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showIOSModal, setShowIOSModal] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // 1. Register minimal pass-through Service Worker for installability
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .catch(() => {
          // Ignore registration errors in restricted preview frames
        });
    }

    // 2. Detect standalone mode & iOS Safari asynchronously to avoid cascading effect renders
    const standaloneMedia = window.matchMedia('(display-mode: standalone)');
    const computeStandalone = () =>
      standaloneMedia.matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone ===
        true;

    const ua = window.navigator.userAgent;
    const detectedIOS =
      /iphone|ipad|ipod/i.test(ua) ||
      (window.navigator.platform === 'MacIntel' &&
        window.navigator.maxTouchPoints > 1);

    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setIsStandalone(computeStandalone());
      setIsIOS(detectedIOS);
    });

    const handleStandaloneChange = () => {
      setIsStandalone(computeStandalone());
    };
    standaloneMedia.addEventListener('change', handleStandaloneChange);

    // 3. Listen for Chromium / Android install prompt
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsStandalone(true);
      setDeferredPrompt(null);
      setShowIOSModal(false);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      cancelled = true;
      standaloneMedia.removeEventListener('change', handleStandaloneChange);
      window.removeEventListener(
        'beforeinstallprompt',
        handleBeforeInstallPrompt
      );
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  // Escape key closes the iOS install guide modal
  useEffect(() => {
    if (!showIOSModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowIOSModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showIOSModal]);

  const handleClick = async () => {
    onAction?.();

    if (deferredPrompt) {
      setInstalling(true);
      try {
        await deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'accepted') {
          setIsStandalone(true);
          setDeferredPrompt(null);
        }
      } catch {
        // Ignore cancelled prompt errors
      } finally {
        setInstalling(false);
      }
      return;
    }

    if (isIOS) {
      setShowIOSModal(true);
    }
  };

  // Hide automatically if already installed OR on unsupported desktop browsers
  if (isStandalone || (!deferredPrompt && !isIOS)) {
    return null;
  }

  const buttonNode =
    variant === 'hero' ? (
      <button
        type="button"
        onClick={handleClick}
        disabled={installing}
        aria-label="Install Relay app"
        className={cn(
          'orbit-btn orbit-ghost !w-auto gap-1.5 px-3 disabled:opacity-60',
          className
        )}
      >
        <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{installing ? 'Installing…' : 'Install'}</span>
      </button>
    ) : variant === 'hero-sheet' ? (
      <button
        type="button"
        onClick={handleClick}
        disabled={installing}
        className={cn(
          'mt-1.5 flex w-full items-center justify-center gap-2 rounded-[9px] border border-white/20 bg-white/[0.06] py-2 text-[13px] font-medium text-white hover:bg-white/[0.12] active:scale-[0.97] transition cursor-pointer disabled:opacity-60',
          className
        )}
      >
        <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{installing ? 'Installing…' : 'Install App'}</span>
      </button>
    ) : (
      <button
        type="button"
        onClick={handleClick}
        disabled={installing}
        aria-label="Install Relay app"
        title="Install Relay App"
        className={cn(
          'inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--ax-hairline)] bg-black/[0.04] dark:bg-white/[0.07] px-2.5 text-[12px] font-medium text-[var(--ax-text-primary)] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] active:scale-[0.97] transition cursor-pointer disabled:opacity-60',
          className
        )}
      >
        <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">
          {installing ? 'Installing…' : 'Install App'}
        </span>
      </button>
    );

  const iosModal =
    showIOSModal && typeof document !== 'undefined'
      ? createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="relay-ios-install-title"
            className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-md p-4"
            onClick={() => setShowIOSModal(false)}
          >
            <div
              className="w-full max-w-sm rounded-3xl border border-white/15 bg-[#111217] p-6 text-left text-white shadow-[0_32px_90px_-16px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.12)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-[#09090b] shadow-inner">
                    <Smartphone
                      className="h-5 w-5 text-white"
                      aria-hidden="true"
                    />
                  </div>
                  <div>
                    <h3
                      id="relay-ios-install-title"
                      className="font-display text-[17px] font-semibold tracking-[-0.02em] text-white"
                    >
                      Install Relay on iPhone
                    </h3>
                    <p className="mt-0.5 text-[12.5px] text-[#9e9ea9]">
                      Run full-screen from your Home Screen
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSModal(false)}
                  aria-label="Close install instructions"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-white/60 hover:bg-white/10 hover:text-white transition cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <ol className="mt-5 space-y-3 text-[13.5px] text-[#e2e2ea]">
                <li className="flex items-start gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300 border border-sky-400/25">
                    <Share className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="leading-snug">
                    <p className="font-medium text-white">1. Tap Share in Safari</p>
                    <p className="mt-0.5 text-[12px] text-[#9e9ea9]">
                      Look for the Share icon in Safari&apos;s bottom toolbar.
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">
                    <PlusSquare className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="leading-snug">
                    <p className="font-medium text-white">
                      2. Tap Add to Home Screen
                    </p>
                    <p className="mt-0.5 text-[12px] text-[#9e9ea9]">
                      Scroll the Share sheet and tap{' '}
                      <strong className="text-white">Add to Home Screen</strong>,
                      then tap <strong className="text-white">Add</strong>.
                    </p>
                  </div>
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSModal(false)}
                className="mt-5 w-full rounded-full bg-white py-2.5 text-[14px] font-semibold text-black hover:bg-[#e9e9ea] active:scale-[0.97] transition cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      {buttonNode}
      {iosModal}
    </>
  );
}
