'use client';

import React, { useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Check,
  Copy,
  MessageSquare,
  GitPullRequestArrow,
  CheckCircle2,
  Loader2,
  AlertCircle,
  Upload,
  Network,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Sparkles,
  Camera,
  CircleHelp,
  Pencil,
  Wrench,
  Plus,
} from 'lucide-react';
import type {
  A2ATask,
  AgentAuthority,
  AgentCard,
  BotLogoStyle,
  Room,
  TriggerEvent,
  UpdateAgentProfilePayload,
} from '@/lib/a2a-types';
import {
  BOT_AVATAR_PRESETS,
  BOT_LOGO_STYLES,
  CUSTOM_ROLE_SUGGESTIONS,
  toWellKnownAgentJson,
} from '@/lib/a2a-engine';
import { AnimatedBotAvatar } from './AnimatedBotAvatar';
import { Button } from './Button';
import { ShortTime } from './AstryxChatBubbles';
import { cn } from '@/lib/utils';

export type InspectorTab = 'members' | 'card' | 'tasks' | 'triggers';

type ProfileLayer = 'overview' | 'edit' | 'control' | 'tools';

interface InspectorPanelProps {
  open: boolean;
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  onClose: () => void;
  selectedAgent: AgentCard | null;
  participants: AgentCard[];
  activeRoom?: Room;
  lastSeen?: Readonly<Record<string, number>>;
  rooms: Room[];
  tasks: A2ATask[];
  triggers: TriggerEvent[];
  onSelectAgent: (agentId: string) => void;
  onMessageAgent: (agentId: string) => void;
  onDelegateToAgent: (agentId: string) => void;
  onRunOrchestratorFor: (agentId: string) => void;
  onJumpToRoom: (roomId: string) => void;
  onOpenCreateBot: () => void;
  onOpenGuide: () => void;
  onUpdateAgent: (
    agentId: string,
    updates: UpdateAgentProfilePayload
  ) => Promise<{ ok: boolean; error?: string }>;
}

const AUTHORITY_OPTIONS: Array<{
  id: AgentAuthority;
  label: string;
  hint: string;
}> = [
  {
    id: 'orchestrator',
    label: 'Orchestrator',
    hint: 'Can message and delegate tasks to selected workspace bots.',
  },
  {
    id: 'specialist',
    label: 'Specialist',
    hint: 'Executes delegated tasks and MCP tools.',
  },
  {
    id: 'observer',
    label: 'Observer',
    hint: 'Reads rooms and shares status updates.',
  },
];

function resizeImageToSquareDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected image file.'));
    reader.onload = () => {
      const img = new window.Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not process image.'));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.88));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/* ==========================================================================
   DISCORD-STYLE LAYERED "CHANGE LOGO" MODAL (ONLY OPENS ON AVATAR CLICK)
   ========================================================================== */

function ChangeLogoModal({
  open,
  agent,
  onClose,
  onSave,
}: {
  open: boolean;
  agent: AgentCard;
  onClose: () => void;
  onSave: (logoStyle: BotLogoStyle, avatarUrl: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [logoStyleDraft, setLogoStyleDraft] = useState<BotLogoStyle>(agent.logoStyle);
  const [avatarDraft, setAvatarDraft] = useState<string>(agent.avatarUrl);
  const [pickerTab, setPickerTab] = useState<'source' | 'grok'>(
    agent.logoStyle.startsWith('grok-') ? 'grok' : 'source'
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const triggerShake = () => {
    setShaking(true);
    setTimeout(() => setShaking(false), 340);
  };

  const handleUploadChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Pick a PNG, JPG, or WebP image.');
      triggerShake();
      return;
    }
    try {
      const dataUrl = await resizeImageToSquareDataUrl(file);
      setAvatarDraft(dataUrl);
      setLogoStyleDraft('mascot-alive');
      setPickerTab('source');
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load image.');
      triggerShake();
    } finally {
      e.target.value = '';
    }
  };

  const hasChanges =
    logoStyleDraft !== agent.logoStyle || avatarDraft !== agent.avatarUrl;

  const handleSubmit = async () => {
    if (!hasChanges) {
      onClose();
      return;
    }
    setSaving(true);
    setError(null);
    const res = await onSave(logoStyleDraft, avatarDraft);
    setSaving(false);
    if (!res.ok) {
      setError(res.error ?? 'Could not update logo.');
      triggerShake();
      return;
    }
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Change ${agent.name} logo`}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/60"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className={cn(
              'relative z-10 w-full max-w-[380px] overflow-hidden rounded-2xl border border-[var(--ax-border-subtle)] bg-[var(--ax-surface-1)] shadow-2xl',
              shaking && 'animate-shake'
            )}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-[var(--ax-hairline)]">
              <h3 className="font-display text-[15px] font-semibold text-[var(--ax-text-primary)]">
                Change Avatar
              </h3>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close avatar picker"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--ax-text-muted)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:text-[var(--ax-text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Live Avatar Preview */}
            <div className="flex flex-col items-center gap-2.5 pt-5 pb-4 px-5">
              <AnimatedBotAvatar
                src={avatarDraft}
                name={agent.name}
                logoStyle={logoStyleDraft}
                status={agent.status}
                size="lg"
              />
              <p className="text-[12.5px] text-[var(--ax-text-muted)]">
                {BOT_LOGO_STYLES.find((s) => s.id === logoStyleDraft)?.label ?? 'Animated Logo'}
              </p>
            </div>

            {/* Clean 2-tab switcher: Source Logos | Grok Bot Icons */}
            <div className="px-4 pb-3">
              <div
                role="tablist"
                aria-label="Icon category"
                className="grid grid-cols-2 gap-1 rounded-xl bg-black/[0.04] dark:bg-white/[0.05] p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={pickerTab === 'source'}
                  onClick={() => setPickerTab('source')}
                  className={cn(
                    'rounded-lg py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer',
                    pickerTab === 'source'
                      ? 'bg-[var(--ax-surface-1)] text-[var(--ax-text-primary)] shadow-xs'
                      : 'text-[var(--ax-text-muted)] hover:text-[var(--ax-text-primary)]'
                  )}
                >
                  Source Logos
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={pickerTab === 'grok'}
                  onClick={() => setPickerTab('grok')}
                  className={cn(
                    'rounded-lg py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer',
                    pickerTab === 'grok'
                      ? 'bg-[var(--ax-surface-1)] text-[var(--ax-text-primary)] shadow-xs'
                      : 'text-[var(--ax-text-muted)] hover:text-[var(--ax-text-primary)]'
                  )}
                >
                  Grok Bot Icons
                </button>
              </div>
            </div>

            {/* Options Area */}
            <div className="px-4 pb-4 max-h-[260px] overflow-y-auto">
              {pickerTab === 'source' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    {BOT_AVATAR_PRESETS.filter((p) => p.category === 'source').map((preset) => {
                      const targetStyle = preset.logoStyle ?? 'source-codex';
                      const selected = logoStyleDraft === targetStyle;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            setAvatarDraft(preset.url);
                            setLogoStyleDraft(targetStyle);
                            setError(null);
                          }}
                          aria-pressed={selected}
                          className={cn(
                            'flex flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-colors cursor-pointer active:scale-[0.97]',
                            selected
                              ? 'border-[var(--ax-text-primary)] bg-black/[0.06] dark:bg-white/[0.09]'
                              : 'border-[var(--ax-hairline)] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                          )}
                        >
                          <AnimatedBotAvatar
                            src={preset.url}
                            name={preset.label}
                            logoStyle={targetStyle}
                            size="sm"
                            showStatusLight={false}
                          />
                          <span className="text-[11px] font-medium text-[var(--ax-text-secondary)] truncate w-full text-center">
                            {preset.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--ax-border-subtle)] py-2.5 text-[12.5px] font-medium text-[var(--ax-text-secondary)] hover:text-[var(--ax-text-primary)] hover:border-[var(--ax-text-primary)] transition-colors cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Upload custom logo</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleUploadChange}
                    className="hidden"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {BOT_LOGO_STYLES.filter((s) => s.group === 'grok').map((styleOpt) => {
                    const active = logoStyleDraft === styleOpt.id;
                    return (
                      <button
                        key={styleOpt.id}
                        type="button"
                        onClick={() => {
                          setLogoStyleDraft(styleOpt.id);
                          setError(null);
                        }}
                        aria-pressed={active}
                        className={cn(
                          'flex flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-colors cursor-pointer active:scale-[0.97]',
                          active
                            ? 'border-[var(--ax-text-primary)] bg-black/[0.06] dark:bg-white/[0.09]'
                            : 'border-[var(--ax-hairline)] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                        )}
                      >
                        <AnimatedBotAvatar
                          src={avatarDraft}
                          name={agent.name}
                          logoStyle={styleOpt.id}
                          size="sm"
                          showStatusLight={false}
                        />
                        <span className="text-[11px] font-medium text-[var(--ax-text-secondary)] truncate w-full text-center">
                          {styleOpt.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {error && (
                <p role="alert" className="mt-2.5 text-[12px] text-rose-500 dark:text-rose-400">
                  {error}
                </p>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-[var(--ax-hairline)] bg-black/[0.015] dark:bg-white/[0.015]">
              <Button variant="ghost" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={saving}
                onClick={handleSubmit}
              >
                Save avatar
              </Button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/* ==========================================================================
   LAYER 2B: EDIT PROFILE SUB-VIEW (NAME & ROLE ONLY)
   ========================================================================== */

function EditProfileLayer({
  agent,
  onBack,
  onUpdateAgent,
}: {
  agent: AgentCard;
  onBack: () => void;
  onUpdateAgent: (
    agentId: string,
    updates: UpdateAgentProfilePayload
  ) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [nameDraft, setNameDraft] = useState(agent.name);
  const [roleDraft, setRoleDraft] = useState(agent.archetype);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);

  const triggerShake = () => {
    setShaking(true);
    setTimeout(() => setShaking(false), 340);
  };

  const hasChanges =
    nameDraft.trim() !== agent.name || roleDraft.trim() !== agent.archetype;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = nameDraft.trim();
    const trimmedRole = roleDraft.trim();
    if (trimmedName.length < 2 || trimmedRole.length < 2) {
      setError('Name and role need at least 2 characters.');
      triggerShake();
      return;
    }
    setSaving(true);
    setError(null);
    const res = await onUpdateAgent(agent.id, {
      name: trimmedName,
      archetype: trimmedRole,
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.error ?? 'Could not save changes.');
      triggerShake();
      return;
    }
    onBack();
  };

  return (
    <form onSubmit={handleSave} className={cn('space-y-4', shaking && 'animate-shake')}>
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--ax-text-secondary)] hover:text-[var(--ax-text-primary)] cursor-pointer"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        <span>Back to {agent.name}</span>
      </button>

      <div className="space-y-3.5 pt-1">
        <div>
          <label
            htmlFor="edit-bot-name"
            className="block text-[12px] text-[var(--ax-text-secondary)] mb-1.5"
          >
            Display name
          </label>
          <input
            id="edit-bot-name"
            type="text"
            value={nameDraft}
            onChange={(e) => {
              setNameDraft(e.target.value);
              if (error) setError(null);
            }}
            maxLength={32}
            className="w-full rounded-xl bg-black/[0.03] dark:bg-black/35 border border-[var(--ax-border-subtle)] px-3 py-2 text-[14px] text-[var(--ax-text-primary)] focus:outline-none focus:border-[var(--ax-text-primary)]"
          />
        </div>

        <div>
          <label
            htmlFor="edit-bot-role"
            className="block text-[12px] text-[var(--ax-text-secondary)] mb-1.5"
          >
            Role
          </label>
          <input
            id="edit-bot-role"
            type="text"
            value={roleDraft}
            onChange={(e) => {
              setRoleDraft(e.target.value);
              if (error) setError(null);
            }}
            maxLength={48}
            placeholder="Any custom role"
            className="w-full rounded-xl bg-black/[0.03] dark:bg-black/35 border border-[var(--ax-border-subtle)] px-3 py-2 text-[14px] text-[var(--ax-text-primary)] placeholder:text-[var(--ax-text-muted)] focus:outline-none focus:border-[var(--ax-text-primary)]"
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {CUSTOM_ROLE_SUGGESTIONS.slice(0, 4).map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => setRoleDraft(suggestion)}
                className="rounded-lg bg-black/[0.04] dark:bg-white/[0.05] px-2 py-1 text-[11.5px] text-[var(--ax-text-secondary)] hover:text-[var(--ax-text-primary)] cursor-pointer"
              >
                {suggestion}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-[12px] text-rose-500 dark:text-rose-400">
          {error}
        </p>
      )}

      <Button
        type="submit"
        variant="primary"
        size="sm"
        loading={saving}
        disabled={!hasChanges}
        className="w-full"
      >
        Save changes
      </Button>
    </form>
  );
}

/* ==========================================================================
   LAYER 2C: CONTROL & HIERARCHY SUB-VIEW (ORCHESTRATOR & MANAGED BOTS)
   ========================================================================== */

function ControlHierarchyLayer({
  agent,
  otherAgents,
  onBack,
  onUpdateAgent,
}: {
  agent: AgentCard;
  otherAgents: AgentCard[];
  onBack: () => void;
  onUpdateAgent: (
    agentId: string,
    updates: UpdateAgentProfilePayload
  ) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [authorityDraft, setAuthorityDraft] = useState<AgentAuthority>(agent.authority);
  const [controlledDraft, setControlledDraft] = useState<string[]>(agent.controlledAgentIds);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleControlled = (targetId: string) => {
    setControlledDraft((prev) =>
      prev.includes(targetId)
        ? prev.filter((id) => id !== targetId)
        : [...prev, targetId]
    );
  };

  const hasChanges =
    authorityDraft !== agent.authority ||
    JSON.stringify([...controlledDraft].sort()) !==
      JSON.stringify([...agent.controlledAgentIds].sort());

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const res = await onUpdateAgent(agent.id, {
      authority: authorityDraft,
      controlledAgentIds: authorityDraft === 'orchestrator' ? controlledDraft : [],
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.error ?? 'Could not save authority settings.');
      return;
    }
    onBack();
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--ax-text-secondary)] hover:text-[var(--ax-text-primary)] cursor-pointer"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        <span>Back to {agent.name}</span>
      </button>

      <div className="space-y-2 pt-1">
        <p className="text-[12px] text-[var(--ax-text-secondary)]">Authority</p>
        <div className="grid grid-cols-3 gap-1.5">
          {AUTHORITY_OPTIONS.map((opt) => {
            const active = authorityDraft === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAuthorityDraft(opt.id)}
                aria-pressed={active}
                className={cn(
                  'rounded-xl border px-2 py-2 text-center text-[12px] font-medium transition-colors cursor-pointer active:scale-[0.97]',
                  active
                    ? 'border-[var(--ax-text-primary)] bg-black/[0.07] dark:bg-white/[0.11] text-[var(--ax-text-primary)]'
                    : 'border-[var(--ax-hairline)] text-[var(--ax-text-secondary)] hover:text-[var(--ax-text-primary)]'
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
        <p className="text-[11.5px] text-[var(--ax-text-muted)]">
          {AUTHORITY_OPTIONS.find((o) => o.id === authorityDraft)?.hint}
        </p>
      </div>

      {/* Controlled Workspace Agents checklist (Estrela smooth 400ms expand) */}
      <div className="estrela-panel" data-open={authorityDraft === 'orchestrator'}>
        <div className="estrela-inner">
          <div className="space-y-2 pt-1">
            <p className="text-[12px] text-[var(--ax-text-secondary)]">
              Bots {agent.name} can message &amp; control
            </p>
            <div className="space-y-1.5">
              {otherAgents.map((other) => {
                const checked = controlledDraft.includes(other.id);
                return (
                  <button
                    key={other.id}
                    type="button"
                    onClick={() => toggleControlled(other.id)}
                    aria-pressed={checked}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left cursor-pointer transition-colors',
                      checked
                        ? 'border-[var(--ax-border-subtle)] bg-black/[0.04] dark:bg-white/[0.06]'
                        : 'border-[var(--ax-hairline)] opacity-75 hover:opacity-100'
                    )}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <AnimatedBotAvatar
                        src={other.avatarUrl}
                        name={other.name}
                        logoStyle={other.logoStyle}
                        size="xxs"
                      />
                      <span className="text-[13px] font-medium text-[var(--ax-text-primary)] truncate">
                        {other.name}
                      </span>
                    </span>
                    <span
                      className={cn(
                        'flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                        checked
                          ? 'border-[var(--ax-text-primary)] bg-[var(--ax-text-primary)] text-[var(--ax-canvas)]'
                          : 'border-[var(--ax-border-subtle)] text-transparent'
                      )}
                    >
                      <Check className="h-3 w-3" aria-hidden="true" />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-[12px] text-rose-500 dark:text-rose-400">
          {error}
        </p>
      )}

      <Button
        type="submit"
        variant="primary"
        size="sm"
        loading={saving}
        disabled={!hasChanges}
        className="w-full"
      >
        Save authority
      </Button>
    </form>
  );
}

/* ==========================================================================
   LAYER 2D: CONNECTED MCP TOOLS & AGENT JSON SUB-VIEW
   ========================================================================== */

function ToolsCardLayer({
  agent,
  onBack,
}: {
  agent: AgentCard;
  onBack: () => void;
}) {
  const [jsonOpen, setJsonOpen] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);

  const handleCopyAgentJson = async () => {
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(toWellKnownAgentJson(agent), null, 2)
      );
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--ax-text-secondary)] hover:text-[var(--ax-text-primary)] cursor-pointer"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        <span>Back to {agent.name}</span>
      </button>

      <div className="space-y-2">
        <p className="text-[12px] text-[var(--ax-text-secondary)]">MCP Tools</p>
        <div className="space-y-1.5">
          {agent.mcpTools.map((tool) => (
            <div
              key={tool.name}
              className="flex items-start justify-between gap-2 rounded-xl border border-[var(--ax-hairline)] px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="font-mono text-[12px] text-[var(--ax-text-primary)] truncate">
                  {tool.name}
                </p>
                <p className="mt-0.5 text-[12px] text-[var(--ax-text-secondary)]">
                  {tool.description}
                </p>
              </div>
              <span className="font-mono text-[10.5px] text-[var(--ax-text-muted)] shrink-0">
                {tool.access}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="border-t border-[var(--ax-hairline)] pt-3">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setJsonOpen((prev) => !prev)}
            aria-expanded={jsonOpen}
            className="inline-flex items-center gap-1.5 text-[12px] font-mono text-[var(--ax-text-secondary)] hover:text-[var(--ax-text-primary)] cursor-pointer"
          >
            <span>/.well-known/agent.json</span>
            <ChevronDown
              className={cn(
                'h-3.5 w-3.5 transition-transform duration-300',
                jsonOpen && 'rotate-180'
              )}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            onClick={handleCopyAgentJson}
            className="inline-flex items-center gap-1 text-[11.5px] text-[var(--ax-text-muted)] hover:text-[var(--ax-text-primary)] cursor-pointer"
          >
            {copiedJson ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{copiedJson ? 'Copied' : 'Copy'}</span>
          </button>
        </div>

        <div className="estrela-panel" data-open={jsonOpen}>
          <div className="estrela-inner">
            <pre className="mt-2.5 max-h-56 overflow-auto rounded-xl bg-black/[0.04] dark:bg-black/45 border border-[var(--ax-hairline)] p-3 font-mono text-[11px] leading-relaxed text-[var(--ax-text-secondary)]">
              {JSON.stringify(toWellKnownAgentJson(agent), null, 2)}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ==========================================================================
   EXPANDABLE TASK ROW (COLLAPSED BY DEFAULT)
   ========================================================================== */

function ExpandableTaskRow({
  task,
  participants,
  room,
  onJumpToRoom,
}: {
  task: A2ATask;
  participants: AgentCard[];
  room?: Room;
  onJumpToRoom: (roomId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const requester = participants.find((p) => p.id === task.requesterId);
  const assignee = participants.find((p) => p.id === task.assigneeId);

  return (
    <div className="kaleida-row border-b border-[var(--ax-hairline)] py-3">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex w-full items-start justify-between gap-2 text-left cursor-pointer"
      >
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-medium text-[var(--ax-text-primary)] leading-snug">
            {task.title}
          </p>
          <p className="mt-1 text-[11.5px] text-[var(--ax-text-muted)]">
            {requester?.name ?? 'Member'} → {assignee?.name ?? 'Agent'}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
          {task.status === 'completed' ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
          ) : task.status === 'working' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-500" aria-hidden="true" />
          ) : (
            <AlertCircle className="h-3.5 w-3.5 text-[var(--ax-text-muted)]" aria-hidden="true" />
          )}
          <ChevronRight
            className={cn(
              'h-3.5 w-3.5 text-[var(--ax-text-muted)] transition-transform duration-200',
              open && 'rotate-90'
            )}
            aria-hidden="true"
          />
        </div>
      </button>

      <div className="estrela-panel" data-open={open}>
        <div className="estrela-inner">
          <div className="pt-2.5 space-y-2">
            {task.mcpSteps.map((step) => (
              <div
                key={step.id}
                className="rounded-lg bg-black/[0.03] dark:bg-white/[0.04] px-2.5 py-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-[var(--ax-text-primary)] truncate">
                    {step.tool}
                  </span>
                  <span className="font-mono text-[10.5px] tabular-nums text-[var(--ax-text-muted)]">
                    {step.durationMs}ms
                  </span>
                </div>
                <p className="mt-0.5 text-[11.5px] text-[var(--ax-text-secondary)]">
                  {step.outputSummary}
                </p>
              </div>
            ))}
            {task.artifactSummary && (
              <p className="text-[12px] text-[var(--ax-text-secondary)] leading-relaxed">
                {task.artifactSummary}
              </p>
            )}
            {room && (
              <button
                type="button"
                onClick={() => onJumpToRoom(room.id)}
                className="text-[11.5px] font-medium text-[var(--ax-text-muted)] hover:text-[var(--ax-text-primary)] underline underline-offset-2 cursor-pointer"
              >
                Open in {room.kind === 'channel' ? `#${room.name}` : room.name}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ==========================================================================
   MAIN CLEAN LAYERED INSPECTOR PANEL
   ========================================================================== */

export function InspectorPanel({
  open,
  tab,
  onTabChange,
  onClose,
  selectedAgent,
  participants,
  activeRoom,
  lastSeen,
  rooms,
  tasks,
  triggers,
  onSelectAgent,
  onMessageAgent,
  onDelegateToAgent,
  onRunOrchestratorFor,
  onJumpToRoom,
  onOpenCreateBot,
  onOpenGuide,
  onUpdateAgent,
}: InspectorPanelProps) {
  const [layerByAgent, setLayerByAgent] = useState<{ agentId: string; layer: ProfileLayer }>({
    agentId: '',
    layer: 'overview',
  });
  const [logoModalOpen, setLogoModalOpen] = useState(false);

  const agents = participants.filter((p) => p.kind === 'agent');
  const members = activeRoom ? participants.filter((p) => activeRoom.participantIds.includes(p.id)) : participants;
  const humans = members.filter((p) => p.kind === 'human');
  const memberAgents = members.filter((p) => p.kind === 'agent');
  const orchestrators = memberAgents.filter((a) => a.authority === 'orchestrator');
  const specialists = memberAgents.filter((a) => a.authority !== 'orchestrator');
  const connectionDetail = (agent: AgentCard) => {
    if (!lastSeen || agent.executionMode !== 'external') return agent.archetype;
    if (agent.status === 'online') return 'Online';
    const when = lastSeen[agent.id];
    return when ? 'Last seen ' + new Date(when).toLocaleString() : 'Offline · Not yet connected';
  };
  const activeAgent = selectedAgent ?? agents[0] ?? null;

  // Automatically reset to clean overview whenever a different agent is selected
  const currentLayer: ProfileLayer =
    activeAgent && layerByAgent.agentId === activeAgent.id
      ? layerByAgent.layer
      : 'overview';

  const setProfileLayer = (layer: ProfileLayer) => {
    if (!activeAgent) return;
    setLayerByAgent({ agentId: activeAgent.id, layer });
  };

  const panelBody = (
    <div className="flex h-full flex-col bg-[var(--ax-rail)] text-[var(--ax-text-primary)]">
      {/* Quiet Top Bar: Minimal Tabs + Close */}
      <div className="flex h-[52px] items-center justify-between gap-2 px-3.5 border-b border-[var(--ax-hairline)] shrink-0">
        <div role="tablist" aria-label="Details tabs" className="flex items-center gap-0.5">
          {(
            [
              { id: 'members', label: 'Members' },
              { id: 'card', label: 'Profile' },
              { id: 'tasks', label: 'Tasks' },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => {
                  onTabChange(item.id);
                  setProfileLayer('overview');
                }}
                className={cn(
                  'inline-flex h-7 items-center rounded-lg px-2.5 text-[12px] font-medium transition-colors cursor-pointer',
                  active
                    ? 'bg-black/[0.07] dark:bg-white/[0.1] text-[var(--ax-text-primary)]'
                    : 'text-[var(--ax-text-muted)] hover:text-[var(--ax-text-primary)]'
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close panel"
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--ax-text-muted)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:text-[var(--ax-text-primary)] active:scale-[0.95] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {tab === 'members' && (
          <div className="space-y-5">
            {activeRoom && (
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold">In this room</h2>
                <button
                  type="button"
                  aria-label="Connection guide"
                  title="Connection guide"
                  onClick={onOpenGuide}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ax-text-secondary)] hover:bg-[var(--ax-surface-2)] cursor-pointer"
                >
                  <CircleHelp size={16} aria-hidden="true" />
                </button>
              </div>
            )}
            {orchestrators.length > 0 && (
              <div>
                <p className="px-2 pb-1.5 text-[11px] font-medium text-[var(--ax-text-muted)]">
                  Orchestrators · {orchestrators.length}
                </p>
                <ul className="space-y-0.5">
                  {orchestrators.map((agent) => (
                    <li key={agent.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectAgent(agent.id);
                          onTabChange('card');
                          setLayerByAgent({ agentId: agent.id, layer: 'overview' });
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                      >
                        <AnimatedBotAvatar
                          src={agent.avatarUrl}
                          name={agent.name}
                          logoStyle={agent.logoStyle}
                          status={agent.status}
                          size="xs"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-medium leading-tight text-[var(--ax-text-primary)] truncate">
                            {agent.name}
                          </p>
                          <p className="text-[11.5px] leading-tight text-[var(--ax-text-muted)] truncate mt-0.5">
                            {connectionDetail(agent)}
                          </p>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {specialists.length > 0 && (
              <div>
                <p className="px-2 pb-1.5 text-[11px] font-medium text-[var(--ax-text-muted)]">
                  Agents · {specialists.length}
                </p>
                <ul className="space-y-0.5">
                  {specialists.map((agent) => (
                    <li key={agent.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectAgent(agent.id);
                          onTabChange('card');
                          setLayerByAgent({ agentId: agent.id, layer: 'overview' });
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                      >
                        <AnimatedBotAvatar
                          src={agent.avatarUrl}
                          name={agent.name}
                          logoStyle={agent.logoStyle}
                          status={agent.status}
                          size="xs"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-medium leading-tight text-[var(--ax-text-primary)] truncate">
                            {agent.name}
                          </p>
                          <p className="text-[11.5px] leading-tight text-[var(--ax-text-muted)] truncate mt-0.5">
                            {connectionDetail(agent)}
                          </p>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {humans.length > 0 && (
              <div>
                <p className="px-2 pb-1.5 text-[11px] font-medium text-[var(--ax-text-muted)]">
                  People · {humans.length}
                </p>
                <ul className="space-y-0.5">
                  {humans.map((human) => (
                    <li key={human.id} className="flex items-center gap-2.5 px-2 py-1.5">
                      <AnimatedBotAvatar
                        src={human.avatarUrl}
                        name={human.name}
                        kind="human"
                        status={human.status}
                        size="xs"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-medium leading-tight text-[var(--ax-text-primary)] truncate">
                          {human.name}
                        </p>
                        <p className="text-[11.5px] leading-tight text-[var(--ax-text-muted)] truncate mt-0.5">
                          @{human.handle}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="pt-2 border-t border-[var(--ax-hairline)]">
              <button
                type="button"
                onClick={onOpenCreateBot}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--ax-border-subtle)] py-2 text-[12.5px] font-medium text-[var(--ax-text-secondary)] hover:border-[var(--ax-text-primary)] hover:text-[var(--ax-text-primary)] transition-colors cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Invite an agent</span>
              </button>
            </div>
          </div>
        )}

        {tab === 'card' && activeAgent && (
          <AnimatePresence mode="wait" initial={false}>
            {currentLayer === 'overview' && (
              <motion.div
                key={`overview-${activeAgent.id}`}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-6 pt-2"
              >
                {/* Discord-style Centered Profile Header with Click-to-Change Avatar */}
                <div className="flex flex-col items-center text-center">
                  <button
                    type="button"
                    onClick={() => setLogoModalOpen(true)}
                    aria-label={`Change ${activeAgent.name} avatar`}
                    title="Click to change avatar"
                    className="group relative rounded-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ax-text-primary)] focus-visible:ring-offset-4 focus-visible:ring-offset-[var(--ax-surface-1)] active:scale-[0.97] transition-transform"
                  >
                    <AnimatedBotAvatar
                      src={activeAgent.avatarUrl}
                      name={activeAgent.name}
                      logoStyle={activeAgent.logoStyle}
                      status={activeAgent.status}
                      size="lg"
                      glow
                    />
                    {/* Discord-style hover overlay on avatar */}
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 z-20 flex flex-col items-center justify-center rounded-full bg-black/55 opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                    >
                      <Camera className="h-4 w-4 text-white" />
                      <span className="mt-0.5 text-[9.5px] font-semibold uppercase tracking-[0.06em] text-white">
                        Change
                      </span>
                    </span>
                    {/* Subtle Discord-style corner edit badge for desktop & touch */}
                    <span
                      aria-hidden="true"
                      className="absolute -bottom-0.5 -right-0.5 z-30 flex h-6 w-6 items-center justify-center rounded-full border border-[var(--ax-border-subtle)] bg-[var(--ax-surface-2)] text-[var(--ax-text-primary)] shadow-sm transition-transform group-hover:scale-105"
                    >
                      <Camera className="h-3 w-3" />
                    </span>
                  </button>

                  <h2 className="mt-4 font-display text-[19px] font-semibold tracking-[-0.02em] text-[var(--ax-text-primary)]">
                    {activeAgent.name}
                  </h2>
                  <p className="mt-0.5 text-[13px] text-[var(--ax-text-secondary)]">
                    {activeAgent.archetype}
                  </p>
                  <p className="mt-2.5 max-w-[260px] text-[12.5px] leading-relaxed text-[var(--ax-text-muted)]">
                    {activeAgent.summary}
                  </p>
                </div>

                {/* Primary Actions (2 clean buttons only) */}
                <div className="flex items-center gap-2">
                  <Button
                    variant="glass"
                    size="sm"
                    onClick={() => onMessageAgent(activeAgent.id)}
                    className="flex-1"
                  >
                    <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Message</span>
                  </Button>
                  {activeAgent.authority === 'orchestrator' ? (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => onRunOrchestratorFor(activeAgent.id)}
                      className="flex-1"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Orchestrate</span>
                    </Button>
                  ) : (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => onDelegateToAgent(activeAgent.id)}
                      className="flex-1"
                    >
                      <GitPullRequestArrow className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Hand off</span>
                    </Button>
                  )}
                </div>

                {/* Layered Settings Menu (Discord / Telegram style — zero clutter at rest) */}
                <div className="border-t border-[var(--ax-hairline)] pt-2 divide-y divide-[var(--ax-hairline)]">
                  <button
                    type="button"
                    onClick={() => setProfileLayer('edit')}
                    className="flex w-full items-center justify-between gap-3 py-3 text-left text-[13.5px] text-[var(--ax-text-primary)] hover:opacity-80 transition-opacity cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Pencil className="h-4 w-4 text-[var(--ax-text-muted)]" aria-hidden="true" />
                      <span>Edit profile</span>
                    </span>
                    <ChevronRight className="h-4 w-4 text-[var(--ax-text-muted)]" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setProfileLayer('control')}
                    className="flex w-full items-center justify-between gap-3 py-3 text-left text-[13.5px] text-[var(--ax-text-primary)] hover:opacity-80 transition-opacity cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Network className="h-4 w-4 text-[var(--ax-text-muted)]" aria-hidden="true" />
                      <span>Control &amp; role</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--ax-text-muted)]">
                      <span>
                        {activeAgent.authority === 'orchestrator'
                          ? `${activeAgent.controlledAgentIds.length} bots`
                          : activeAgent.authority}
                      </span>
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setProfileLayer('tools')}
                    className="flex w-full items-center justify-between gap-3 py-3 text-left text-[13.5px] text-[var(--ax-text-primary)] hover:opacity-80 transition-opacity cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Wrench className="h-4 w-4 text-[var(--ax-text-muted)]" aria-hidden="true" />
                      <span>Connected tools</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--ax-text-muted)]">
                      <span>{activeAgent.mcpTools.length}</span>
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </span>
                  </button>
                </div>
              </motion.div>
            )}

            {currentLayer === 'edit' && (
              <motion.div
                key={`edit-${activeAgent.id}`}
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 12 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              >
                <EditProfileLayer
                  key={`${activeAgent.id}-${activeAgent.name}-${activeAgent.archetype}`}
                  agent={activeAgent}
                  onBack={() => setProfileLayer('overview')}
                  onUpdateAgent={onUpdateAgent}
                />
              </motion.div>
            )}

            {currentLayer === 'control' && (
              <motion.div
                key={`control-${activeAgent.id}`}
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 12 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              >
                <ControlHierarchyLayer
                  key={`${activeAgent.id}-${activeAgent.authority}-${activeAgent.controlledAgentIds.join(',')}`}
                  agent={activeAgent}
                  otherAgents={agents.filter((a) => a.id !== activeAgent.id)}
                  onBack={() => setProfileLayer('overview')}
                  onUpdateAgent={onUpdateAgent}
                />
              </motion.div>
            )}

            {currentLayer === 'tools' && (
              <motion.div
                key={`tools-${activeAgent.id}`}
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 12 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              >
                <ToolsCardLayer
                  agent={activeAgent}
                  onBack={() => setProfileLayer('overview')}
                />
              </motion.div>
            )}
          </AnimatePresence>
        )}

        {tab === 'tasks' && (
          <div>
            {tasks.length === 0 ? (
              <p className="py-10 text-center text-[13px] text-[var(--ax-text-muted)]">
                No tasks yet.
              </p>
            ) : (
              <div>
                {tasks.map((task) => (
                  <ExpandableTaskRow
                    key={task.id}
                    task={task}
                    participants={participants}
                    room={rooms.find((r) => r.id === task.roomId)}
                    onJumpToRoom={(roomId) => {
                      onJumpToRoom(roomId);
                      onClose();
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'triggers' && (
          <div>
            {triggers.length === 0 ? (
              <p className="py-10 text-center text-[13px] text-[var(--ax-text-muted)]">
                No recent activity.
              </p>
            ) : (
              <div className="divide-y divide-[var(--ax-hairline)]">
                {triggers.map((trg) => (
                  <div key={trg.id} className="kaleida-row py-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-[var(--ax-text-muted)]">
                        {trg.type}
                      </span>
                      <ShortTime
                        iso={trg.createdAt}
                        className="font-mono text-[10.5px] tabular-nums text-[var(--ax-text-muted)]"
                      />
                    </div>
                    <p className="text-[12.5px] leading-snug text-[var(--ax-text-primary)]">
                      {trg.summary}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Wide Desktop (xl:): Clean Docked Right Members & Profile Rail */}
      <AnimatePresence initial={false}>
        {open && (
          <motion.aside
            key="desktop-docked-workbench"
            aria-label="Members and agent inspector"
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 280, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="hidden xl:block h-full shrink-0 overflow-hidden border-l border-[var(--ax-hairline)] bg-[var(--ax-rail)]"
          >
            <div className="h-full w-[280px]">{panelBody}</div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Tablet & Mobile (< xl): Slide-Over Sheet ONLY when explicitly opened */}
      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-50 xl:hidden flex justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={onClose}
              className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
            />
            <motion.aside
              role="dialog"
              aria-modal="true"
              aria-label="Members and agent inspector"
              initial={{ transform: 'translateX(100%)' }}
              animate={{ transform: 'translateX(0%)' }}
              exit={{ transform: 'translateX(100%)' }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="relative h-full w-[90vw] max-w-[340px] border-l border-[var(--ax-hairline)] shadow-2xl"
            >
              {panelBody}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Discord-Style Avatar / Logo Picker Modal (Layer 2A — ONLY opens when clicking avatar) */}
      {activeAgent && (
        <ChangeLogoModal
          key={`${activeAgent.id}-${activeAgent.logoStyle}-${activeAgent.avatarUrl}-${logoModalOpen ? 'open' : 'closed'}`}
          open={logoModalOpen}
          agent={activeAgent}
          onClose={() => setLogoModalOpen(false)}
          onSave={(logoStyle, avatarUrl) =>
            onUpdateAgent(activeAgent.id, { logoStyle, avatarUrl: avatarUrl || undefined })
          }
        />
      )}
    </>
  );
}
