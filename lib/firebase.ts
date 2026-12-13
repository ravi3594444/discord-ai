'use client';

import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore/lite';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

// Profile reads and edits are one-shot operations. Live chat uses the Relay socket.
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
// Firebase's browser defaults persist locally in IndexedDB with localStorage fallback.
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Blueprint-synchronized constants (verbatim from firebase-blueprint.json)
export const USER_PROFILE_LIMITS = {
  displayNameMin: 1,
  displayNameMax: 60,
  handleMin: 2,
  handleMax: 32,
  handlePattern: /^[a-z0-9_-]+$/,
  photoUrlMax: 512,
  emailMax: 254,
} as const;

export function sanitizeDisplayName(raw: string, fallback = 'Member'): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return fallback;
  return cleaned.slice(0, USER_PROFILE_LIMITS.displayNameMax);
}

export function sanitizeHandle(raw: string, fallback = 'member'): string {
  const slug = raw
    .toLowerCase()
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, USER_PROFILE_LIMITS.handleMax);

  if (slug.length >= USER_PROFILE_LIMITS.handleMin && USER_PROFILE_LIMITS.handlePattern.test(slug)) {
    return slug;
  }
  return fallback;
}

export function sanitizePhotoURL(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (trimmed.length > USER_PROFILE_LIMITS.photoUrlMax) return '';
  return trimmed;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
