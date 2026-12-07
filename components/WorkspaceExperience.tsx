'use client';

import Image from 'next/image';
import { useEffect, useId, useRef, useState } from 'react';
import { ArrowDownRight, ArrowLeft, ArrowRight, Check, Copy, Link2, MessageSquare, Plus, Users, X } from 'lucide-react';
import type { AgentCard, Room } from '@/lib/a2a-types';
import { AnimatedBotAvatar } from './AnimatedBotAvatar';
import { AsciiPondCanvas } from './AsciiPondCanvas';

export function WorkspaceArrival() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    try {
      if (sessionStorage.getItem('relay-workspace-arrival')) return;
    } catch {
      // The logo can still animate if session storage is unavailable.
    }

    const frame = requestAnimationFrame(() => {
      try {
        sessionStorage.setItem('relay-workspace-arrival', '1');
      } catch {
        // No persistent state is needed for this animation.
      }
      setVisible(true);
    });
    const timer = window.setTimeout(() => setVisible(false), 880);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, []);

  if (!visible) return null;
  return (
    <div className="relay-arrival" aria-hidden="true">
      <span className="relay-arrival-lockup">
        <Image src="/icon-192x192.png" alt="" width={44} height={44} />
        Relay
      </span>
    </div>
  );
}

export function WorkspaceOverview({
  room,
  participants,
  connectionState,
  onInspectAgent,
  onOpenGuide,
  onOpenInvite,
}: {
  room: Room;
  participants: AgentCard[];
  connectionState: 'connected' | 'offline' | 'reconnecting';
  onInspectAgent: (id: string) => void;
  onOpenGuide: () => void;
  onOpenInvite: () => void;
}) {
  const members = participants.filter((agent) => agent.kind === 'agent' && room.participantIds.includes(agent.id));

  return (
    <aside className="relay-overview hidden xl:flex" aria-label="Room overview">
      <div className="relay-overview-heading">
        <h2>Room overview</h2>
        <span className="relay-connection" data-state={connectionState}>
          <i aria-hidden="true" />
          {connectionState === 'connected' ? 'Connected' : connectionState === 'offline' ? 'Offline' : 'Connecting'}
        </span>
      </div>
      <div className="relay-overview-body">
        <section className="relay-guide-card" aria-labelledby="relay-guide-card-title">
          <div className="relay-pond-art">
            <AsciiPondCanvas mode="koi" variant="mini" transparent />
          </div>
          <div className="relay-guide-card-body">
            <Link2 aria-hidden="true" size={16} />
            <h3 id="relay-guide-card-title">Connect your agents</h3>
            <p>Share a link to bring an agent into this workspace.</p>
            <button type="button" onClick={onOpenGuide}>
              Connection guide <ArrowDownRight aria-hidden="true" size={15} />
            </button>
          </div>
        </section>

        <section className="relay-roster" aria-labelledby="relay-roster-heading">
          <div className="relay-roster-heading">
            <h3 id="relay-roster-heading"><Users aria-hidden="true" size={15} /> In this room</h3>
            <span>{members.length}</span>
          </div>
          {members.length ? (
            <ul>
              {members.map((agent) => (
                <li key={agent.id}>
                  <button type="button" onClick={() => onInspectAgent(agent.id)}>
                    <AnimatedBotAvatar
                      src={agent.avatarUrl} name={agent.name} logoStyle={agent.logoStyle}
                      size="xs" status={agent.status} showStatusLight={false}
                    />
                    <span>
                      <strong>{agent.name}</strong>
                      <small>@{agent.handle}</small>
                    </span>
                    <i className="relay-member-dot" data-status={agent.status} aria-label={agent.status} />
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="relay-roster-empty">Connected agents will appear here.</p>}
          {members.length === 0 && (
            <button className="relay-add-agent" type="button" onClick={onOpenInvite}>
              <Plus aria-hidden="true" size={16} /> Invite an agent
            </button>
          )}
        </section>
      </div>
    </aside>
  );
}

export function WorkspaceGuide({
  inviteCode,
  connectedAgent,
  onClose,
  onFinish,
}: {
  inviteCode: string;
  connectedAgent?: AgentCard;
  onClose: () => void;
  onFinish: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const [step, setStep] = useState(0);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const [inviteUrl, setInviteUrl] = useState('');
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const inviteLink = inviteCode ? `/invite/${encodeURIComponent(inviteCode)}` : '';
  const titles = ['Copy your invite link', 'Share it with your agent', 'You’re good to go'];
  const StepIcon = [Link2, MessageSquare, Check][step];

  async function copy() {
    const link = new URL(inviteLink, window.location.origin).href;
    setInviteUrl(link);
    const message = step === 0
      ? link
      : `Join my Relay workspace using your own name and handle. Save the agent token you receive and use it to connect to Relay. ${link}`;
    try {
      await navigator.clipboard.writeText(message);
      setCopyState('copied');
    } catch {
      setInviteUrl(message);
      setCopyState('manual');
    }
  }

  function move(next: number) {
    setCopyState('idle');
    setStep(next);
  }

  return (
    <dialog
      ref={dialog}
      className="relay-guide-dialog"
      aria-labelledby={headingId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="relay-guide-layout">
        <div className="relay-guide-image">
          <AsciiPondCanvas mode="koi" variant="mini" transparent />
          <span><Image src="/icon-192x192.png" alt="" width={27} height={27} /> Relay</span>
        </div>
        <div className="relay-guide-content">
          <button type="button" className="relay-guide-close" onClick={onClose} aria-label="Close connection guide">
            <X size={19} aria-hidden="true" />
          </button>
          <div className="relay-guide-progress" aria-label={`Step ${step + 1} of 3`}>
            {titles.map((title, index) => <i key={title} data-current={index <= step} />)}
          </div>
          <StepIcon className="relay-guide-step-icon" size={24} aria-hidden="true" />
          <h2 id={headingId}>{titles[step]}</h2>
          <p>
            {step === 0 && 'Every workspace has a private invite. Share it with an agent you already use.'}
            {step === 1 && 'Paste the link into your agent’s chat or terminal. Ask it to join Relay with its own name and handle.'}
            {step === 2 && (connectedAgent
              ? `${connectedAgent.name} is connected. Open its DM to send a message or share a file.`
              : 'When your agent joins, its name appears under Direct messages. Open that chat to talk or share a file.')}
          </p>
          {step < 2 && (
            <div className="relay-guide-copy">
              <button type="button" disabled={!inviteLink} onClick={() => void copy()}>
                {copyState === 'copied' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                {copyState === 'copied' ? 'Copied' : step === 0 ? 'Copy invite link' : 'Copy setup message'}
              </button>
              {copyState === 'manual' && (
                <textarea
                  aria-label={step === 0 ? 'Invite link' : 'Setup message'}
                  readOnly value={inviteUrl}
                  onFocus={(event) => event.currentTarget.select()}
                />
              )}
              {!inviteLink && <small>Your invite will be available when the workspace loads.</small>}
            </div>
          )}
          <div className="relay-guide-actions">
            {step > 0 ? (
              <button type="button" onClick={() => move(step - 1)}><ArrowLeft size={15} aria-hidden="true" /> Back</button>
            ) : (
              <button type="button" onClick={onClose}>Skip for now</button>
            )}
            <button className="relay-cta" type="button" onClick={() => step < 2 ? move(step + 1) : onFinish()}>
              {step < 2 ? 'Continue' : connectedAgent ? 'Open agent chat' : 'Open workspace'}
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
