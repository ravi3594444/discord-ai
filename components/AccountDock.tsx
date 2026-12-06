'use client';

import React, { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { motion, AnimatePresence } from 'motion/react';
import {
  LogIn,
  LogOut,
  User,
  Settings,
  Check,
  Pencil,
  Loader2,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';
import { useAuth, type UserPresenceStatus } from './AuthProvider';
import { cn } from '@/lib/utils';

interface AccountDockProps {
  onOpenSettings: () => void;
  onNotify?: (text: string, tone?: 'info' | 'error') => void;
  onAfterAction?: () => void;
}

const STATUS_META: Record<
  UserPresenceStatus,
  { label: string; dotClass: string }
> = {
  online: { label: 'Online', dotClass: 'bg-emerald-500' },
  busy: { label: 'Busy', dotClass: 'bg-rose-500' },
  away: { label: 'Away', dotClass: 'bg-amber-400' },
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function AccountAvatar({
  photoURL,
  name,
  status,
  size = 'sm',
}: {
  photoURL?: string | null;
  name: string;
  status?: UserPresenceStatus;
  size?: 'sm' | 'md';
}) {
  const dim = size === 'md' ? 40 : 30;
  const sizeClass = size === 'md' ? 'h-10 w-10 text-[13px]' : 'h-[30px] w-[30px] text-[11px]';

  return (
    <div className={cn('relative shrink-0 rounded-full', sizeClass)}>
      {photoURL ? (
        <Image
          src={photoURL}
          alt={name}
          width={dim}
          height={dim}
          referrerPolicy="no-referrer"
          className="h-full w-full rounded-full object-cover border border-[var(--ax-hairline)]"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center rounded-full bg-black/[0.08] dark:bg-white/[0.11] font-semibold text-[var(--ax-text-primary)] border border-[var(--ax-hairline)]">
          {getInitials(name)}
        </div>
      )}
      {status && (
        <span
          aria-hidden="true"
          className={cn(
            'absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--ax-rail)]',
            STATUS_META[status].dotClass
          )}
        />
      )}
    </div>
  );
}

export function AccountDock({
  onOpenSettings,
  onNotify,
  onAfterAction,
}: AccountDockProps) {
  const {
    user,
    profile,
    authReady,
    authBusy,
    authError,
    signInWithGoogle,
    signOut,
    updateProfileIdentity,
    updatePresenceStatus,
    clearAuthError,
  } = useAuth();

  const [popoverOpen, setPopoverOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!popoverOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setPopoverOpen(false);
        setEditingName(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPopoverOpen(false);
        setEditingName(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [popoverOpen]);

  const handleSignIn = async () => {
    const res = await signInWithGoogle();
    if (res.ok) {
      setPopoverOpen(false);
      onNotify?.('Signed in to Relay');
      onAfterAction?.();
    } else if (res.error) {
      onNotify?.(res.error, 'error');
    }
  };

  const handleSignOut = async () => {
    const res = await signOut();
    if (res.ok) {
      setPopoverOpen(false);
      setEditingName(false);
      onNotify?.('Signed out');
      onAfterAction?.();
    } else if (res.error) {
      onNotify?.(res.error, 'error');
    }
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftName.trim() || savingName) return;
    setSavingName(true);
    setNameError(null);
    const res = await updateProfileIdentity({ displayName: draftName });
    setSavingName(false);
    if (!res.ok) {
      setNameError(res.error ?? 'Could not save name.');
      return;
    }
    setEditingName(false);
    onNotify?.('Profile updated');
  };

  const displayName =
    profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Member';
  const handle = profile?.handle || 'member';
  const photoURL = profile?.photoURL || user?.photoURL || '';
  const status: UserPresenceStatus = profile?.status || 'online';

  return (
    <div
      ref={containerRef}
      className="relative px-2.5 py-2 border-t border-[var(--ax-hairline)] shrink-0"
    >
      {/* Discord-Style Floating Account Popover */}
      <AnimatePresence>
        {popoverOpen && (
          <motion.div
            role="dialog"
            aria-label="Account menu"
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="layer-surface absolute bottom-[calc(100%+8px)] left-2.5 right-2.5 z-40 rounded-2xl p-3 space-y-3"
          >
            {user ? (
              <>
                <div className="flex items-center gap-2.5 min-w-0">
                  <AccountAvatar
                    photoURL={photoURL}
                    name={displayName}
                    status={status}
                    size="md"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-semibold text-[var(--ax-text-primary)] truncate">
                      {displayName}
                    </p>
                    <p className="text-[11.5px] text-[var(--ax-text-muted)] truncate">
                      {user.email || `@${handle}`}
                    </p>
                  </div>
                </div>

                {/* Presence Status Picker */}
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/[0.04] dark:bg-white/[0.04] p-1">
                  {(['online', 'busy', 'away'] as const).map((nextStatus) => {
                    const active = status === nextStatus;
                    return (
                      <button
                        key={nextStatus}
                        type="button"
                        onClick={async () => {
                          const res = await updatePresenceStatus(nextStatus);
                          if (!res.ok && res.error) onNotify?.(res.error, 'error');
                        }}
                        className={cn(
                          'inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11.5px] font-medium transition-colors cursor-pointer',
                          active
                            ? 'bg-black/[0.08] dark:bg-white/[0.1] text-[var(--ax-text-primary)]'
                            : 'text-[var(--ax-text-muted)] hover:text-[var(--ax-text-primary)]'
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cn('h-2 w-2 rounded-full', STATUS_META[nextStatus].dotClass)}
                        />
                        <span>{STATUS_META[nextStatus].label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Layered Inline Edit Display Name */}
                <div className="border-t border-[var(--ax-hairline)] pt-2 space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setDraftName(displayName);
                      setNameError(null);
                      setEditingName((prev) => !prev);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] text-[var(--ax-text-secondary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.06] hover:text-[var(--ax-text-primary)] transition-colors cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit display name</span>
                  </button>

                  <div className="estrela-panel" data-open={editingName}>
                    <div className="estrela-inner">
                      <form onSubmit={handleSaveName} className="px-1 pt-1.5 pb-1 space-y-1.5">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={draftName}
                            maxLength={60}
                            onChange={(e) => {
                              setDraftName(e.target.value);
                              if (nameError) setNameError(null);
                            }}
                            placeholder="Display name"
                            className="min-w-0 flex-1 rounded-lg bg-black/[0.04] dark:bg-white/[0.06] border border-[var(--ax-border-subtle)] px-2.5 py-1 text-[12.5px] text-[var(--ax-text-primary)] focus:outline-none focus:border-[var(--ax-text-primary)]"
                          />
                          <button
                            type="submit"
                            disabled={savingName || draftName.trim().length < 1}
                            aria-label="Save display name"
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--ax-text-primary)] text-[var(--ax-canvas)] disabled:opacity-40 cursor-pointer"
                          >
                            {savingName ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                        {nameError && (
                          <p role="alert" className="text-[11px] text-rose-500">
                            {nameError}
                          </p>
                        )}
                      </form>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setPopoverOpen(false);
                      onOpenSettings();
                      onAfterAction?.();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] text-[var(--ax-text-secondary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.06] hover:text-[var(--ax-text-primary)] transition-colors cursor-pointer"
                  >
                    <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Account settings</span>
                  </button>

                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={handleSignOut}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] text-rose-500 dark:text-rose-400 hover:bg-rose-500/10 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {authBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Sign out</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="space-y-2.5">
                <div className="space-y-0.5">
                  <p className="text-[13px] font-semibold text-[var(--ax-text-primary)]">
                    Sign in to Relay
                  </p>
                  <p className="text-[11.5px] leading-snug text-[var(--ax-text-muted)]">
                    Sync your profile, presence, and preferences across sessions.
                  </p>
                </div>

                {authError && (
                  <div
                    role="alert"
                    className="flex items-start gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-[11.5px] text-rose-500 dark:text-rose-300"
                  >
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{authError}</span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleSignIn}
                  className="btn-base btn-primary btn-sm w-full justify-center"
                >
                  {authBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{authBusy ? 'Signing in…' : 'Continue with Google'}</span>
                </button>

                <Link
                  href="/login"
                  onClick={() => {
                    clearAuthError();
                    setPopoverOpen(false);
                    onAfterAction?.();
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11.5px] text-[var(--ax-text-muted)] hover:text-[var(--ax-text-primary)] transition-colors"
                >
                  <span>Open sign-in page</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </Link>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom User Row (Discord-Style Dock) */}
      {!authReady ? (
        <div className="flex items-center gap-2.5 px-1.5 py-1.5">
          <div className="h-[30px] w-[30px] rounded-full bg-black/[0.06] dark:bg-white/[0.06] animate-pulse" />
          <div className="flex-1 space-y-1.5">
            <div className="h-2.5 w-20 rounded bg-black/[0.06] dark:bg-white/[0.06] animate-pulse" />
            <div className="h-2 w-12 rounded bg-black/[0.04] dark:bg-white/[0.04] animate-pulse" />
          </div>
        </div>
      ) : user ? (
        <div className="flex items-center justify-between gap-1 rounded-xl p-1 hover:bg-black/[0.04] dark:hover:bg-white/[0.05] transition-colors">
          <button
            type="button"
            onClick={() => setPopoverOpen((prev) => !prev)}
            aria-expanded={popoverOpen}
            aria-label="Open account menu"
            className="flex flex-1 items-center gap-2.5 min-w-0 px-1 py-0.5 text-left cursor-pointer"
          >
            <AccountAvatar
              photoURL={photoURL}
              name={displayName}
              status={status}
              size="sm"
            />
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] font-medium leading-tight text-[var(--ax-text-primary)] truncate">
                {displayName}
              </p>
              <p className="text-[11px] leading-tight text-[var(--ax-text-muted)] truncate">
                @{handle}
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={authBusy}
            onClick={handleSignOut}
            aria-label="Sign out"
            title="Sign out"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--ax-text-muted)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:text-rose-500 dark:hover:text-rose-400 active:scale-[0.95] transition-colors cursor-pointer"
          >
            {authBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-1.5 rounded-xl p-1 hover:bg-black/[0.04] dark:hover:bg-white/[0.05] transition-colors">
          <button
            type="button"
            onClick={() => setPopoverOpen((prev) => !prev)}
            aria-expanded={popoverOpen}
            className="flex flex-1 items-center gap-2.5 min-w-0 px-1 py-0.5 text-left cursor-pointer"
          >
            <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.08] text-[var(--ax-text-muted)]">
              <User className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] font-medium leading-tight text-[var(--ax-text-primary)] truncate">
                Guest
              </p>
              <p className="text-[11px] leading-tight text-[var(--ax-text-muted)] truncate">
                Not signed in
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={authBusy}
            onClick={handleSignIn}
            aria-label="Sign in with Google"
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--ax-text-primary)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--ax-canvas)] hover:opacity-90 active:scale-[0.97] transition-all disabled:opacity-50 cursor-pointer"
          >
            {authBusy ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <LogIn className="h-3 w-3" aria-hidden="true" />
            )}
            <span>Sign in</span>
          </button>
        </div>
      )}
    </div>
  );
}
