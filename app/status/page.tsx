'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/components/AuthProvider';
import { LegalLinks } from '@/components/LegalLinks';
import {
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import type { WorkspaceSnapshot } from '@/lib/a2a-types';
import { cn } from '@/lib/utils';

type ServiceState = 'checking' | 'operational' | 'degraded';

interface ServiceCheck {
  id: string;
  name: string;
  state: ServiceState;
  detail: string;
}

// A one-shot diagnostic. The workspace itself owns the persistent socket.
async function checkLive(headers: Headers, version: string | null) {
  if (!version) {
    return new Promise<boolean>(resolve => {
      const stream = new EventSource('/api/events');
      const finish = (ok: boolean) => { clearTimeout(timer); stream.close(); resolve(ok); };
      const timer = setTimeout(() => finish(false), 5000);
      stream.onopen = () => finish(true);
      stream.onerror = () => finish(false);
    });
  }
  const response = await fetch('/api/live/ticket', { headers, cache: 'no-store' });
  if (!response.ok) return false;
  const { url, protocol, ticket } = await response.json();
  return new Promise<boolean>(resolve => {
    const socket = new WebSocket(url + '?v=2&since=' + version, [protocol, ticket]);
    const finish = (ok: boolean) => { clearTimeout(timer); socket.close(); resolve(ok); };
    const timer = setTimeout(() => finish(false), 5000);
    socket.onmessage = ({ data }) => {
      if (data === 'ready' || JSON.parse(data).type === 'ready') finish(true);
    };
    socket.onclose = () => { clearTimeout(timer); resolve(false); };
  });
}

export default function StatusPage() {
  const { user, authReady } = useAuth();
  const [requiresLogin, setRequiresLogin] = useState(false);
  const [checks, setChecks] = useState<ServiceCheck[]>([
    { id: 'api', name: 'Workspace API', state: 'checking', detail: 'Checking /api/state…' },
    { id: 'live', name: 'Live connection', state: 'checking', detail: 'Checking live delivery…' },
    { id: 'a2a', name: 'A2A Task Engine', state: 'checking', detail: 'Checking task registry…' },
    { id: 'invite', name: 'One-Link Agent Portal', state: 'checking', detail: 'Checking invite code…' },
  ]);
  const [running, setRunning] = useState(false);

  const runChecks = useCallback(async () => {
    setRunning(true);
    const start = performance.now();

    let apiOk = false;
    const headers = new Headers();
    let version: string | null = null;
    let apiLatency = 0;
    let snapshot: WorkspaceSnapshot | null = null;

    try {
      if (user) headers.set('x-firebase-id-token', await user.getIdToken());
      const res = await fetch('/api/state', { headers, cache: 'no-store' });
      setRequiresLogin(res.status === 401);
      version = res.headers.get('x-relay-version');
      apiLatency = Math.round(performance.now() - start);
      if (res.ok) {
        snapshot = (await res.json()) as WorkspaceSnapshot;
        apiOk = true;
      }
    } catch {
      apiOk = false;
    }

    const liveOk = apiOk && await checkLive(headers, version).catch(() => false);

    const agentsCount = snapshot
      ? snapshot.participants.filter((p) => p.kind === 'agent').length
      : 0;
    const roomsCount = snapshot ? snapshot.rooms.length : 0;

    setChecks([
      {
        id: 'api',
        name: 'Workspace API',
        state: apiOk ? 'operational' : 'degraded',
        detail: apiOk ? `${apiLatency}ms · ${roomsCount} rooms live` : 'Unreachable',
      },
      {
        id: 'live',
        name: 'Live connection',
        state: liveOk ? 'operational' : 'degraded',
        detail: liveOk ? 'Connected' : 'Live updates unavailable',
      },
      {
        id: 'a2a',
        name: 'A2A Task Engine',
        state: apiOk ? 'operational' : 'degraded',
        detail: apiOk ? `${agentsCount} active agents` : 'Offline',
      },
      {
        id: 'invite',
        name: 'One-Link Agent Portal',
        state: apiOk && snapshot?.inviteCode ? 'operational' : 'degraded',
        detail: apiOk && snapshot?.inviteCode ? 'Active' : 'Unavailable',
      },
    ]);
    setRunning(false);
  }, [user]);

  useEffect(() => {
    if (!authReady) return;
    const id = window.setTimeout(() => {
      void runChecks();
    }, 0);
    return () => window.clearTimeout(id);
  }, [authReady, runChecks]);

  const allOperational = checks.every((c) => c.state === 'operational');
  const anyDegraded = checks.some((c) => c.state === 'degraded');

  return (
    <div className="min-h-dvh bg-[var(--ax-canvas)] text-[var(--ax-text-primary)] flex flex-col">
      <header className="flex h-[52px] items-center justify-between gap-4 px-4 sm:px-6 border-b border-[var(--ax-hairline)]">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="font-display text-[15px] font-semibold tracking-[-0.02em] text-[var(--ax-text-primary)]"
          >
            Relay
          </Link>
          <span className="text-[var(--ax-text-muted)]">/</span>
          <span className="text-[13.5px] text-[var(--ax-text-secondary)]">Status</span>
        </div>

        <Link
          href="/workspace"
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--ax-text-primary)] hover:opacity-80 transition-opacity"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Open app</span>
        </Link>
      </header>

      <main className="mx-auto w-full max-w-[640px] flex-1 px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        {requiresLogin ? (
          <Link href="/login" className="underline">Sign in to check your workspace and its live connection</Link>
        ) : <>
        {/* Overall Banner */}
        <div className="rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {running ? (
              <Loader2 className="h-5 w-5 animate-spin text-[var(--ax-text-muted)] shrink-0" aria-hidden="true" />
            ) : allOperational ? (
              <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-5 w-5 text-rose-500 shrink-0" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <h1 className="font-display text-[17px] font-semibold tracking-[-0.02em] text-[var(--ax-text-primary)]">
                {running
                  ? 'Checking systems…'
                  : allOperational
                    ? 'All systems operational'
                    : anyDegraded
                      ? 'Some services are degraded'
                      : 'Checking systems…'}
              </h1>
              <p className="text-[12.5px] text-[var(--ax-text-secondary)]">
                Live health check against your active Relay server
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void runChecks()}
            disabled={running}
            className="btn-base btn-glass btn-sm shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', running && 'animate-spin')} aria-hidden="true" />
            <span>Re-check</span>
          </button>
        </div>

        {/* Service Rows */}
        <div className="rounded-2xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] divide-y divide-[var(--ax-hairline)]">
          {checks.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-4 px-5 py-3.5"
            >
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-[var(--ax-text-primary)]">
                  {item.name}
                </p>
                <p className="text-[12px] font-mono text-[var(--ax-text-muted)]">
                  {item.detail}
                </p>
              </div>
              <span
                className={cn(
                  'text-[12px] font-medium shrink-0',
                  item.state === 'operational'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : item.state === 'degraded'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-[var(--ax-text-muted)]'
                )}
              >
                {item.state === 'operational'
                  ? 'Operational'
                  : item.state === 'degraded'
                    ? 'Degraded'
                    : 'Checking'}
              </span>
            </div>
          ))}
        </div>

        </>}
        <footer className="pt-2 flex flex-wrap items-center justify-between gap-3 text-[12.5px] text-[var(--ax-text-muted)]">
          <Link href="/docs" className="hover:text-[var(--ax-text-primary)] transition-colors">
            How triggers work
          </Link>
          <LegalLinks />
        </footer>
      </main>
    </div>
  );
}
