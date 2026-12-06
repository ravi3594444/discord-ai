'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  LogIn,
  LogOut,
  Loader2,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { AccountAvatar } from '@/components/AccountDock';
import { cn } from '@/lib/utils';

export default function LoginPage() {
  const router = useRouter();
  const {
    user,
    profile,
    authReady,
    authBusy,
    authError,
    signInWithGoogle,
    signOut,
    clearAuthError,
  } = useAuth();
  const [shakeError, setShakeError] = useState(false);

  const handleGoogleLogin = async () => {
    clearAuthError();
    const res = await signInWithGoogle();
    if (res.ok) {
      router.push('/workspace');
    } else if (res.error) {
      setShakeError(true);
      setTimeout(() => setShakeError(false), 450);
    }
  };

  const handleLogout = async () => {
    await signOut();
  };

  const displayName =
    profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Member';
  const handle = profile?.handle || 'member';
  const photoURL = profile?.photoURL || user?.photoURL || '';

  return (
    <div className="min-h-dvh bg-[var(--ax-canvas)] text-[var(--ax-text-primary)] flex flex-col">
      {/* Minimal Header */}
      <header className="h-[52px] border-b border-[var(--ax-hairline)] px-4 sm:px-6 flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-[13.5px] font-medium text-[var(--ax-text-secondary)] hover:text-[var(--ax-text-primary)] transition-colors"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to Relay</span>
        </Link>

        <Link
          href="/"
          className="font-display text-[15px] font-semibold tracking-[-0.02em] text-[var(--ax-text-primary)]"
        >
          Relay
        </Link>
      </header>

      {/* Centered Account Card */}
      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-[400px] rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] p-6 sm:p-7 space-y-6">
          {!authReady ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-[13px] text-[var(--ax-text-muted)]">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              <span>Checking your account…</span>
            </div>
          ) : user ? (
            <>
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 text-[12px] text-emerald-500">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Signed in</span>
                </div>
                <h1 className="font-display text-[22px] font-semibold tracking-[-0.02em] text-[var(--ax-text-primary)]">
                  Your account
                </h1>
              </div>

              <div className="flex items-center gap-3.5 rounded-xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-2)] p-3.5">
                <AccountAvatar
                  photoURL={photoURL}
                  name={displayName}
                  status={profile?.status || 'online'}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[14.5px] font-semibold text-[var(--ax-text-primary)] truncate">
                    {displayName}
                  </p>
                  <p className="text-[12px] text-[var(--ax-text-muted)] truncate">
                    @{handle} · {user.email}
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                <Link
                  href="/workspace"
                  className="btn-base btn-primary btn-lg w-full justify-center"
                >
                  <span>Open workspace</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>

                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleLogout}
                  className="btn-base btn-glass btn-md w-full justify-center text-rose-500 dark:text-rose-400"
                >
                  {authBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{authBusy ? 'Signing out…' : 'Sign out'}</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <h1 className="font-display text-[22px] font-semibold tracking-[-0.02em] text-[var(--ax-text-primary)]">
                  Sign in to Relay
                </h1>
                <p className="text-[13.5px] leading-relaxed text-[var(--ax-text-secondary)]">
                  Use your Google account to save your profile, presence, and workspace preferences.
                </p>
              </div>

              {authError && (
                <div
                  role="alert"
                  className={cn(
                    'flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] text-rose-500 dark:text-rose-300',
                    shakeError && 'animate-shake'
                  )}
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{authError}</span>
                </div>
              )}

              <div className="space-y-3">
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleGoogleLogin}
                  className="btn-base btn-primary btn-lg w-full justify-center"
                >
                  {authBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <LogIn className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{authBusy ? 'Signing in…' : 'Continue with Google'}</span>
                </button>

                <div className="flex items-center justify-between pt-2 border-t border-[var(--ax-hairline)] text-[12px] text-[var(--ax-text-muted)]">
                  <Link
                    href="/workspace"
                    className="hover:text-[var(--ax-text-primary)] transition-colors"
                  >
                    Continue as guest
                  </Link>
                  <Link
                    href="/legal"
                    className="hover:text-[var(--ax-text-primary)] transition-colors"
                  >
                    Privacy & Terms
                  </Link>
                </div>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
