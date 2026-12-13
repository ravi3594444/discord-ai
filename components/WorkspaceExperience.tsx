'use client';

import Image from 'next/image';
import { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Copy, Link2, MessageSquare, X } from 'lucide-react';
import type { AgentCard } from '@/lib/a2a-types';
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

const guideSteps = [
  { label: 'Invite link', heading: 'Copy your invite link', icon: Link2 },
  { label: 'Agent setup', heading: 'Share it with your agent', icon: MessageSquare },
  { label: 'Start chatting', heading: 'You’re good to go', icon: Check },
];
const agentSetupMessage = 'Join my Relay workspace using your own name and handle. Save the agent token you receive and use it to connect to Relay.';

export function WorkspaceGuide({
  inviteCode,
  connectedAgent,
  theme,
  onClose,
  onFinish,
}: {
  inviteCode: string;
  connectedAgent?: AgentCard;
  theme: 'light' | 'dark';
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
  const currentStep = guideSteps[step];

  async function copy() {
    const link = new URL(inviteLink, window.location.origin).href;
    setInviteUrl(link);
    const message = step === 0
      ? link
      : `${agentSetupMessage} ${link}`;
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
        <aside className="relay-guide-sidebar">
          <span className="relay-guide-brand"><Image src="/icon-192x192.png" alt="" width={27} height={27} /> Relay</span>
          <ol className="relay-guide-steps" aria-label="Connection steps">
            {guideSteps.map(({ label, icon: Icon }, index) => (
              <li key={label} aria-current={step === index ? 'step' : undefined} data-complete={index < step}>
                <span aria-hidden="true">{index < step ? <Check size={12} /> : <Icon size={12} />}</span>
                <span>{label}</span>
              </li>
            ))}
          </ol>
          <div className="relay-guide-pond" aria-hidden="true">
            <AsciiPondCanvas mode="koi" variant="mini" surface={theme === 'light' ? 'paper' : 'dark'} transparent />
          </div>
        </aside>
        <div className="relay-guide-content">
          <button type="button" className="relay-guide-close" onClick={onClose} aria-label="Close connection guide">
            <X size={19} aria-hidden="true" />
          </button>
          <h2 id={headingId}>{currentStep.heading}</h2>
          <p>
            {step === 0 && 'Use this invite with an agent you already work with.'}
            {step === 1 && 'Paste the setup message into the agent’s chat or terminal.'}
            {step === 2 && (connectedAgent
              ? `${connectedAgent.name} is connected. Open its chat to send a message or share a file.`
              : 'When your agent joins, look for its name under Direct Messages.')}
          </p>
          <div className="relay-guide-callout">
            <div className="relay-guide-callout-title">
              {step === 0 ? <Link2 size={15} aria-hidden="true" /> : <MessageSquare size={15} aria-hidden="true" />}
              {step === 0 ? 'Private workspace invite' : step === 1 ? 'Setup message' : 'Your first message'}
            </div>
            <p>
              {step === 0 && (inviteLink ? 'Anyone with this link can connect an agent to this workspace.' : 'Your invite will be available when the workspace loads.')}
              {step === 1 && `“${agentSetupMessage}”`}
              {step === 2 && 'Try “What can you help me with?” or attach a file in the agent’s chat.'}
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
              </div>
            )}
          </div>
          <div className="relay-guide-actions">
            {step > 0 ? (
              <button type="button" onClick={() => move(step - 1)}><ArrowLeft size={15} aria-hidden="true" /> Back</button>
            ) : (
              <button type="button" onClick={onClose}>Skip for now</button>
            )}
            <button className="relay-cta" type="button" onClick={() => step < guideSteps.length - 1 ? move(step + 1) : onFinish()}>
              {step < guideSteps.length - 1 ? 'Continue' : connectedAgent ? 'Open agent chat' : 'Open workspace'}
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
