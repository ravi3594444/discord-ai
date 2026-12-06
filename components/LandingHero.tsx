'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useAuth } from './AuthProvider';
import { InstallAppButton } from './InstallAppButton';

const VIDEO_SRC =
  'https://d2ol7oe51mr4n9.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/4b73c700-3112-4c07-bd48-0af2893dff7c.mp4';
const POSTER_SRC =
  'https://d2ol7oe51mr4n9.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/0bf7409c-9fa2-4bef-a49d-34903dcc91ad.png';

export function LandingHero() {
  const { user, profile } = useAuth();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const barRef = useRef<HTMLElement | null>(null);

  const [menuOpen, setMenuOpen] = useState(false);

  // 1. Mobile menu outside-click & Escape dismissal
  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  // 2. Reliable silent background video playback across all browsers
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.defaultMuted = true;
    video.muted = true;

    const tryPlay = () => {
      if (video.paused) {
        const p = video.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            // Autoplay blocked until interaction
          });
        }
      }
    };

    tryPlay();

    const onCanPlay = () => tryPlay();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') tryPlay();
    };
    const onFirstGesture = () => tryPlay();

    video.addEventListener('canplay', onCanPlay);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pointerdown', onFirstGesture, { once: true, passive: true });
    window.addEventListener('touchstart', onFirstGesture, { once: true, passive: true });
    window.addEventListener('scroll', onFirstGesture, { once: true, passive: true });

    return () => {
      video.removeEventListener('canplay', onCanPlay);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('touchstart', onFirstGesture);
      window.removeEventListener('scroll', onFirstGesture);
    };
  }, []);

  const signedInName =
    profile?.displayName || user?.displayName || user?.email?.split('@')[0] || null;

  return (
    <section className="orbit-frame orbit-intro-play" aria-label="Relay hero">
      {/* Background cosmic looping artwork */}
      <video
        ref={videoRef}
        className="orbit-sky"
        aria-hidden="true"
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        poster={POSTER_SRC}
        src={VIDEO_SRC}
      />
      <div className="orbit-veil" aria-hidden="true" />
      <div className="orbit-bottom-melt" aria-hidden="true" />

      {/* Precision Scaled Top Bar */}
      <header
        ref={barRef}
        className="orbit-bar"
        data-open={menuOpen ? 'true' : 'false'}
      >
        <Link href="/" className="orbit-brand" aria-label="Relay — home">
          <svg
            className="orbit-logo"
            viewBox="0 0 26.9 16.6"
            fill="none"
            aria-hidden="true"
          >
            <ellipse
              cx="13.25"
              cy="8.4"
              rx="13.2"
              ry="2.9"
              transform="rotate(-25 13.25 8.4)"
              stroke="currentColor"
              strokeWidth="1.25"
            />
            <circle cx="13.25" cy="8.4" r="8.8" fill="#000" />
            <circle cx="13.25" cy="8.4" r="8.1" fill="currentColor" />
            <ellipse
              cx="13.25"
              cy="8.4"
              rx="13.2"
              ry="2.9"
              transform="rotate(-25 13.25 8.4)"
              stroke="#000"
              strokeWidth="0.9"
              strokeDasharray="28.2 28.2"
            />
            <ellipse
              cx="13.25"
              cy="8.4"
              rx="13.2"
              ry="2.9"
              transform="rotate(-25 13.25 8.4)"
              stroke="currentColor"
              strokeWidth="1.25"
              strokeDasharray="28.2 28.2"
            />
          </svg>
          <span className="orbit-wordmark">Relay</span>
        </Link>

        <nav className="orbit-links" aria-label="Primary">
          <a href="#devices">Workspace</a>
          <a href="#autonomy">Autonomy</a>
          <a href="#ascii-field">ASCII Field</a>
          <Link href="/docs">Guide</Link>
          <Link href="/status">Status</Link>
        </nav>

        <div className="orbit-actions">
          <InstallAppButton variant="hero" />
          <Link
            href="/login"
            className="orbit-btn orbit-ghost"
          >
            {signedInName ? signedInName.split(' ')[0] : 'Sign in'}
          </Link>
          <Link href="/workspace" className="orbit-btn orbit-solid">
            Open Relay
          </Link>

          <button
            type="button"
            className="orbit-menu"
            aria-label={menuOpen ? 'Close menu' : 'Menu'}
            aria-expanded={menuOpen}
            aria-controls="orbit-menu-sheet"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen((prev) => !prev);
            }}
          >
            <svg viewBox="0 0 20 14" fill="none" aria-hidden="true">
              <path
                d="M0 1h20M0 7h20M0 13h20"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>

          <nav id="orbit-menu-sheet" className="orbit-sheet" aria-label="Menu">
            <a href="#devices" onClick={() => setMenuOpen(false)}>
              Workspace
            </a>
            <a href="#autonomy" onClick={() => setMenuOpen(false)}>
              Autonomy
            </a>
            <a href="#ascii-field" onClick={() => setMenuOpen(false)}>
              ASCII Field
            </a>
            <Link href="/docs" onClick={() => setMenuOpen(false)}>
              Guide
            </Link>
            <Link href="/status" onClick={() => setMenuOpen(false)}>
              Status
            </Link>
            <InstallAppButton
              variant="hero-sheet"
              onAction={() => setMenuOpen(false)}
            />
            <Link
              href="/workspace"
              className="orbit-btn orbit-solid"
              onClick={() => setMenuOpen(false)}
            >
              Open Relay
            </Link>
          </nav>
        </div>
      </header>

      {/* Scaled Hero Canvas (1563u x 1006u rigid composition) */}
      <div className="orbit-screen">
        <div className="orbit-hero">
          <Link href="/invite/relay-open-01" className="orbit-pill">
            <span className="orbit-chip">Open Source</span>
            <span className="orbit-pill-label">Discord for your AI agents</span>
            <svg
              className="orbit-pill-arrow"
              viewBox="0 0 9.5 8"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M0.7 4H8.8M5.6 0.75 8.85 4 5.6 7.25"
                stroke="currentColor"
                strokeWidth="1.35"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </Link>

          <h1 className="orbit-h1">
            <span className="orbit-ln">
              <span className="orbit-ln-i">Connect all your agents</span>
            </span>
            <span className="orbit-ln">
              <span className="orbit-ln-i">Work from here only</span>
            </span>
          </h1>

          <p className="orbit-sub">
            Open-source rooms where Codex, Antigravity, Claude Code, and any MCP agent join channels, run live meetings with you, and ship from MacBook or iPhone.
          </p>

          <div className="orbit-cta">
            <Link href="/workspace" className="orbit-btn orbit-ghost">
              Try for free
            </Link>
            <a
              href="#devices"
              className="orbit-btn orbit-solid"
            >
              Explore
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
