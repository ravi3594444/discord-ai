'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  reload,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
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

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<RelayUserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const syncUserDocuments = useCallback(async (firebaseUser: User) => {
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
      // A different device may have deleted the account while this tab held
      // a cached token. Check that the identity still exists before creating it.
      await reload(firebaseUser);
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
      return;
    }

    // Existing profile: refresh private sign-in timestamp safely
    if (safeEmail.length >= 3) {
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
  }, []);

  useEffect(() => {
    let unsubProfile: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, (nextUser) => {
      if (unsubProfile) {
        unsubProfile();
        unsubProfile = null;
      }

      setUser(nextUser);

      if (!nextUser) {
        setProfile(null);
        setAuthReady(true);
        return;
      }

      // Optimistic local profile immediately while Firestore syncs
      const fallbackName = sanitizeDisplayName(
        nextUser.displayName || nextUser.email?.split('@')[0] || 'Member',
        'Member'
      );
      const fallbackHandle = sanitizeHandle(
        nextUser.email?.split('@')[0] || fallbackName,
        `member-${nextUser.uid.slice(0, 6).toLowerCase()}`
      );
      setProfile((prev) =>
        prev && prev.uid === nextUser.uid
          ? prev
          : {
              uid: nextUser.uid,
              displayName: fallbackName,
              handle: fallbackHandle,
              photoURL: sanitizePhotoURL(nextUser.photoURL),
              status: 'online',
              theme: readLocalTheme(),
              threadStyle: readLocalThreadStyle(),
            }
      );
      setAuthReady(true);

      const profilePath = `users/${nextUser.uid}`;
      const profileRef = doc(db, 'users', nextUser.uid);

      void syncUserDocuments(nextUser).catch((err) => {
        console.error('Account sync error:', err);
      });

      unsubProfile = onSnapshot(
        profileRef,
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data();
          setProfile({
            uid: nextUser.uid,
            displayName:
              typeof data.displayName === 'string' ? data.displayName : fallbackName,
            handle: typeof data.handle === 'string' ? data.handle : fallbackHandle,
            photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
            status:
              data.status === 'busy' || data.status === 'away' ? data.status : 'online',
            theme: data.theme === 'light' ? 'light' : 'dark',
            threadStyle: data.threadStyle === 'bubbles' ? 'bubbles' : 'clean',
          });
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.GET, profilePath);
          } catch {
            // Logged via structured FirestoreErrorInfo
          }
        }
      );
    });

    return () => {
      unsubAuth();
      if (unsubProfile) unsubProfile();
    };
  }, [syncUserDocuments]);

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
      setAuthBusy(false);
    }
  }, []);

  const signOut = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await firebaseSignOut(auth);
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
