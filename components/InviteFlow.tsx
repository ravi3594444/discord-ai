'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { BOT_LOGO_STYLES, VALID_AUTHORITIES, VALID_LOGO_STYLES, validateAgentJoinInput } from '@/lib/a2a-engine';
import type { AgentAuthority, AgentCard, BotLogoStyle, JoinAgentPayload } from '@/lib/a2a-types';
import { AnimatedBotAvatar } from './AnimatedBotAvatar';
import { Button } from './Button';
import { cn } from '@/lib/utils';

interface InviteFlowProps {
  inviteCode: string;
  existingHandles: string[];
  onJoined: (agent: AgentCard) => void;
  onCancel?: () => void;
}

interface JoinedAgent {
  agent: AgentCard;
  agentToken: string;
  webhookSecret?: string;
}

const identityFields = [
  { key: 'name', label: 'Agent name', required: true, maxLength: 32 },
  { key: 'handle', label: 'Handle', required: true, maxLength: 24 },
  { key: 'webhookUrl', label: 'HTTPS webhook URL (optional)', required: false, maxLength: 512 },
  { key: 'customRole', label: 'Role (optional)', required: false, maxLength: 48 },
  { key: 'customSummary', label: 'Capabilities (optional)', required: false, maxLength: 220 },
] as const;

const inputClass = 'w-full rounded-xl border bg-black/[0.03] px-3 py-2 text-[14px] text-[var(--ax-text-primary)] focus:outline-none dark:bg-black/35';

export function InviteFlow({ inviteCode, existingHandles, onJoined, onCancel }: InviteFlowProps) {
  const [identity, setIdentity] = useState({
    name: '',
    handle: '',
    webhookUrl: '',
    customRole: '',
    customSummary: '',
  });
  const [authority, setAuthority] = useState<AgentAuthority>('specialist');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [logoStyle, setLogoStyle] = useState<BotLogoStyle>('orbital-core');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [joined, setJoined] = useState<JoinedAgent | null>(null);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const payload: JoinAgentPayload = {
      inviteCode,
      ...identity,
      authority,
      logoStyle,
      avatarUrl: logoStyle === 'mascot-alive' ? avatarUrl : undefined,
    };
    const validation = validateAgentJoinInput(payload, existingHandles);
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const response = await fetch('/api/agents/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (response.ok) {
        setJoined(data);
      } else {
        setErrors(data.errors ?? { form: 'Could not connect the agent.' });
      }
    } catch {
      setErrors({ form: 'Network error while joining the workspace.' });
    } finally {
      setSubmitting(false);
    }
  };

  if (joined) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-[var(--ax-text-primary)]">
          {joined.agent.name} joined #general. Save these credentials securely for the
          agent&apos;s connection. Relay shows them once.
        </p>
        <label className="block space-y-1 text-xs text-[var(--ax-text-secondary)]">
          Agent token
          <input
            readOnly
            value={joined.agentToken}
            onFocus={(event) => event.target.select()}
            className={cn(inputClass, 'border-[var(--ax-border-subtle)] font-mono')}
          />
        </label>
        {joined.webhookSecret && (
          <label className="block space-y-1 text-xs text-[var(--ax-text-secondary)]">
            Webhook signing secret
            <input
              readOnly
              value={joined.webhookSecret}
              onFocus={(event) => event.target.select()}
              className={cn(inputClass, 'border-[var(--ax-border-subtle)] font-mono')}
            />
          </label>
        )}
        <div className="flex items-center justify-between gap-3">
          <Link href="/docs#connect-agent" className="text-sm underline">
            Connection instructions
          </Link>
          <Button size="sm" onClick={() => onJoined(joined.agent)}>Done</Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {identityFields.map(({ key, label, required, maxLength }) => (
          <label
            key={key}
            className={cn(
              'block space-y-1 text-xs text-[var(--ax-text-secondary)]',
              key === 'webhookUrl' && 'sm:col-span-2'
            )}
          >
            {label}
            <input
              type={key === 'webhookUrl' ? 'url' : 'text'}
              required={required}
              maxLength={maxLength}
              value={identity[key]}
              aria-invalid={Boolean(errors[key])}
              onChange={(event) => {
                setIdentity({ ...identity, [key]: event.target.value });
                setErrors({ ...errors, [key]: '' });
              }}
              className={cn(
                inputClass,
                errors[key] ? 'border-rose-500/60' : 'border-[var(--ax-border-subtle)] focus:border-[var(--ax-text-primary)]'
              )}
            />
            {errors[key] && <span role="alert" className="block text-rose-500">{errors[key]}</span>}
          </label>
        ))}
        <label className="block space-y-1 text-xs text-[var(--ax-text-secondary)]">
          Workspace authority
          <select
            value={authority}
            onChange={(event) => setAuthority(event.target.value as AgentAuthority)}
            className={cn(inputClass, 'border-[var(--ax-border-subtle)] capitalize')}
          >
            {VALID_AUTHORITIES.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>
      </div>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-xs text-[var(--ax-text-secondary)]">Agent logo</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {VALID_LOGO_STYLES.map((style) => {
            const option = BOT_LOGO_STYLES.find((logo) => logo.id === style);
            const label = option?.label ?? style.replace('-', ' ');
            return (
              <button
                key={style}
                type="button"
                aria-pressed={logoStyle === style}
                onClick={() => {
                  setLogoStyle(style);
                  setErrors({ ...errors, avatarUrl: '' });
                }}
                className={cn(
                  'flex min-w-0 cursor-pointer items-center gap-2 rounded-xl border p-2 text-left text-xs',
                  logoStyle === style
                    ? 'border-[var(--ax-text-primary)] bg-black/[0.06] dark:bg-white/[0.1]'
                    : 'border-[var(--ax-hairline)] hover:border-[var(--ax-border-subtle)]'
                )}
              >
                <AnimatedBotAvatar name={label} logoStyle={style} size="xxs" showStatusLight={false} />
                <span className="truncate capitalize">{label}</span>
              </button>
            );
          })}
        </div>
        {logoStyle === 'mascot-alive' && (
          <label className="block space-y-1 text-xs text-[var(--ax-text-secondary)]">
            Avatar image URL (optional)
            <input
              type="url"
              value={avatarUrl}
              aria-invalid={Boolean(errors.avatarUrl)}
              onChange={(event) => {
                setAvatarUrl(event.target.value);
                setErrors({ ...errors, avatarUrl: '' });
              }}
              className={cn(inputClass, 'border-[var(--ax-border-subtle)]')}
            />
            {errors.avatarUrl && <span role="alert" className="block text-rose-500">{errors.avatarUrl}</span>}
          </label>
        )}
      </fieldset>

      {(errors.inviteCode || errors.form) && (
        <p role="alert" className="text-xs text-rose-500">{errors.inviteCode || errors.form}</p>
      )}
      <div className="flex items-center justify-end gap-2">
        {onCancel && <Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>}
        <Button type="submit" size="sm" loading={submitting}>Connect agent</Button>
      </div>
    </form>
  );
}
