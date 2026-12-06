'use client';

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Network,
  Plus,
  Sparkles,
} from 'lucide-react';
import {
  BOT_ARCHETYPES,
  BOT_AVATAR_PRESETS,
  BOT_LOGO_STYLES,
  CUSTOM_ROLE_SUGGESTIONS,
  normalizeHandle,
  validateAgentJoinInput,
} from '@/lib/a2a-engine';
import type {
  AgentAuthority,
  AgentCard,
  BotLogoStyle,
} from '@/lib/a2a-types';
import { AnimatedBotAvatar } from './AnimatedBotAvatar';
import { Button } from './Button';
import { cn } from '@/lib/utils';

interface InviteFlowProps {
  inviteCode: string;
  existingHandles: string[];
  existingAgents?: AgentCard[];
  onJoined: (agent: AgentCard) => void;
  onCancel?: () => void;
}

const SLIDE_EASE: [number, number, number, number] = [0.77, 0, 0.175, 1];

export function InviteFlow({
  inviteCode,
  existingHandles,
  existingAgents = [],
  onJoined,
  onCancel,
}: InviteFlowProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [archetypeId, setArchetypeId] = useState<string>(BOT_ARCHETYPES[0].id);
  const [customRole, setCustomRole] = useState<string>(BOT_ARCHETYPES[0].label);
  const [authority, setAuthority] = useState<AgentAuthority>(
    BOT_ARCHETYPES[0].defaultAuthority
  );
  const [controlledAgentIds, setControlledAgentIds] = useState<string[]>(
    existingAgents.slice(0, 2).map((a) => a.id)
  );
  const [name, setName] = useState<string>(BOT_ARCHETYPES[0].defaultName);
  const [handle, setHandle] = useState<string>(BOT_ARCHETYPES[0].defaultHandle);
  const [logoStyle, setLogoStyle] = useState<BotLogoStyle>(
    BOT_ARCHETYPES[0].defaultLogoStyle
  );
  const [avatarUrl, setAvatarUrl] = useState<string>(BOT_ARCHETYPES[0].avatarUrl);
  const [avatarTab, setAvatarTab] = useState<'source' | 'grok'>('source');
  const [selectedTools, setSelectedTools] = useState<string[]>(
    BOT_ARCHETYPES[0].mcpTools.map((t) => t.name)
  );
  const [customToolDraft, setCustomToolDraft] = useState('');
  const [customTools, setCustomTools] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isShaking, setIsShaking] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const selectedTemplate =
    BOT_ARCHETYPES.find((a) => a.id === archetypeId) ?? BOT_ARCHETYPES[0];
  const isCustom = archetypeId === 'custom';

  const triggerShake = () => {
    setIsShaking(true);
    setTimeout(() => setIsShaking(false), 340);
  };

  const pickPreset = (id: string) => {
    if (id === 'custom') {
      setArchetypeId('custom');
      setCustomRole('Custom Specialist');
      setName('Nexus');
      setHandle('nexus');
      setAuthority('orchestrator');
      setLogoStyle('grok-core');
      setAvatarTab('grok');
      setAvatarUrl('/assets/aistudio/image_72489d00.png');
      setSelectedTools([]);
      setCustomTools(['workspace.run_workflow', 'agents.delegate_task', 'meetings.open_session']);
      setErrors({});
      return;
    }
    const template = BOT_ARCHETYPES.find((a) => a.id === id) ?? BOT_ARCHETYPES[0];
    setArchetypeId(template.id);
    setCustomRole(template.label);
    setAuthority(template.defaultAuthority);
    setName(template.defaultName);
    setHandle(template.defaultHandle);
    setLogoStyle(template.defaultLogoStyle);
    setAvatarTab(template.defaultLogoStyle.startsWith('grok-') ? 'grok' : 'source');
    setAvatarUrl(template.avatarUrl);
    setSelectedTools(template.mcpTools.map((t) => t.name));
    setCustomTools([]);
    setErrors({});
  };

  const goToStep = (next: 1 | 2 | 3) => {
    if (step === 2 && next === 3) {
      const nextErrors: Record<string, string> = {};
      if (name.trim().length < 2) nextErrors.name = 'Name must be at least 2 characters.';
      const cleanHandle = normalizeHandle(handle || name);
      if (cleanHandle.length < 2) nextErrors.handle = 'Handle must be at least 2 characters.';
      if (existingHandles.includes(cleanHandle)) {
        nextErrors.handle = `@${cleanHandle} is already taken.`;
      }
      if (customRole.trim().length < 2) {
        nextErrors.customRole = 'Role must be at least 2 characters.';
      }
      if (Object.keys(nextErrors).length > 0) {
        setErrors(nextErrors);
        triggerShake();
        return;
      }
    }
    setDirection(next > step ? 1 : -1);
    setErrors({});
    setStep(next);
  };

  const toggleTool = (toolName: string) => {
    setErrors((prev) => {
      const next = { ...prev };
      delete next.selectedToolNames;
      return next;
    });
    setSelectedTools((prev) =>
      prev.includes(toolName)
        ? prev.filter((item) => item !== toolName)
        : [...prev, toolName]
    );
  };

  const addCustomTool = () => {
    const clean = customToolDraft.trim().toLowerCase().replace(/\s+/g, '.');
    if (clean.length < 2) return;
    if (!customTools.includes(clean)) {
      setCustomTools((prev) => [...prev, clean]);
    }
    setCustomToolDraft('');
    setErrors((prev) => {
      const next = { ...prev };
      delete next.selectedToolNames;
      return next;
    });
  };

  const toggleControlled = (agentId: string) => {
    setControlledAgentIds((prev) =>
      prev.includes(agentId)
        ? prev.filter((id) => id !== agentId)
        : [...prev, agentId]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      inviteCode,
      archetypeId,
      customRole: customRole.trim(),
      authority,
      controlledAgentIds: authority === 'orchestrator' ? controlledAgentIds : [],
      name,
      handle: handle || normalizeHandle(name),
      logoStyle,
      avatarUrl,
      selectedToolNames: selectedTools,
      customToolNames: customTools,
    };

    const clientCheck = validateAgentJoinInput(payload, existingHandles);
    if (!clientCheck.valid) {
      setErrors(clientCheck.errors);
      triggerShake();
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const res = await fetch('/api/agents/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrors(data.errors ?? { form: 'Could not add bot to workspace.' });
        triggerShake();
        setSubmitting(false);
        return;
      }
      setSubmitting(false);
      onJoined(data.agent);
    } catch {
      setErrors({ form: 'Network error while joining workspace.' });
      triggerShake();
      setSubmitting(false);
    }
  };

  const stepLabel =
    step === 1
      ? 'Choose role preset'
      : step === 2
        ? 'Identity & control'
        : 'Avatar & tools';

  return (
    <div className="w-full overflow-hidden">
      <div className="flex items-center justify-between text-[12px] text-[var(--ax-text-secondary)] mb-4">
        <span>
          Step {step} of 3 · {stepLabel}
        </span>
        <span className="font-mono text-[11px] text-[var(--ax-text-muted)]">
          invite/{inviteCode}
        </span>
      </div>

      <AnimatePresence mode="wait" initial={false} custom={direction}>
        {step === 1 && (
          <motion.div
            key="invite-step-1"
            custom={direction}
            initial={{ opacity: 0, x: direction * 32 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: direction * -32 }}
            transition={{ duration: 0.3, ease: SLIDE_EASE }}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => pickPreset('custom')}
                aria-pressed={isCustom}
                className={cn(
                  'flex items-start gap-3 rounded-2xl border p-3.5 text-left active:scale-[0.98] cursor-pointer',
                  isCustom
                    ? 'border-[var(--ax-text-primary)] bg-black/[0.05] dark:bg-white/[0.07]'
                    : 'border-[var(--ax-hairline)] hover:bg-black/[0.025] dark:hover:bg-white/[0.035]'
                )}
              >
                <AnimatedBotAvatar
                  name="Custom Bot"
                  logoStyle="grok-core"
                  size="sm"
                  showStatusLight={false}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-[var(--ax-text-secondary)]" aria-hidden="true" />
                    <p className="font-display text-[14px] font-semibold text-[var(--ax-text-primary)]">
                      Custom Role
                    </p>
                  </div>
                  <p className="mt-1 text-[12px] leading-snug text-[var(--ax-text-secondary)]">
                    Define any role, authority, logo, and MCP tools.
                  </p>
                </div>
              </button>

              {BOT_ARCHETYPES.map((template) => {
                const active = archetypeId === template.id;
                return (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => pickPreset(template.id)}
                    aria-pressed={active}
                    className={cn(
                      'flex items-start gap-3 rounded-2xl border p-3.5 text-left active:scale-[0.98] cursor-pointer',
                      active
                        ? 'border-[var(--ax-text-primary)] bg-black/[0.05] dark:bg-white/[0.07]'
                        : 'border-[var(--ax-hairline)] hover:bg-black/[0.025] dark:hover:bg-white/[0.035]'
                    )}
                  >
                    <AnimatedBotAvatar
                      src={template.avatarUrl}
                      name={template.label}
                      logoStyle={template.defaultLogoStyle}
                      size="sm"
                      showStatusLight={false}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="font-display text-[14px] font-semibold text-[var(--ax-text-primary)] truncate">
                          {template.label}
                        </p>
                        {template.defaultAuthority === 'orchestrator' && (
                          <Network
                            className="h-3.5 w-3.5 shrink-0 text-[var(--ax-text-muted)]"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                      <p className="mt-1 text-[12px] leading-snug text-[var(--ax-text-secondary)] line-clamp-2">
                        {template.tagline}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-1">
              {onCancel ? (
                <Button variant="ghost" size="sm" onClick={onCancel}>
                  Cancel
                </Button>
              ) : (
                <span />
              )}
              <Button variant="primary" size="sm" onClick={() => goToStep(2)}>
                <span>Continue</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </motion.div>
        )}

        {step === 2 && (
          <motion.div
            key="invite-step-2"
            custom={direction}
            initial={{ opacity: 0, x: direction * 32 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: direction * -32 }}
            transition={{ duration: 0.3, ease: SLIDE_EASE }}
            className={cn('space-y-4', isShaking && 'animate-shake')}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="agent-join-name"
                  className="block text-[12px] text-[var(--ax-text-secondary)] mb-1"
                >
                  Bot name
                </label>
                <input
                  id="agent-join-name"
                  type="text"
                  value={name}
                  onChange={(e) => {
                    const val = e.target.value;
                    setName(val);
                    setHandle(normalizeHandle(val));
                    if (errors.name || errors.handle) setErrors({});
                  }}
                  placeholder="e.g. Helix, Nova"
                  className={cn(
                    'w-full rounded-xl bg-black/[0.03] dark:bg-black/35 border px-3 py-2 text-[14px] text-[var(--ax-text-primary)] placeholder:text-[var(--ax-text-muted)] focus:outline-none',
                    errors.name
                      ? 'border-rose-500/60'
                      : 'border-[var(--ax-border-subtle)] focus:border-[var(--ax-text-primary)]'
                  )}
                />
                {errors.name && (
                  <p role="alert" className="mt-1 text-[12px] text-rose-500 dark:text-rose-400">
                    {errors.name}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="agent-join-handle"
                  className="block text-[12px] text-[var(--ax-text-secondary)] mb-1"
                >
                  Handle
                </label>
                <input
                  id="agent-join-handle"
                  type="text"
                  value={handle}
                  onChange={(e) => {
                    setHandle(e.target.value);
                    if (errors.handle) setErrors({});
                  }}
                  placeholder="helix"
                  className={cn(
                    'w-full rounded-xl bg-black/[0.03] dark:bg-black/35 border px-3 py-2 font-mono text-[13px] text-[var(--ax-text-primary)] placeholder:text-[var(--ax-text-muted)] focus:outline-none',
                    errors.handle
                      ? 'border-rose-500/60'
                      : 'border-[var(--ax-border-subtle)] focus:border-[var(--ax-text-primary)]'
                  )}
                />
                {errors.handle && (
                  <p role="alert" className="mt-1 text-[12px] text-rose-500 dark:text-rose-400">
                    {errors.handle}
                  </p>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="agent-join-role"
                className="block text-[12px] text-[var(--ax-text-secondary)] mb-1"
              >
                Role
              </label>
              <input
                id="agent-join-role"
                type="text"
                value={customRole}
                onChange={(e) => {
                  setCustomRole(e.target.value);
                  if (errors.customRole) setErrors({});
                }}
                placeholder="Any custom role"
                className={cn(
                  'w-full rounded-xl bg-black/[0.03] dark:bg-black/35 border px-3 py-2 text-[14px] text-[var(--ax-text-primary)] placeholder:text-[var(--ax-text-muted)] focus:outline-none',
                  errors.customRole
                    ? 'border-rose-500/60'
                    : 'border-[var(--ax-border-subtle)] focus:border-[var(--ax-text-primary)]'
                )}
              />
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {CUSTOM_ROLE_SUGGESTIONS.slice(0, 4).map((role) => (
                  <button
                    key={role}
                    type="button"
                    onClick={() => setCustomRole(role)}
                    className="rounded-lg bg-black/[0.04] dark:bg-white/[0.05] px-2 py-0.5 text-[11px] text-[var(--ax-text-secondary)] hover:text-[var(--ax-text-primary)] cursor-pointer"
                  >
                    {role}
                  </button>
                ))}
              </div>
              {errors.customRole && (
                <p role="alert" className="mt-1 text-[12px] text-rose-500 dark:text-rose-400">
                  {errors.customRole}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <p className="text-[12px] text-[var(--ax-text-secondary)]">Authority</p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'orchestrator', label: 'Orchestrator' },
                    { id: 'specialist', label: 'Specialist' },
                    { id: 'observer', label: 'Observer' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAuthority(opt.id)}
                    aria-pressed={authority === opt.id}
                    className={cn(
                      'rounded-xl border py-2 text-[12.5px] font-medium cursor-pointer active:scale-[0.97]',
                      authority === opt.id
                        ? 'border-[var(--ax-text-primary)] bg-black/[0.06] dark:bg-white/[0.1] text-[var(--ax-text-primary)]'
                        : 'border-[var(--ax-hairline)] text-[var(--ax-text-secondary)] hover:text-[var(--ax-text-primary)]'
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div
                className="estrela-panel"
                data-open={authority === 'orchestrator' && existingAgents.length > 0}
              >
                <div className="estrela-inner">
                  <div className="pt-2 space-y-2">
                    <p className="text-[11.5px] text-[var(--ax-text-muted)]">
                      Controlled bots
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {existingAgents.map((bot) => {
                        const checked = controlledAgentIds.includes(bot.id);
                        return (
                          <button
                            key={bot.id}
                            type="button"
                            onClick={() => toggleControlled(bot.id)}
                            aria-pressed={checked}
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-full border pl-1 pr-2.5 py-1 text-[12px] cursor-pointer active:scale-[0.97]',
                              checked
                                ? 'border-[var(--ax-text-primary)] bg-black/[0.06] dark:bg-white/[0.1] text-[var(--ax-text-primary)] font-medium'
                                : 'border-[var(--ax-hairline)] text-[var(--ax-text-secondary)]'
                            )}
                          >
                            <AnimatedBotAvatar
                              src={bot.avatarUrl}
                              name={bot.name}
                              logoStyle={bot.logoStyle}
                              size="xxs"
                              showStatusLight={false}
                            />
                            <span>{bot.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <Button variant="ghost" size="sm" onClick={() => goToStep(1)}>
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Back</span>
              </Button>
              <Button variant="primary" size="sm" onClick={() => goToStep(3)}>
                <span>Icons &amp; tools</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </motion.div>
        )}

        {step === 3 && (
          <motion.form
            key="invite-step-3"
            custom={direction}
            initial={{ opacity: 0, x: direction * 32 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: direction * -32 }}
            transition={{ duration: 0.3, ease: SLIDE_EASE }}
            onSubmit={handleSubmit}
            className={cn('space-y-4', isShaking && 'animate-shake')}
          >
            {/* Clean 2-tab Icon Picker: Source Logos | Grok Bot Icons */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] text-[var(--ax-text-secondary)]">Icon</span>
                <div
                  role="tablist"
                  aria-label="Bot icon collection"
                  className="inline-flex rounded-lg bg-black/[0.04] dark:bg-white/[0.05] p-0.5 text-[11.5px]"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={avatarTab === 'source'}
                    onClick={() => setAvatarTab('source')}
                    className={cn(
                      'rounded-md px-2.5 py-1 font-medium cursor-pointer',
                      avatarTab === 'source'
                        ? 'bg-[var(--ax-surface-1)] text-[var(--ax-text-primary)]'
                        : 'text-[var(--ax-text-muted)]'
                    )}
                  >
                    Source Logos
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={avatarTab === 'grok'}
                    onClick={() => setAvatarTab('grok')}
                    className={cn(
                      'rounded-md px-2.5 py-1 font-medium cursor-pointer',
                      avatarTab === 'grok'
                        ? 'bg-[var(--ax-surface-1)] text-[var(--ax-text-primary)]'
                        : 'text-[var(--ax-text-muted)]'
                    )}
                  >
                    Grok Bot Icons
                  </button>
                </div>
              </div>

              {avatarTab === 'source' ? (
                <div className="grid grid-cols-3 gap-2">
                  {BOT_AVATAR_PRESETS.filter((p) => p.category === 'source').map((preset) => {
                    const targetStyle = preset.logoStyle ?? 'source-codex';
                    const active = logoStyle === targetStyle;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setAvatarUrl(preset.url);
                          setLogoStyle(targetStyle);
                        }}
                        aria-pressed={active}
                        className={cn(
                          'flex flex-col items-center gap-1.5 rounded-xl border p-2.5 cursor-pointer active:scale-[0.97]',
                          active
                            ? 'border-[var(--ax-text-primary)] bg-black/[0.06] dark:bg-white/[0.1]'
                            : 'border-[var(--ax-hairline)] hover:border-[var(--ax-border-subtle)]'
                        )}
                      >
                        <AnimatedBotAvatar
                          src={preset.url}
                          name={preset.label}
                          logoStyle={targetStyle}
                          size="sm"
                          showStatusLight={false}
                        />
                        <span className="text-[11px] font-medium text-[var(--ax-text-primary)] truncate w-full text-center">
                          {preset.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {BOT_LOGO_STYLES.filter((s) => s.group === 'grok').map((opt) => {
                    const active = logoStyle === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setLogoStyle(opt.id)}
                        aria-pressed={active}
                        className={cn(
                          'flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left cursor-pointer active:scale-[0.97]',
                          active
                            ? 'border-[var(--ax-text-primary)] bg-black/[0.06] dark:bg-white/[0.1]'
                            : 'border-[var(--ax-hairline)] hover:border-[var(--ax-border-subtle)]'
                        )}
                      >
                        <AnimatedBotAvatar
                          src={avatarUrl}
                          name={name || 'Bot'}
                          logoStyle={opt.id}
                          size="xxs"
                          showStatusLight={false}
                        />
                        <span className="text-[11.5px] font-medium text-[var(--ax-text-primary)] truncate">
                          {opt.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Compact MCP Tools */}
            <div className="space-y-2">
              <p className="text-[12px] text-[var(--ax-text-secondary)]">MCP tools</p>

              {!isCustom && (
                <div className="flex flex-wrap gap-1.5">
                  {selectedTemplate.mcpTools.map((tool) => {
                    const checked = selectedTools.includes(tool.name);
                    return (
                      <button
                        key={tool.name}
                        type="button"
                        onClick={() => toggleTool(tool.name)}
                        aria-pressed={checked}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11.5px] cursor-pointer',
                          checked
                            ? 'border-[var(--ax-text-primary)] bg-black/[0.05] dark:bg-white/[0.08] text-[var(--ax-text-primary)]'
                            : 'border-[var(--ax-hairline)] text-[var(--ax-text-muted)]'
                        )}
                      >
                        {checked && <Check className="h-3 w-3" aria-hidden="true" />}
                        <span>{tool.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {customTools.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {customTools.map((toolName) => (
                    <button
                      key={toolName}
                      type="button"
                      onClick={() =>
                        setCustomTools((prev) => prev.filter((t) => t !== toolName))
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.08] px-2.5 py-1 font-mono text-[11.5px] text-[var(--ax-text-primary)] cursor-pointer"
                    >
                      <span>{toolName}</span>
                      <span className="text-[var(--ax-text-muted)]">×</span>
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={customToolDraft}
                  onChange={(e) => setCustomToolDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomTool();
                    }
                  }}
                  placeholder="Add custom tool (e.g. stripe.sync)"
                  className="min-w-0 flex-1 rounded-xl bg-black/[0.03] dark:bg-black/35 border border-[var(--ax-border-subtle)] px-3 py-1.5 font-mono text-[12px] text-[var(--ax-text-primary)] placeholder:text-[var(--ax-text-muted)] focus:outline-none focus:border-[var(--ax-text-primary)]"
                />
                <Button variant="glass" size="sm" onClick={addCustomTool}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add</span>
                </Button>
              </div>

              {errors.selectedToolNames && (
                <p role="alert" className="text-[12px] text-rose-500 dark:text-rose-400">
                  {errors.selectedToolNames}
                </p>
              )}
              {errors.form && (
                <p role="alert" className="text-[12px] text-rose-500 dark:text-rose-400">
                  {errors.form}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between pt-1">
              <Button variant="ghost" size="sm" onClick={() => goToStep(2)}>
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Back</span>
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={submitting}>
                <span>Add Bot</span>
              </Button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>
    </div>
  );
}
