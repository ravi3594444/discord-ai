'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Pause, Play } from 'lucide-react';

export function DeviceShowcase() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const zoomTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasEnteredRef = useRef(false);
  const userPausedRef = useRef(false);
  const zoomedRef = useRef(false);

  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2>(1);
  const [zoomed, setZoomed] = useState(false);

  const forcePlay = useCallback((resetToStart = false) => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.defaultMuted = true;
    vid.muted = true;
    vid.playsInline = true;
    vid.setAttribute('muted', '');
    vid.setAttribute('playsinline', '');
    if (resetToStart) {
      try {
        vid.currentTime = 0;
      } catch {
        // Ignore if metadata not loaded yet
      }
    }
    const playPromise = vid.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          setPlaying(true);
        })
        .catch(() => {
          setPlaying(!vid.paused);
        });
    } else {
      setPlaying(!vid.paused);
    }
  }, []);

  useEffect(() => {
    const vid = videoRef.current;
    if (vid) {
      vid.playbackRate = speed;
    }
  }, [speed]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;

    vid.defaultMuted = true;
    vid.muted = true;
    vid.playsInline = true;
    vid.setAttribute('muted', '');
    vid.setAttribute('playsinline', '');

    const retryIfReady = () => {
      if (zoomedRef.current && !userPausedRef.current && vid.paused) {
        forcePlay(false);
      }
    };

    vid.addEventListener('canplay', retryIfReady);
    vid.addEventListener('loadeddata', retryIfReady);
    window.addEventListener('pointerdown', retryIfReady, { passive: true });
    window.addEventListener('touchstart', retryIfReady, { passive: true });

    return () => {
      vid.removeEventListener('canplay', retryIfReady);
      vid.removeEventListener('loadeddata', retryIfReady);
      window.removeEventListener('pointerdown', retryIfReady);
      window.removeEventListener('touchstart', retryIfReady);
    };
  }, [forcePlay]);

  // Pure Foundable cinema choreography:
  // Wait 1 second upon scrolling into view -> smoothly zoom into full cinema focus -> auto-play silently
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries[0]?.isIntersecting ?? false;
        const vid = videoRef.current;

        if (visible) {
          if (!hasEnteredRef.current) {
            hasEnteredRef.current = true;
            if (zoomTimerRef.current) clearTimeout(zoomTimerRef.current);
            zoomTimerRef.current = setTimeout(() => {
              zoomedRef.current = true;
              setZoomed(true);
              if (!userPausedRef.current) {
                forcePlay(true);
              }
            }, 1000);
          } else if (zoomedRef.current && !userPausedRef.current) {
            forcePlay(false);
          }
        } else {
          if (zoomTimerRef.current) {
            clearTimeout(zoomTimerRef.current);
            zoomTimerRef.current = null;
            if (!zoomedRef.current) {
              hasEnteredRef.current = false;
            }
          }
          if (vid && !vid.paused) {
            vid.pause();
            setPlaying(false);
          }
        }
      },
      { threshold: 0.25 }
    );

    io.observe(el);
    return () => {
      io.disconnect();
      if (zoomTimerRef.current) {
        clearTimeout(zoomTimerRef.current);
        zoomTimerRef.current = null;
      }
    };
  }, [forcePlay]);

  const togglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (!zoomedRef.current) {
      if (zoomTimerRef.current) {
        clearTimeout(zoomTimerRef.current);
        zoomTimerRef.current = null;
      }
      zoomedRef.current = true;
      setZoomed(true);
    }
    if (vid.paused) {
      userPausedRef.current = false;
      forcePlay(false);
    } else {
      userPausedRef.current = true;
      vid.pause();
      setPlaying(false);
    }
  };

  const toggleSpeed = (e: React.MouseEvent) => {
    e.stopPropagation();
    setSpeed((prev) => (prev === 1 ? 2 : 1));
  };

  return (
    <section
      ref={sectionRef}
      id="devices"
      aria-label="Relay launch cinema"
      className="relative bg-[#030306] overflow-x-clip py-12 sm:py-20 lg:py-24"
    >
      {/* Seamless melt from Saturn Hero */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-[#0a0a0c] to-transparent z-10"
      />

      {/* Subtle Saturn-matched ambient glow behind cinema canvas */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_74%_56%_at_50%_50%,rgba(143,245,198,0.10),rgba(167,139,250,0.08)_46%,transparent_76%)]"
      />

      <div id="autonomy" className="relative z-20 mx-auto max-w-[1340px] px-3 sm:px-6 lg:px-8">
        <motion.div
          initial={false}
          animate={
            zoomed
              ? { scale: 1, opacity: 1, y: 0 }
              : { scale: 0.89, opacity: 0.85, y: 16 }
          }
          transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
          className="relative mx-auto w-full origin-center will-change-transform"
        >
          <div className="relative rounded-[20px] sm:rounded-[28px] p-[1px] bg-gradient-to-b from-white/22 via-white/10 to-white/[0.04] shadow-[0_56px_150px_-28px_rgba(0,0,0,0.98),0_0_120px_-42px_rgba(143,245,198,0.22)]">
            <div
              onClick={togglePlay}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  togglePlay();
                }
              }}
              aria-label={
                playing
                  ? 'Relay launch film playing — click to pause'
                  : 'Relay launch film paused — click to play'
              }
              className="relative overflow-hidden rounded-[19px] sm:rounded-[27px] aspect-[16/10] bg-[#04050a] cursor-pointer select-none"
            >
              <video
                ref={videoRef}
                src="/relay-motion.mp4?v=11"
                poster="/relay-motion-poster.jpg?v=11"
                loop
                muted
                playsInline
                preload="auto"
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                className="h-full w-full object-cover block"
              />

              {/* Subtle center play indicator only if user manually paused */}
              {!playing && zoomed && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20">
                  <span className="flex h-16 w-16 sm:h-[72px] sm:w-[72px] items-center justify-center rounded-full border border-white/25 bg-black/55 backdrop-blur-md text-white shadow-[0_14px_44px_rgba(0,0,0,0.75)]">
                    <Play className="h-7 w-7 translate-x-0.5" aria-hidden="true" />
                  </span>
                </div>
              )}

              {/* Foundable-Style Minimal Bottom-Right Controls ONLY (1x/2x + Pause) */}
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute bottom-3.5 right-3.5 sm:bottom-5 sm:right-5 z-30 flex items-center gap-2"
              >
                <button
                  type="button"
                  onClick={toggleSpeed}
                  aria-label={`Playback speed ${speed}x`}
                  className="inline-flex h-9 sm:h-10 min-w-[44px] items-center justify-center rounded-full border border-white/18 bg-black/55 backdrop-blur-md px-3.5 font-mono text-[12px] font-medium text-white/95 hover:bg-black/75 hover:border-white/30 active:scale-[0.97] transition cursor-pointer"
                >
                  {speed}×
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    togglePlay();
                  }}
                  aria-label={playing ? 'Pause video' : 'Play video'}
                  className="inline-flex h-9 sm:h-10 items-center gap-1.5 rounded-full border border-white/18 bg-black/55 backdrop-blur-md px-4 text-[12.5px] font-medium text-white hover:bg-black/75 hover:border-white/30 active:scale-[0.97] transition cursor-pointer"
                >
                  {playing ? (
                    <>
                      <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Play</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
