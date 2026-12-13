'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useRef,
} from 'react';
import {
  onAuthStateChanged,
  onIdTokenChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore/lite';
import { forgetWorkspace, markWorkspaceUser } from '@/lib/workspace-cache';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  sanitizeDisplayName,
  sanitizeHandle,
  sanitizePhotoURL,
  USER_PROFILE_LIMITS,
} from '@/lib/firebase';

export type UserPresenceStatus = 'online' | 'busy' | 'away';

export interface RelayUserProfile {
  uid: string;
  displayName: string;
  handle: string;
  photoURL: string;
  status: UserPresenceStatus;
  theme: 'dark' | 'light';
  threadStyle: 'clean' | 'bubbles';
}

interface AuthContextValue {
  user: User | null;
  profile: RelayUserProfile | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<{ ok: boolean; error?: string }>;
  signOut: () => Promise<{ ok: boolean; error?: string }>;
  updateProfileIdentity: (input: {
    displayName: string;
    handle?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  updatePresenceStatus: (
    status: UserPresenceStatus
  ) => Promise<{ ok: boolean; error?: string }>;
  updatePreferences: (input: {
    theme?: 'dark' | 'light';
    threadStyle?: 'clean' | 'bubbles';
  }) => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function formatAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';

  if (code === 'auth/popup-blocked') {
    return 'Popup was blocked by your browser. Please allow popups and try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This preview domain is not authorized in Firebase Authentication yet.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while contacting Google sign-in. Check your connection.';
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'An account already exists with this email under another sign-in method.';
  }
  return 'Could not complete sign-in. Please try again.';
}

function readLocalTheme(): 'dark' | 'light' {
  try {
    const saved = window.localStorage.getItem('relay-theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage read error
  }
  return 'dark';
}

function readLocalThreadStyle(): 'clean' | 'bubbles' {
  try {
    const saved = window.localStorage.getItem('relay-thread-style');
    if (saved === 'clean' || saved === 'bubbles') return saved;
  } catch {
    // Ignore storage read error
  }
  return 'clean';
}

function saveProfile(user: User, profile: RelayUserProfile) {
  try {
    localStorage.setItem('relay-profile:' + user.uid, JSON.stringify({ login: user.metadata.lastSignInTime, profile }));
  } catch { /* Storage may be disabled. */ }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<RelayUserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const signingIn = useRef(false);
  const syncUserDocuments = useCallback(async (firebaseUser: User, interactive: boolean) => {
    const uid = firebaseUser.uid;
    const profilePath = `users/${uid}`;
    const privatePath = `users/${uid}/private/account`;
    const profileRef = doc(db, 'users', uid);
    const privateRef = doc(db, 'users', uid, 'private', 'account');

    const fallbackName = sanitizeDisplayName(
      firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Member',
      'Member'
    );
    const fallbackHandle = sanitizeHandle(
      firebaseUser.email?.split('@')[0] || fallbackName,
      `member-${uid.slice(0, 6).toLowerCase()}`
    );
    const safePhoto = sanitizePhotoURL(firebaseUser.photoURL);
    const safeEmail = (firebaseUser.email || '').trim().slice(0, USER_PROFILE_LIMITS.emailMax);

    let profileSnap;
    try {
      profileSnap = await getDoc(profileRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, profilePath);
    }

    if (!profileSnap.exists()) {
      // Create profile documents only for an interactive sign-in.
      if (!interactive) return;
      if (auth.currentUser?.uid !== uid) return;
      const batch = writeBatch(db);
      const initialProfile = {
        uid,
        displayName: fallbackName,
        handle: fallbackHandle,
        photoURL: safePhoto,
        status: 'online' as const,
        theme: readLocalTheme(),
        threadStyle: readLocalThreadStyle(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(profileRef, initialProfile);

      if (safeEmail.length >= 3) {
        batch.set(privateRef, {
          uid,
          email: safeEmail,
          lastSignInAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, profilePath);
      }
      return initialProfile;
    }

    // Only an interactive sign-in should advance the recorded sign-in time.
    if (interactive && safeEmail.length >= 3) {
      let privateSnap;
      try {
        privateSnap = await getDoc(privateRef);
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, privatePath);
      }

      if (!privateSnap.exists()) {
        try {
          await setDoc(privateRef, {
            uid,
            email: safeEmail,
            lastSignInAt: serverTimestamp(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, privatePath);
        }
      } else {
        try {
          await updateDoc(privateRef, {
            email: safeEmail,
            lastSignInAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, privatePath);
        }
      }
    }
    return profileSnap.data();
  }, []);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, next => {
      markWorkspaceUser(next?.uid ?? null);
      setUser(next);
      setAuthReady(true);
      if (!next) {
        setProfile(null);
        return;
      }
      const name = sanitizeDisplayName(next.displayName || next.email?.split('@')[0] || 'Member', 'Member');
      const fallback: RelayUserProfile = {
        uid: next.uid, displayName: name, photoURL: sanitizePhotoURL(next.photoURL),
        handle: sanitizeHandle(next.email?.split('@')[0] || name, 'member-' + next.uid.slice(0, 6)),
        status: 'online', theme: readLocalTheme(), threadStyle: readLocalThreadStyle(),
      };
      const key = 'relay-profile:' + next.uid;
      try {
        const cached = JSON.parse(localStorage.getItem(key) || 'null');
        if (cached?.profile?.uid === next.uid && cached.login === next.metadata.lastSignInTime) {
          setProfile(cached.profile);
          return;
        }
      } catch { /* Local storage is optional. */ }
      setProfile(fallback);
      void syncUserDocuments(next, signingIn.current).then(data => {
        if (!active || !data || auth.currentUser?.uid !== next.uid) return;
        const profile: RelayUserProfile = {
          uid: next.uid,
          displayName: typeof data.displayName === 'string' ? data.displayName : name,
          handle: typeof data.handle === 'string' ? data.handle : fallback.handle,
          photoURL: sanitizePhotoURL(data.photoURL),
          status: data.status === 'busy' || data.status === 'away' ? data.status : 'online',
          theme: data.theme === 'light' ? 'light' : 'dark',
          threadStyle: data.threadStyle === 'bubbles' ? 'bubbles' : 'clean',
        };
        setProfile(profile);
        saveProfile(next, profile);
      }).catch(() => { /* A profile outage must not block chat. */ });
    });
    return () => { active = false; unsubscribe(); };
  }, [syncUserDocuments]);

  // Schedule one refresh from the actual token expiry. The SDK also refreshes
  // on demand after sleep. A new token reschedules this without logging in.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let generation = 0;
    const schedule = (current: User | null) => {
      const serial = ++generation;
      clearTimeout(timer);
      if (!current) return;
      void current.getIdTokenResult().then(result => {
        if (serial !== generation) return;
        const wait = Date.parse(result.expirationTime) - Date.now() - 4 * 60_000;
        timer = setTimeout(() => {
          if (navigator.onLine && serial === generation) void current.getIdToken(true).catch(() => {});
        }, Math.max(0, wait));
      }).catch(() => {});
    };
    const unsubscribe = onIdTokenChanged(auth, schedule);
    const resume = () => schedule(auth.currentUser);
    window.addEventListener('online', resume);
    return () => {
      generation++;
      clearTimeout(timer);
      window.removeEventListener('online', resume);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isChunkErr = (value: unknown) => {
      const text =
        value instanceof Error
          ? `${value.name} ${value.message}`
          : typeof value === 'string'
            ? value
            : '';
      return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module/i.test(
        text
      );
    };
    const triggerGuardedReload = () => {
      try {
        const key = 'relay-chunk-reload-ts';
        const last = Number(window.sessionStorage.getItem(key) || '0');
        const now = Date.now();
        if (now - last > 10_000) {
          window.sessionStorage.setItem(key, String(now));
          window.location.reload();
        }
      } catch {
        // Ignore storage restrictions
      }
    };
    const onError = (event: ErrorEvent) => {
      if (isChunkErr(event.error) || isChunkErr(event.message)) {
        triggerGuardedReload();
      }
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      if (isChunkErr(event.reason)) {
        triggerGuardedReload();
      }
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);

  const signInWithGoogle = useCallback(async (): Promise<{
    ok: boolean;
    error?: string;
  }> => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      signingIn.current = true;
      await signInWithPopup(auth, googleProvider);
      return { ok: true };
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        return { ok: false };
      }
      const message = formatAuthError(error);
      setAuthError(message);
      return { ok: false, error: message };
    } finally {
      signingIn.current = false;
      setAuthBusy(false);
    }
  }, []);

  const signOut = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const uid = auth.currentUser?.uid;
      await firebaseSignOut(auth);
      if (uid) await forgetWorkspace(uid);
      setProfile(null);
      return { ok: true };
    } catch {
      const message = 'Could not sign out right now. Please try again.';
      setAuthError(message);
      return { ok: false, error: message };
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const updateProfileIdentity = useCallback(
    async (input: {
      displayName: string;
      handle?: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (!user) return { ok: false, error: 'Sign in first to update your profile.' };
      const trimmedName = input.displayName.trim();
      if (trimmedName.length < USER_PROFILE_LIMITS.displayNameMin) {
        return { ok: false, error: 'Display name cannot be empty.' };
      }
      const safeName = sanitizeDisplayName(trimmedName, profile?.displayName || 'Member');
      const safeHandle = input.handle
        ? sanitizeHandle(input.handle, profile?.handle || 'member')
        : profile?.handle || sanitizeHandle(safeName, 'member');

      const profilePath = `users/${user.uid}`;
      const profileRef = doc(db, 'users', user.uid);
      try {
        await updateDoc(profileRef, {
          displayName: safeName,
          handle: safeHandle,
          photoURL: sanitizePhotoURL(profile?.photoURL ?? user.photoURL),
          updatedAt: serverTimestamp(),
        });
        setProfile(current => {
          if (!current || current.uid !== user.uid) return current;
          const next = { ...current, displayName: safeName, handle: safeHandle };
          saveProfile(user, next);
          return next;
        });
        return { ok: true };
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.UPDATE, profilePath);
        } catch {
          return { ok: false, error: 'Could not save profile changes.' };
        }
      }
    },
    [user, profile]
  );

  const updatePresenceStatus = useCallback(
    async (status: UserPresenceStatus): Promise<{ ok: boolean; error?: string }> => {
      if (!user) return { ok: false, error: 'Sign in first.' };
      const profilePath = `users/${user.uid}`;
      const profileRef = doc(db, 'users', user.uid);
      try {
        await updateDoc(profileRef, {
          status,
          updatedAt: serverTimestamp(),
        });
        setProfile(current => {
          if (!current || current.uid !== user.uid) return current;
          const next = { ...current, status };
          saveProfile(user, next);
          return next;
        });
        return { ok: true };
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.UPDATE, profilePath);
        } catch {
          return { ok: false, error: 'Could not update status.' };
        }
      }
    },
    [user]
  );

  const updatePreferences = useCallback(
    async (input: {
      theme?: 'dark' | 'light';
      threadStyle?: 'clean' | 'bubbles';
    }): Promise<void> => {
      if (!user) return;
      const profilePath = `users/${user.uid}`;
      const profileRef = doc(db, 'users', user.uid);
      const payload: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      if (input.theme) payload.theme = input.theme;
      if (input.threadStyle) payload.threadStyle = input.threadStyle;
      try {
        await updateDoc(profileRef, payload);
        setProfile(current => {
          if (!current || current.uid !== user.uid) return current;
          const next = { ...current, ...input };
          saveProfile(user, next);
          return next;
        });
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.UPDATE, profilePath);
        } catch {
          // Non-blocking preference sync
        }
      }
    },
    [user]
  );

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      profile,
      authReady,
      authBusy,
      authError,
      signInWithGoogle,
      signOut,
      updateProfileIdentity,
      updatePresenceStatus,
      updatePreferences,
      clearAuthError,
    }),
    [
      user,
      profile,
      authReady,
      authBusy,
      authError,
      signInWithGoogle,
      signOut,
      updateProfileIdentity,
      updatePresenceStatus,
      updatePreferences,
      clearAuthError,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
