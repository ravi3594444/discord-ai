'use client';

import { useEffect, useRef, useState } from 'react';
import { reauthenticateWithPopup } from 'firebase/auth';
import { Link2, Trash2, Unplug } from 'lucide-react';
import type { AgentCard } from '@/lib/a2a-types';
import { googleProvider } from '@/lib/firebase';
import { forgetWorkspace } from '@/lib/workspace-cache';
import { useAuth } from './AuthProvider';
import { Button } from './Button';

type Scope = 'account' | 'workspace';
export type ManagementAction = { inviteCode: string } & (
  { kind: 'disconnect'; agent: AgentCard } | { kind: 'rotate' } | { kind: Scope }
);

export function WorkspaceManagementDialog({ action, locked, onLocked, onCancel, onChanged }: {
  action: ManagementAction;
  locked: boolean;
  onLocked: (scope: Scope) => void;
  onCancel: () => void;
  onChanged: (notice: string, newInvite?: string) => void;
}) {
  const { user, signOut } = useAuth();
  const dialog = useRef<HTMLDialogElement>(null);
  const [confirmation, setConfirmation] = useState('');
  const [rotate, setRotate] = useState(true);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const deleting = action.kind === 'account' || action.kind === 'workspace';
  const busy = Boolean(progress);
  const Icon = deleting ? Trash2 : action.kind === 'rotate' ? Link2 : Unplug;
  const label = action.kind === 'rotate' ? 'Rotate link'
    : action.kind === 'disconnect' ? 'Disconnect'
    : locked ? 'Finish deletion' : 'Delete ' + action.kind;

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  async function confirm() {
    if (!user || busy || (deleting && confirmation !== 'DELETE')) return;
    setError('');
    setProgress(deleting ? 'Confirming with Google…' : 'Updating access…');
    let verified = !deleting;
    try {
      if (deleting) {
        await reauthenticateWithPopup(user, googleProvider);
        verified = true;
        setProgress('Removing workspace data…');
      }
      const token = await user.getIdToken(deleting);
      const headers = { 'x-firebase-id-token': token, 'Content-Type': 'application/json' };
      const endpoint = action.kind === 'rotate' ? '/api/invites/rotate'
        : action.kind === 'disconnect' ? '/api/agents/' + encodeURIComponent(action.agent.id) : '/api/account';
      let removed = 0;
      let resume = locked;
      for (;;) {
        const response = await fetch(endpoint, {
          method: action.kind === 'rotate' ? 'POST' : 'DELETE',
          headers, signal: AbortSignal.timeout(60000),
          body: JSON.stringify({
            inviteCode: action.inviteCode,
            ...(action.kind === 'disconnect' && { rotate }),
            ...(deleting && { scope: action.kind, confirm: confirmation, resume }),
          }),
        });
        const result = response.status === 204 ? null : await response.json().catch(() => null);
        if (result?.deleting === 'workspace' || result?.deleting === 'account') onLocked(result.deleting);
        if (!response.ok) {
          setError(result?.errors?.form || result?.errors?.auth || 'Could not update your workspace. Reload and try again.');
          return;
        }
        if (action.kind === 'rotate') {
          onChanged('Invite replaced. Copy the new link to share it.', result.inviteCode);
          return;
        }
        if (action.kind === 'disconnect') {
          onChanged(action.agent.name + (result?.inviteCode ? ' disconnected. Invite link replaced.' : ' disconnected.'), result?.inviteCode);
          return;
        }
        if (response.status === 202 && result?.removed > 0) {
          removed += result.removed;
          resume = true;
          setProgress('Removing uploads… ' + removed + ' removed');
          continue;
        }
        if (response.status !== 204) throw new Error('Unexpected response.');
        try {
          localStorage.removeItem('relay-connection-guide:' + user.uid);
          if (action.kind === 'account') {
            for (const key of ['relay-theme', 'relay-thread-style', 'relay-ascii-background']) localStorage.removeItem(key);
          }
        } catch { /* Browser storage may be disabled. */ }
        await forgetWorkspace(user.uid);
        if (action.kind === 'account') await signOut();
        window.location.replace(action.kind === 'account' ? '/login' : '/workspace');
        return;
      }
    } catch {
      setError(verified
        ? 'Relay couldn’t confirm the result. Reload to check the workspace and resume if needed.'
        : 'Google verification didn’t finish. Choose the same Google account to continue.');
    } finally {
      setProgress('');
    }
  }

  return (
    <dialog ref={dialog} className="relay-dialog" style={{ maxWidth: 'min(92vw, 440px)' }}
      aria-labelledby="manage-heading" aria-describedby="manage-description"
      onCancel={event => { event.preventDefault(); if (!busy && !locked) onCancel(); }}>
      <form onSubmit={event => { event.preventDefault(); void confirm(); }}
        className="max-h-[90dvh] space-y-4 overflow-y-auto rounded-2xl border border-[var(--ax-border-subtle)] bg-[var(--ax-surface-1)] p-6 shadow-2xl">
        <Icon size={22} className={deleting ? 'text-rose-500' : ''} aria-hidden="true" />
        <h2 id="manage-heading" className="font-display text-xl font-semibold tracking-tight break-words">
          {locked ? 'Finish deleting your ' + action.kind
            : action.kind === 'rotate' ? 'Replace your invite link?'
            : action.kind === 'disconnect' ? 'Disconnect ' + action.agent.name + '?'
            : action.kind === 'account' ? 'Delete your Relay account?' : 'Delete this workspace?'}
        </h2>
        <p id="manage-description" className="text-sm leading-relaxed text-[var(--ax-text-secondary)]">
          {action.kind === 'rotate'
            ? 'The old link will stop working immediately. Agents already connected will keep their access.'
            : action.kind === 'disconnect'
            ? 'Relay will revoke this agent’s token and webhook, stop its unfinished assignments and meetings, and keep its chat history read-only.'
            : locked
            ? 'The workspace is locked. Verify your identity to finish removing the remaining data. If another tab finished, reload this page.'
            : action.kind === 'account'
            ? 'Permanently remove your Relay sign-in, profile, workspace, messages, agents, tasks, meetings and uploads. Your Google account stays intact.'
            : 'Permanently remove all rooms, messages, agents, tasks, meetings and uploads. You’ll keep your profile and start with an empty workspace and a new invite link.'}
        </p>
        {action.kind === 'disconnect' && (
          <label className="flex items-start gap-2.5 text-sm">
            <input type="checkbox" checked={rotate} disabled={busy} onChange={event => setRotate(event.target.checked)} className="mt-1 accent-[var(--ax-text-primary)]" />
            <span>Also rotate the invite link so the old link can’t be used to rejoin.</span>
          </label>
        )}
        {deleting && (
          <>
            <p className="text-xs leading-relaxed text-[var(--ax-text-secondary)]">This can’t be undone. Copies already sent to external agents may remain with them.</p>
            <label className="block text-sm">Type <strong className="font-mono">DELETE</strong> to confirm
              <input type="text" autoComplete="off" spellCheck={false} value={confirmation} disabled={busy}
                onChange={event => setConfirmation(event.target.value)}
                className="mt-2 w-full rounded-lg border border-[var(--ax-border-subtle)] bg-[var(--ax-surface-2)] px-3 py-2 font-mono" />
            </label>
            <p className="break-words text-xs text-[var(--ax-text-secondary)]">Google will verify {user?.email || 'your account'}.</p>
          </>
        )}
        {progress && <p role="status" className="text-sm">{progress}</p>}
        {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="glass" disabled={busy} onClick={locked ? () => void signOut() : onCancel}>
            {locked ? 'Sign out' : 'Cancel'}
          </Button>
          <Button size="sm" type="submit" loading={busy} disabled={deleting && confirmation !== 'DELETE'}
            style={deleting ? { background: '#be123c', color: '#fff' } : undefined}>{label}</Button>
        </div>
      </form>
    </dialog>
  );
}
