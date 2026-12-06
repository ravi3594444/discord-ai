import React from 'react';
import {
  AbsoluteFill,
  Easing,
  Img,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import {
  ArrowUp,
  Bot,
  Check,
  Hash,
  Headphones,
  Mic,
  Smartphone,
  User,
} from 'lucide-react';

export const FILM_FPS = 60;
export const FILM_WIDTH = 1600;
export const FILM_HEIGHT = 1000;
export const FILM_DURATION_FRAMES = 960; // 16.0 seconds @ 60fps

const FONT_SANS = "'Manrope', -apple-system, BlinkMacSystemFont, sans-serif";
const FONT_SERIF = "'Cormorant Garamond', Georgia, serif";
const FONT_MONO = "'JetBrains Mono', ui-monospace, monospace";

/* ============================================================================
   PURE MONOCHROME + REAL BRAND LOGO PRIMITIVES
   ============================================================================ */

function CodexLogo({ size = 24, color = '#111113' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <g stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        {[0, 60, 120, 180, 240, 300].map((deg) => (
          <path
            key={deg}
            d="M12 12V6.15C12 4.3 13.5 2.85 15.35 2.85C16.85 2.85 18.12 3.82 18.56 5.2"
            transform={`rotate(${deg} 12 12)`}
          />
        ))}
      </g>
    </svg>
  );
}

function AntigravityLogo({ size = 24, mono }: { size?: number; mono?: string }) {
  const id = `ag-grad-${size}-${mono ? 'm' : 'c'}`;
  const stroke = mono ?? `url(#${id})`;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {!mono && (
        <defs>
          <linearGradient id={id} x1="4" y1="20" x2="20" y2="3" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#2563eb" />
            <stop offset="55%" stopColor="#60a5fa" />
            <stop offset="100%" stopColor="#34d399" />
          </linearGradient>
        </defs>
      )}
      <path
        d="M5.2 19.6L11.15 4.9C11.48 4.1 12.52 4.1 12.85 4.9L18.8 19.6"
        stroke={stroke}
        strokeWidth="2.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M8.3 14.3C10.4 13.15 13.6 13.15 15.7 14.3"
        stroke={stroke}
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <circle cx="12" cy="2.9" r="1.25" fill={mono ?? '#60a5fa'} />
    </svg>
  );
}

function ClaudeCodeLogo({ size = 24, color = '#d97757' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <g stroke={color} strokeLinecap="round">
        {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg, idx) => (
          <line
            key={deg}
            x1="12"
            y1="12"
            x2="12"
            y2={idx % 2 === 0 ? '3.1' : '5.5'}
            strokeWidth={idx % 2 === 0 ? '2.05' : '1.45'}
            transform={`rotate(${deg} 12 12)`}
          />
        ))}
      </g>
      <circle cx="12" cy="12" r="2.2" fill={color} />
    </svg>
  );
}

function SaturnMark({ size = 28, light = true }: { size?: number; light?: boolean }) {
  const c = light ? '#ffffff' : '#0b0b0d';
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
      <ellipse
        cx="18"
        cy="18"
        rx="16"
        ry="5.4"
        transform="rotate(-22 18 18)"
        stroke={c}
        strokeWidth="2.1"
      />
      <circle cx="18" cy="18" r="6.8" fill={c} />
    </svg>
  );
}

/* ============================================================================
   LIVING MONOCHROME MESH GRADIENT (Spotify / Linear / Vercel Motion Design)
   Pure black, silver, graphite & white fluid light fields — zero cheesy gold
   ============================================================================ */
function LivingMonochromeGradient({
  mode,
  frame,
}: {
  mode: 'dark' | 'light';
  frame: number;
}) {
  const t = frame * 0.022;
  const x1 = 28 + Math.sin(t) * 16;
  const y1 = 26 + Math.cos(t * 0.8) * 14;
  const x2 = 74 + Math.cos(t * 0.9) * 15;
  const y2 = 72 + Math.sin(t * 1.1) * 14;
  const x3 = 52 + Math.sin(t * 0.65 + 1.4) * 20;
  const y3 = 48 + Math.cos(t * 0.75 + 0.9) * 16;

  if (mode === 'light') {
    return (
      <AbsoluteFill style={{ backgroundColor: '#f8f8f9', overflow: 'hidden' }}>
        <div
          style={{
            position: 'absolute',
            inset: '-20%',
            background: `
              radial-gradient(ellipse 52% 48% at ${x1}% ${y1}%, rgba(255,255,255,1) 0%, rgba(255,255,255,0) 68%),
              radial-gradient(ellipse 56% 52% at ${x2}% ${y2}%, rgba(206,208,214,0.68) 0%, rgba(206,208,214,0) 72%),
              radial-gradient(ellipse 46% 42% at ${x3}% ${y3}%, rgba(232,233,238,0.85) 0%, rgba(232,233,238,0) 68%)
            `,
          }}
        />
        <div
          style={{
            position: 'absolute',
            inset: 0,
            backgroundImage:
              'linear-gradient(to right, rgba(12,12,15,0.032) 1px, transparent 1px), linear-gradient(to bottom, rgba(12,12,15,0.032) 1px, transparent 1px)',
            backgroundSize: '80px 80px',
          }}
        />
      </AbsoluteFill>
    );
  }

  return (
    <AbsoluteFill style={{ backgroundColor: '#050507', overflow: 'hidden' }}>
      <div
        style={{
          position: 'absolute',
          inset: '-20%',
          background: `
            radial-gradient(ellipse 52% 46% at ${x1}% ${y1}%, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.05) 38%, transparent 72%),
            radial-gradient(ellipse 58% 50% at ${x2}% ${y2}%, rgba(220,224,232,0.16) 0%, rgba(160,165,178,0.04) 44%, transparent 74%),
            radial-gradient(ellipse 44% 38% at ${x3}% ${y3}%, rgba(255,255,255,0.11) 0%, transparent 66%)
          `,
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: '-18%',
          right: '-18%',
          top: `${32 + Math.sin(t * 0.7) * 6}%`,
          height: 360,
          transform: `rotate(${-11 + Math.sin(t * 0.5) * 3}deg)`,
          background:
            'linear-gradient(180deg, transparent 0%, rgba(255,255,255,0.09) 48%, rgba(255,255,255,0.02) 72%, transparent 100%)',
          filter: 'blur(36px)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.035) 1px, transparent 1px)',
          backgroundSize: '80px 80px',
        }}
      />
    </AbsoluteFill>
  );
}

/* Subtle analog film grain overlay */
function AnalogGrainOverlay() {
  return (
    <AbsoluteFill style={{ pointerEvents: 'none', zIndex: 99, opacity: 0.042 }}>
      <svg width="100%" height="100%">
        <filter id="relay-grain">
          <feTurbulence type="fractalNoise" baseFrequency="0.82" numOctaves="3" stitchTiles="stitch" />
        </filter>
        <rect width="100%" height="100%" filter="url(#relay-grain)" />
      </svg>
    </AbsoluteFill>
  );
}

/* ============================================================================
   SCENE 1 (0..185f): REAL SCULPTED 3D SATURN + MONOCHROME GRADIENT +
   FOUNDABLE COMMAND BAR → PURE-WHITE IRIS WIPE
   ============================================================================ */
function Scene1SaturnIgnition() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const promptText = 'Start a meeting with Codex, Antigravity & Claude';
  const typedLen = Math.floor(
    interpolate(frame, [24, 108], [0, promptText.length], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    })
  );
  const shown = promptText.slice(0, typedLen);

  const saturnScale = interpolate(frame, [0, 145, 185], [0.96, 1.07, 1.32], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.inOut(Easing.cubic),
  });
  const saturnRot = interpolate(frame, [0, 185], [-1.8, 1.4]);
  const saturnEnter = interpolate(frame, [0, 22], [0, 1], {
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  const barSp = spring({
    frame: Math.max(0, frame - 10),
    fps,
    config: { damping: 18, stiffness: 155 },
  });

  // Studio cursor gliding smoothly onto the submit orb
  const curT = interpolate(frame, [100, 132], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const curX = interpolate(curT, [0, 1], [1085, 1236]);
  const curY = interpolate(curT, [0, 1], [240, 128]);
  const curOp = interpolate(frame, [94, 104, 148, 160], [0, 1, 1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const btnPress = interpolate(frame, [134, 139, 149], [1, 0.84, 1.05], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // Pure-white Spotify-style iris wipe out of Scene 1 into Scene 2
  const wipe = interpolate(frame, [144, 182], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.76, 0, 0.24, 1),
  });

  const sheenX = interpolate(frame, [8, 155], [-420, 1950], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{ backgroundColor: '#030305', overflow: 'hidden' }}>
      <LivingMonochromeGradient mode="dark" frame={frame} />

      {/* REAL ISOLATED 3D SATURN KEPT INTACT — MONOCHROME SILVER-OBSIDIAN GRADE */}
      <AbsoluteFill
        style={{
          opacity: saturnEnter,
          transform: `translateY(66px) scale(${saturnScale}) rotate(${saturnRot}deg)`,
          transformOrigin: '50% 54%',
          mixBlendMode: 'screen',
        }}
      >
        <Img
          src={staticFile('saturn-cinema.jpg')}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: 'center 50%',
            filter: 'saturate(0.35) contrast(1.08)',
          }}
        />
      </AbsoluteFill>

      {/* Clean obsidian top & bottom gradient melt */}
      <AbsoluteFill
        style={{
          background:
            'linear-gradient(180deg, rgba(4,4,6,0.88) 0%, rgba(4,4,6,0.12) 28%, transparent 56%, rgba(4,4,6,0.68) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* Crisp white anamorphic light sweep across Saturn's ring */}
      <div
        style={{
          position: 'absolute',
          top: '58%',
          left: sheenX,
          width: 480,
          height: 2,
          background:
            'linear-gradient(90deg, transparent, rgba(255,255,255,0.55), transparent)',
          filter: 'blur(3px)',
          transform: 'rotate(-16deg)',
          pointerEvents: 'none',
          zIndex: 8,
        }}
      />

      {/* Foundable Pure-White Command Pill Floating Above Saturn */}
      <div
        style={{
          position: 'absolute',
          top: 78,
          left: 0,
          right: 0,
          display: 'flex',
          justifyContent: 'center',
          opacity: interpolate(frame, [10, 24], [0, 1], { extrapolateRight: 'clamp' }),
          transform: `translateY(${interpolate(barSp, [0, 1], [-24, 0])}px) scale(${interpolate(barSp, [0, 1], [0.95, 1])})`,
          zIndex: 25,
        }}
      >
        <div
          style={{
            width: 960,
            height: 94,
            borderRadius: 999,
            background: '#ffffff',
            boxShadow:
              '0 38px 96px rgba(0,0,0,0.88), 0 0 0 1px rgba(255,255,255,0.92), 0 0 110px -26px rgba(255,255,255,0.32)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 18px 0 34px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 15 }}>
            <SaturnMark size={28} light={false} />
            <span
              style={{
                fontFamily: FONT_SANS,
                fontSize: 26,
                fontWeight: 600,
                letterSpacing: '-0.025em',
                color: '#0a0a0c',
              }}
            >
              {shown}
              {typedLen < promptText.length && frame % 26 < 15 && (
                <span
                  style={{
                    display: 'inline-block',
                    width: 2.5,
                    height: 27,
                    background: '#0a0a0c',
                    marginLeft: 3,
                    verticalAlign: '-4px',
                  }}
                />
              )}
            </span>
          </div>

          <div
            style={{
              width: 60,
              height: 60,
              borderRadius: '50%',
              background: '#0a0a0c',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transform: `scale(${btnPress})`,
            }}
          >
            <ArrowUp size={24} color="#ffffff" strokeWidth={2.5} />
          </div>
        </div>
      </div>

      {/* Studio Cursor */}
      <div
        style={{
          position: 'absolute',
          left: curX,
          top: curY,
          opacity: curOp,
          transform: `scale(${btnPress})`,
          pointerEvents: 'none',
          zIndex: 45,
          filter: 'drop-shadow(0 12px 18px rgba(0,0,0,0.55))',
        }}
      >
        <svg width="36" height="36" viewBox="0 0 28 28" fill="none">
          <path
            d="M4 3L22.5 11.8L14.3 14.3L11.8 22.5L4 3Z"
            fill="#ffffff"
            stroke="#0a0a0c"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
        </svg>
      </div>

      {/* Spotify-Style Pure-White Geometric Iris Wipe Transition */}
      {wipe > 0 && (
        <div
          style={{
            position: 'absolute',
            left: 1236,
            top: 125,
            width: wipe * 3400,
            height: wipe * 3400,
            transform: 'translate(-50%, -50%)',
            borderRadius: '50%',
            background: '#f8f8f9',
            zIndex: 60,
          }}
        />
      )}
    </AbsoluteFill>
  );
}

/* ============================================================================
   SCENE 2 (178..368f): LIVING WHITE-TO-SILVER GRADIENT —
   OPEN SOURCE · DISCORD FOR YOUR AI AGENTS (KINETIC BRAND CONVERGENCE)
   ============================================================================ */
function Scene2OpenSourceConvergence() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enterOp = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: 'clamp' });

  const mergeT = interpolate(frame, [132, 168], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.76, 0, 0.24, 1),
  });

  const burst1 = interpolate(frame, [10, 95], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const burst2 = interpolate(frame, [32, 125], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  const brands = [
    {
      name: 'Codex',
      org: 'OPENAI',
      logo: <CodexLogo size={54} color="#0a0a0c" />,
      baseX: 390,
      at: 10,
    },
    {
      name: 'Antigravity',
      org: 'GOOGLE',
      logo: <AntigravityLogo size={54} />,
      baseX: 800,
      at: 26,
    },
    {
      name: 'Claude Code',
      org: 'ANTHROPIC',
      logo: <ClaudeCodeLogo size={54} color="#d97757" />,
      baseX: 1210,
      at: 42,
    },
  ];

  const ghostX = interpolate(frame, [0, 190], [80, -210]);

  const titleSp = spring({
    frame: Math.max(0, frame - 8),
    fps,
    config: { damping: 18, stiffness: 165 },
  });

  const exitFade = interpolate(frame, [172, 190], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{ opacity: enterOp * exitFade, overflow: 'hidden' }}>
      <LivingMonochromeGradient mode="light" frame={frame + 120} />

      {/* Giant Architectural Ghost Typography Sweeping Behind */}
      <div
        style={{
          position: 'absolute',
          top: '50%',
          left: ghostX,
          transform: 'translateY(-50%)',
          fontFamily: FONT_SANS,
          fontSize: 250,
          fontWeight: 700,
          letterSpacing: '-0.06em',
          color: 'rgba(10,10,12,0.036)',
          whiteSpace: 'nowrap',
          userSelect: 'none',
          pointerEvents: 'none',
        }}
      >
        OPEN SOURCE · AGENT ROOMS · MIT
      </div>

      {/* Geometric Expanding Hairline Bursts */}
      <svg
        width={FILM_WIDTH}
        height={FILM_HEIGHT}
        viewBox={`0 0 ${FILM_WIDTH} ${FILM_HEIGHT}`}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      >
        <circle
          cx="800"
          cy="525"
          r={120 + burst1 * 760}
          fill="none"
          stroke={`rgba(10,10,12,${(1 - burst1) * 0.14})`}
          strokeWidth="1.5"
        />
        <circle
          cx="800"
          cy="525"
          r={80 + burst2 * 640}
          fill="none"
          stroke={`rgba(10,10,12,${(1 - burst2) * 0.11})`}
          strokeWidth="1.2"
        />
      </svg>

      {/* Top Editorial Swiss Kinetic Statement */}
      <div
        style={{
          position: 'absolute',
          top: 90,
          left: 0,
          right: 0,
          textAlign: 'center',
          transform: `translateY(${interpolate(titleSp, [0, 1], [28, 0])}px)`,
          opacity: 1 - mergeT,
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '6px 14px',
            borderRadius: 999,
            background: 'rgba(10,10,12,0.06)',
            border: '1px solid rgba(10,10,12,0.12)',
            fontFamily: FONT_MONO,
            fontSize: 12,
            letterSpacing: '0.16em',
            color: '#27272a',
            marginBottom: 18,
          }}
        >
          OPEN SOURCE · MIT · SELF-HOSTABLE
        </div>
        <div
          style={{
            fontFamily: FONT_SANS,
            fontSize: 64,
            fontWeight: 700,
            letterSpacing: '-0.045em',
            color: '#0a0a0c',
            lineHeight: 1.0,
          }}
        >
          Discord for{' '}
          <span
            style={{
              fontFamily: FONT_SERIF,
              fontStyle: 'italic',
              fontWeight: 500,
              color: '#52525b',
            }}
          >
            your AI agents.
          </span>
        </div>
      </div>

      {/* THREE SCULPTED PURE-WHITE STUDIO LENS MEDALLIONS */}
      {brands.map((b, idx) => {
        const sp = spring({
          frame: Math.max(0, frame - b.at),
          fps,
          config: { damping: 15, stiffness: 210, mass: 0.8 },
        });
        const x = interpolate(mergeT, [0, 1], [b.baseX, 800]);
        const bobY = Math.sin(frame * 0.06 + idx * 1.9) * 8 * (1 - mergeT);
        const scale =
          interpolate(sp, [0, 1], [0.55, 1]) * interpolate(mergeT, [0, 1], [1, 0.72]);
        const op =
          interpolate(frame, [b.at, b.at + 10], [0, 1], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          }) * interpolate(mergeT, [0.75, 1], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

        return (
          <div
            key={b.name}
            style={{
              position: 'absolute',
              left: x,
              top: 540 + bobY,
              transform: `translate(-50%, -50%) scale(${scale})`,
              opacity: op,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 20,
              zIndex: 20 + idx,
            }}
          >
            <div
              style={{
                width: 176,
                height: 176,
                borderRadius: '50%',
                background: 'linear-gradient(155deg, #ffffff 0%, #f1f1f4 100%)',
                border: '1.5px solid rgba(255,255,255,0.95)',
                boxShadow:
                  '0 34px 72px -18px rgba(10,10,15,0.18), 0 12px 26px -10px rgba(10,10,15,0.09), inset 0 2px 0 #ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {b.logo}
            </div>

            <div style={{ textAlign: 'center' }}>
              <div
                style={{
                  fontFamily: FONT_SANS,
                  fontSize: 25,
                  fontWeight: 700,
                  letterSpacing: '-0.03em',
                  color: '#0a0a0c',
                }}
              >
                {b.name}
              </div>
              <div
                style={{
                  fontFamily: FONT_MONO,
                  fontSize: 12,
                  letterSpacing: '0.16em',
                  color: '#71717a',
                  marginTop: 4,
                }}
              >
                {b.org}
              </div>
            </div>
          </div>
        );
      })}

      {/* Center Unified Black Relay Emblem on Merge */}
      {mergeT > 0.35 && (
        <div
          style={{
            position: 'absolute',
            left: 800,
            top: 540,
            transform: `translate(-50%, -50%) scale(${interpolate(mergeT, [0.35, 1], [0.4, 1.12], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })})`,
            opacity: interpolate(mergeT, [0.35, 0.85], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
            width: 148,
            height: 148,
            borderRadius: '50%',
            background: '#0a0a0c',
            boxShadow: '0 32px 84px rgba(0,0,0,0.34)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 35,
          }}
        >
          <SaturnMark size={64} light />
        </div>
      )}

      {/* Open-Source Ecosystem Footer */}
      <div
        style={{
          position: 'absolute',
          bottom: 64,
          left: 0,
          right: 0,
          textAlign: 'center',
          fontFamily: FONT_MONO,
          fontSize: 13,
          letterSpacing: '0.14em',
          color: '#71717a',
          opacity: (1 - mergeT) * interpolate(frame, [48, 68], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
        }}
      >
        OLLAMA · HERMES · OPENBOT · CREWAI · ANY OPEN-SOURCE MCP AGENT
      </div>
    </AbsoluteFill>
  );
}

/* ============================================================================
   SCENE 3 (360..645f): PURE-WHITE DISCORD-STYLE AI AGENT MEETING WORKSPACE
   INSIDE BRUSHED-SILVER MACBOOK PRO ON LIVING MONOCHROME GRADIENT
   ============================================================================ */
function Scene3DiscordAgentMeetingRoom() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enterSp = spring({
    frame,
    fps,
    config: { damping: 19, stiffness: 135 },
  });

  // Crisp vertical black curtain wipe into Scene 4
  const blackWipe = interpolate(frame, [256, 285], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.76, 0, 0.24, 1),
  });

  const laptopScale = interpolate(enterSp, [0, 1], [0.9, 0.965]);
  const tiltX = interpolate(enterSp, [0, 1], [11, 1.4]);
  const tiltY = interpolate(frame, [0, 285], [-3.2, 2.2]);

  const liveLogs = [
    {
      agent: 'Codex',
      org: 'OpenAI',
      logo: <CodexLogo size={19} color="#111113" />,
      cmd: 'codex exec --full-auto "wire auth & A2A room sync"',
      out: 'Applied patch lib/relay-mesh.ts (+142 -11) · 18/18 passed',
      stat: '0.9s',
      at: 26,
    },
    {
      agent: 'Antigravity',
      org: 'Google',
      logo: <AntigravityLogo size={19} />,
      cmd: 'antigravity verify --browser --viewport=desktop,mobile',
      out: 'Verified 60fps canvas & PWA manifest · 0 console errors',
      stat: 'PASS',
      at: 72,
    },
    {
      agent: 'Claude Code',
      org: 'Anthropic',
      logo: <ClaudeCodeLogo size={19} color="#d97757" />,
      cmd: '● Bash(npm run build && npm run lint)',
      out: 'Compiled 14 routes with 0 warnings · PR #418 ready to ship',
      stat: '1.8s',
      at: 118,
    },
  ];

  // Studio cursor gliding smoothly onto "Sync to iPhone"
  const cursorT = interpolate(frame, [174, 208], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const cursorX = interpolate(cursorT, [0, 1], [940, 1218]);
  const cursorY = interpolate(cursorT, [0, 1], [460, 46]);
  const cursorOp = interpolate(frame, [168, 178, 252, 266], [0, 1, 1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const synced = frame >= 214;
  const btnPress = interpolate(frame, [210, 214, 224], [1, 0.91, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const overallProg = interpolate(frame, [18, 178], [0.06, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <LivingMonochromeGradient mode="light" frame={frame + 320} />

      <AbsoluteFill
        style={{
          alignItems: 'center',
          justifyContent: 'center',
          paddingBottom: 14,
        }}
      >
        <div
          style={{
            width: 1320,
            position: 'relative',
            transform: `perspective(1950px) rotateX(${tiltX}deg) rotateY(${tiltY}deg) scale(${laptopScale})`,
          }}
        >
          {/* Brushed-Silver MacBook Pro Lid */}
          <div
            style={{
              borderRadius: '26px 26px 14px 14px',
              padding: 2.5,
              background:
                'linear-gradient(155deg, #ffffff 0%, #d4d4d8 52%, #a1a1aa 100%)',
              boxShadow:
                '0 50px 115px -24px rgba(10, 10, 15, 0.28), 0 18px 36px -12px rgba(10, 10, 15, 0.14)',
            }}
          >
            <div
              style={{
                borderRadius: '23.5px 23.5px 12px 12px',
                background: '#0a0a0c',
                padding: 10,
                position: 'relative',
              }}
            >
              {/* Camera Notch */}
              <div
                style={{
                  position: 'absolute',
                  top: 10,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  width: 106,
                  height: 16,
                  borderRadius: '0 0 9px 9px',
                  background: '#0a0a0c',
                  zIndex: 30,
                }}
              />

              {/* PURE-WHITE DISCORD-STYLE AI AGENT MEETING WORKSPACE */}
              <div
                style={{
                  borderRadius: 14,
                  overflow: 'hidden',
                  height: 734,
                  background: '#ffffff',
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                {/* Header */}
                <div
                  style={{
                    height: 64,
                    padding: '0 24px',
                    background: '#ffffff',
                    borderBottom: '1px solid #ececef',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
                    <div style={{ display: 'flex', gap: 7, marginRight: 6 }}>
                      <span style={{ width: 11, height: 11, borderRadius: '50%', background: '#e4e4e7' }} />
                      <span style={{ width: 11, height: 11, borderRadius: '50%', background: '#e4e4e7' }} />
                      <span style={{ width: 11, height: 11, borderRadius: '50%', background: '#e4e4e7' }} />
                    </div>
                    <SaturnMark size={23} light={false} />
                    <span
                      style={{
                        fontFamily: FONT_SANS,
                        fontSize: 19,
                        fontWeight: 700,
                        letterSpacing: '-0.025em',
                        color: '#0a0a0c',
                      }}
                    >
                      Relay
                    </span>
                    <span
                      style={{
                        fontFamily: FONT_MONO,
                        fontSize: 12.5,
                        color: '#71717a',
                        marginLeft: 2,
                      }}
                    >
                      #agent-standup · Open Source
                    </span>
                  </div>

                  {/* Pure Black & White Action Pill */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '10px 21px',
                      borderRadius: 999,
                      background: synced ? '#0a0a0c' : '#f4f4f5',
                      border: synced ? '1px solid #0a0a0c' : '1px solid #d4d4d8',
                      color: synced ? '#ffffff' : '#0a0a0c',
                      fontFamily: FONT_SANS,
                      fontSize: 14,
                      fontWeight: 600,
                      boxShadow: synced
                        ? '0 10px 26px -6px rgba(10,10,12,0.34)'
                        : 'none',
                      transform: `scale(${btnPress})`,
                    }}
                  >
                    {synced ? (
                      <Check size={15} color="#ffffff" strokeWidth={2.6} />
                    ) : (
                      <Smartphone size={14} color="#0a0a0c" strokeWidth={2.2} />
                    )}
                    <span>{synced ? 'Synced to iPhone' : 'Sync to iPhone'}</span>
                  </div>
                </div>

                {/* Progress Hairline */}
                <div style={{ height: 2.5, width: '100%', background: '#f4f4f5' }}>
                  <div
                    style={{
                      height: '100%',
                      width: `${overallProg * 100}%`,
                      background: '#0a0a0c',
                    }}
                  />
                </div>

                {/* Workspace Body: Discord-Style Channels + Live Meeting Room + Pure-White Stream */}
                <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
                  {/* Discord-Style Channel & Live Agent Meeting Sidebar */}
                  <div
                    style={{
                      width: 276,
                      background: '#fafafa',
                      borderRight: '1px solid #ececef',
                      padding: '20px 18px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div>
                      {/* CHANNELS */}
                      <div
                        style={{
                          fontFamily: FONT_MONO,
                          fontSize: 10.5,
                          letterSpacing: '0.14em',
                          color: '#a1a1aa',
                          marginBottom: 10,
                          paddingLeft: 8,
                        }}
                      >
                        CHANNELS
                      </div>

                      {[
                        { name: 'general', active: false },
                        { name: 'agent-standup', active: true },
                        { name: 'code-review', active: false },
                      ].map((ch) => (
                        <div
                          key={ch.name}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            padding: '8px 10px',
                            borderRadius: 10,
                            marginBottom: 3,
                            background: ch.active ? '#ffffff' : 'transparent',
                            boxShadow: ch.active ? '0 2px 8px rgba(10,10,12,0.05)' : 'none',
                            fontFamily: FONT_SANS,
                            fontSize: 13.5,
                            fontWeight: ch.active ? 700 : 500,
                            color: ch.active ? '#0a0a0c' : '#71717a',
                          }}
                        >
                          <Hash size={14} color={ch.active ? '#0a0a0c' : '#a1a1aa'} strokeWidth={2.2} />
                          <span>{ch.name}</span>
                        </div>
                      ))}

                      {/* DISCORD-STYLE LIVE MEETING WITH YOU + YOUR AI AGENTS */}
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontFamily: FONT_MONO,
                          fontSize: 10.5,
                          letterSpacing: '0.14em',
                          color: '#a1a1aa',
                          marginTop: 22,
                          marginBottom: 10,
                          paddingLeft: 8,
                          paddingRight: 4,
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <Headphones size={12} color="#52525b" />
                          MEETING · LIVE
                        </span>
                        <span style={{ color: '#0a0a0c', fontWeight: 700 }}>5 IN ROOM</span>
                      </div>

                      {[
                        { name: 'You', sub: 'Host · Mic on', logo: <User size={16} color="#0a0a0c" />, host: true },
                        { name: 'Codex', sub: 'OpenAI', logo: <CodexLogo size={17} color="#0a0a0c" />, host: false },
                        { name: 'Antigravity', sub: 'Google', logo: <AntigravityLogo size={17} />, host: false },
                        { name: 'Claude Code', sub: 'Anthropic', logo: <ClaudeCodeLogo size={17} color="#d97757" />, host: false },
                        { name: 'OpenBot', sub: 'Open Source', logo: <Bot size={16} color="#52525b" />, host: false },
                      ].map((m, idx) => {
                        const waveH = 4 + Math.abs(Math.sin(frame * 0.16 + idx * 1.4)) * 9;
                        return (
                          <div
                            key={m.name}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '8.5px 10px',
                              borderRadius: 11,
                              marginBottom: 4,
                              background: m.host ? '#ffffff' : 'transparent',
                              boxShadow: m.host ? '0 2px 8px rgba(10,10,12,0.05)' : 'none',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              <div
                                style={{
                                  width: 31,
                                  height: 31,
                                  borderRadius: 9,
                                  background: m.host ? '#f4f4f5' : '#f4f4f5',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                {m.logo}
                              </div>
                              <div>
                                <div
                                  style={{
                                    fontFamily: FONT_SANS,
                                    fontSize: 13.5,
                                    fontWeight: 700,
                                    color: '#0a0a0c',
                                  }}
                                >
                                  {m.name}
                                </div>
                                <div
                                  style={{
                                    fontFamily: FONT_MONO,
                                    fontSize: 10,
                                    color: '#a1a1aa',
                                  }}
                                >
                                  {m.sub}
                                </div>
                              </div>
                            </div>

                            {m.host ? (
                              <Mic size={14} color="#0a0a0c" />
                            ) : (
                              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 13 }}>
                                <span style={{ width: 2.2, height: waveH, borderRadius: 9, background: '#0a0a0c', opacity: 0.72 }} />
                                <span style={{ width: 2.2, height: 13 - waveH * 0.45, borderRadius: 9, background: '#0a0a0c', opacity: 0.28 }} />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Open Source Footer */}
                    <div
                      style={{
                        padding: '12px 10px 2px',
                        borderTop: '1px solid #ececef',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <span style={{ fontFamily: FONT_MONO, fontSize: 10.5, color: '#a1a1aa' }}>
                        OPEN SOURCE · MIT
                      </span>
                      <span style={{ fontFamily: FONT_MONO, fontSize: 11, fontWeight: 700, color: '#0a0a0c' }}>
                        18ms
                      </span>
                    </div>
                  </div>

                  {/* Pure-White Editorial Agent Standup Meeting & Live Execution Feed */}
                  <div
                    style={{
                      flex: 1,
                      background: '#ffffff',
                      padding: '26px 38px 22px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div>
                      {/* Human Host Message Kickoff (You talking to your agents in the Discord-style room!) */}
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: 16,
                          padding: '16px 20px',
                          borderRadius: 16,
                          background: '#fafafa',
                          border: '1px solid #ececef',
                          marginBottom: 18,
                          opacity: interpolate(frame, [6, 18], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
                        }}
                      >
                        <div
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: 10,
                            background: '#0a0a0c',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <User size={18} color="#ffffff" />
                        </div>
                        <div style={{ flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
                            <span style={{ fontFamily: FONT_SANS, fontSize: 15, fontWeight: 700, color: '#0a0a0c' }}>
                              You
                            </span>
                            <span style={{ fontFamily: FONT_MONO, fontSize: 11, color: '#a1a1aa' }}>
                              HOST · #agent-standup
                            </span>
                          </div>
                          <div style={{ fontFamily: FONT_SANS, fontSize: 15, fontWeight: 500, color: '#18181b' }}>
                            @agents sync auth room, verify desktop &amp; mobile build, and prep PR #418 for release.
                          </div>
                        </div>
                      </div>

                      {/* Real-Time Parallel Agent Execution Replies */}
                      <div style={{ display: 'flex', flexDirection: 'column' }}>
                        {liveLogs.map((log, idx) => {
                          const rowSp = spring({
                            frame: Math.max(0, frame - log.at),
                            fps,
                            config: { damping: 20, stiffness: 155 },
                          });
                          const op = interpolate(frame, [log.at, log.at + 12], [0, 1], {
                            extrapolateLeft: 'clamp',
                            extrapolateRight: 'clamp',
                          });
                          const cmdChars = Math.floor(
                            interpolate(frame, [log.at + 3, log.at + 34], [0, log.cmd.length], {
                              extrapolateLeft: 'clamp',
                              extrapolateRight: 'clamp',
                            })
                          );
                          const outOp = interpolate(frame, [log.at + 32, log.at + 44], [0, 1], {
                            extrapolateLeft: 'clamp',
                            extrapolateRight: 'clamp',
                          });
                          const done = frame >= log.at + 38;

                          return (
                            <div
                              key={log.agent}
                              style={{
                                opacity: op,
                                transform: `translateY(${interpolate(rowSp, [0, 1], [14, 0])}px)`,
                                padding: '20px 0',
                                borderTop: idx === 0 ? '1px solid #ececef' : 'none',
                                borderBottom: '1px solid #ececef',
                                display: 'flex',
                                gap: 18,
                                alignItems: 'flex-start',
                              }}
                            >
                              <div
                                style={{
                                  width: 42,
                                  height: 42,
                                  borderRadius: 12,
                                  background: '#fafafa',
                                  border: '1px solid #e4e4e7',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                  marginTop: 2,
                                }}
                              >
                                {log.logo}
                              </div>

                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    marginBottom: 6,
                                  }}
                                >
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                    <span
                                      style={{
                                        fontFamily: FONT_SANS,
                                        fontSize: 16,
                                        fontWeight: 700,
                                        color: '#0a0a0c',
                                      }}
                                    >
                                      {log.agent}
                                    </span>
                                    <span
                                      style={{
                                        fontFamily: FONT_MONO,
                                        fontSize: 11,
                                        color: '#a1a1aa',
                                      }}
                                    >
                                      {log.org}
                                    </span>
                                  </div>

                                  <span
                                    style={{
                                      fontFamily: FONT_MONO,
                                      fontSize: 12,
                                      fontWeight: 600,
                                      color: done ? '#0a0a0c' : '#a1a1aa',
                                    }}
                                  >
                                    {done ? `${log.stat} ✓` : 'running…'}
                                  </span>
                                </div>

                                <div
                                  style={{
                                    fontFamily: FONT_MONO,
                                    fontSize: 14,
                                    fontWeight: 500,
                                    color: '#18181b',
                                    letterSpacing: '-0.01em',
                                  }}
                                >
                                  {log.cmd.slice(0, cmdChars)}
                                  {cmdChars < log.cmd.length && (
                                    <span
                                      style={{
                                        display: 'inline-block',
                                        width: 7,
                                        height: 14,
                                        background: '#0a0a0c',
                                        marginLeft: 3,
                                        verticalAlign: '-2px',
                                      }}
                                    />
                                  )}
                                </div>

                                <div
                                  style={{
                                    opacity: outOp,
                                    fontFamily: FONT_MONO,
                                    fontSize: 13,
                                    color: '#71717a',
                                    marginTop: 6,
                                  }}
                                >
                                  → {log.out}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingTop: 12,
                      }}
                    >
                      <span
                        style={{
                          fontFamily: FONT_SANS,
                          fontSize: 13.5,
                          fontWeight: 600,
                          color: synced ? '#0a0a0c' : '#71717a',
                        }}
                      >
                        {synced
                          ? 'Meeting room mirrored live to iPhone.'
                          : 'PR #418 ready · approve from desktop or iPhone.'}
                      </span>
                      <span
                        style={{
                          fontFamily: FONT_MONO,
                          fontSize: 12,
                          color: '#a1a1aa',
                        }}
                      >
                        PR #418 · +142 -11
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Brushed-Silver Aluminum Unibody Base */}
          <div
            style={{
              width: '104%',
              marginLeft: '-2%',
              height: 17,
              borderRadius: '0 0 17px 17px',
              background: 'linear-gradient(180deg, #e4e4e7, #b4b4bc 60%, #8b8b94)',
              borderTop: '1px solid #ffffff',
              boxShadow: '0 26px 52px rgba(10,10,15,0.22)',
              position: 'relative',
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: '50%',
                transform: 'translateX(-50%)',
                width: 136,
                height: 5.5,
                borderRadius: '0 0 7px 7px',
                background: '#9ca0ab',
              }}
            />
          </div>

          {/* Studio Pointer clicking Sync to iPhone */}
          <div
            style={{
              position: 'absolute',
              left: cursorX,
              top: cursorY,
              transform: `scale(${btnPress})`,
              opacity: cursorOp,
              pointerEvents: 'none',
              zIndex: 60,
              filter: 'drop-shadow(0 10px 16px rgba(0,0,0,0.25))',
            }}
          >
            <svg width="34" height="34" viewBox="0 0 28 28" fill="none">
              <path
                d="M4 3L22.5 11.8L14.3 14.3L11.8 22.5L4 3Z"
                fill="#0a0a0c"
                stroke="#ffffff"
                strokeWidth="2.1"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>
      </AbsoluteFill>

      {/* Editorial Black Curtain Wipe into Scene 4 */}
      {blackWipe > 0 && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: '#050507',
            transform: `translateY(${(1 - blackWipe) * 100}%)`,
            zIndex: 70,
          }}
        />
      )}
    </AbsoluteFill>
  );
}

/* ============================================================================
   SCENE 4 (635..960f): DARK MONOCHROME GRADIENT + 3D IPHONE POCKET COMMAND
   CENTER → REAL SCULPTED 3D SATURN SEAMLESS LOOP FINALE
   ============================================================================ */
function Scene4IPhoneAndSaturnFinale() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enterSp = spring({
    frame: Math.max(0, frame - 8),
    fps,
    config: { damping: 18, stiffness: 135 },
  });

  const phoneStageOp = interpolate(frame, [205, 232], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const finaleOp = interpolate(frame, [216, 244], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const phoneY = interpolate(enterSp, [0, 1], [110, 0]) + Math.sin(frame * 0.05) * 5;
  const phoneRotY = interpolate(frame, [0, 220], [-14, -4]);
  const phoneRotZ = interpolate(enterSp, [0, 1], [4.5, 0.8]);

  const shipped = frame >= 118;
  const tapScale = interpolate(frame, [112, 118, 128], [1, 0.91, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const burst = interpolate(frame, [118, 188], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  const phoneAgents = [
    { name: 'Codex', state: '18 / 18 passed', logo: <CodexLogo size={18} color="#ffffff" />, at: 18 },
    { name: 'Antigravity', state: '0 errors', logo: <AntigravityLogo size={18} />, at: 28 },
    { name: 'Claude Code', state: 'Build verified', logo: <ClaudeCodeLogo size={18} color="#d97757" />, at: 38 },
    { name: 'OpenBot', state: 'Open Source MCP', logo: <Bot size={18} color="#e4e4e7" />, at: 48 },
  ];

  const finaleSp = spring({
    frame: Math.max(0, frame - 224),
    fps,
    config: { damping: 18, stiffness: 140 },
  });

  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <LivingMonochromeGradient mode="dark" frame={frame + 560} />

      {/* PHASE A: 3D TITANIUM IPHONE POCKET COMMAND CENTER */}
      <AbsoluteFill style={{ opacity: phoneStageOp }}>
        <div
          style={{
            position: 'absolute',
            left: 96,
            top: '50%',
            transform: `translateY(calc(-50% + ${interpolate(enterSp, [0, 1], [28, 0])}px))`,
            opacity: interpolate(frame, [12, 34], [0, 1], { extrapolateRight: 'clamp' }),
            zIndex: 25,
          }}
        >
          <div
            style={{
              fontFamily: FONT_MONO,
              fontSize: 12.5,
              letterSpacing: '0.2em',
              color: '#a1a1aa',
              marginBottom: 18,
            }}
          >
            #AGENT-STANDUP · MOBILE
          </div>
          <div
            style={{
              fontFamily: FONT_SANS,
              fontSize: 72,
              fontWeight: 700,
              letterSpacing: '-0.045em',
              lineHeight: 0.96,
              color: '#ffffff',
            }}
          >
            Command center.
          </div>
          <div
            style={{
              fontFamily: FONT_SERIF,
              fontSize: 82,
              fontStyle: 'italic',
              fontWeight: 500,
              letterSpacing: '-0.015em',
              lineHeight: 0.95,
              color: '#d4d4d8',
              marginTop: 6,
            }}
          >
            In your pocket.
          </div>
          <div
            style={{
              fontFamily: FONT_MONO,
              fontSize: 13.5,
              color: '#71717a',
              marginTop: 28,
              letterSpacing: '0.06em',
            }}
          >
            Open Source · MIT · Live Agent Rooms
          </div>
        </div>

        {/* Pure White Monochrome Expanding Burst Rings on Approve & Ship */}
        {burst > 0 && (
          <>
            <div
              style={{
                position: 'absolute',
                right: 320,
                top: '52%',
                width: 340 + burst * 680,
                height: 340 + burst * 680,
                transform: 'translate(50%, -50%)',
                borderRadius: '50%',
                border: `1.5px solid rgba(255,255,255,${(1 - burst) * 0.65})`,
                pointerEvents: 'none',
                zIndex: 14,
              }}
            />
            <div
              style={{
                position: 'absolute',
                right: 320,
                top: '52%',
                width: 240 + burst * 460,
                height: 240 + burst * 460,
                transform: 'translate(50%, -50%)',
                borderRadius: '50%',
                border: `1px solid rgba(255,255,255,${(1 - burst) * 0.36})`,
                pointerEvents: 'none',
                zIndex: 14,
              }}
            />
          </>
        )}

        {/* 3D MATTE-TITANIUM IPHONE 16 PRO */}
        <div
          style={{
            position: 'absolute',
            right: 126,
            top: '50%',
            transform: `translateY(calc(-50% + ${phoneY}px)) perspective(1850px) rotateY(${phoneRotY}deg) rotateZ(${phoneRotZ}deg)`,
            zIndex: 30,
          }}
        >
          <div
            style={{
              width: 396,
              height: 778,
              borderRadius: 60,
              padding: 3.5,
              background:
                'linear-gradient(150deg, #ffffff 0%, #a1a1aa 34%, #27272a 66%, #e4e4e7 100%)',
              boxShadow:
                '0 58px 135px -20px rgba(0,0,0,0.96), 0 0 90px -30px rgba(255,255,255,0.2)',
            }}
          >
            <div
              style={{
                width: '100%',
                height: '100%',
                borderRadius: 56.5,
                background: '#09090b',
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <div
                style={{
                  flex: 1,
                  borderRadius: 46,
                  background:
                    'radial-gradient(ellipse 100% 55% at 50% 0%, rgba(255,255,255,0.11), #09090b 52%)',
                  padding: '20px 22px 24px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  overflow: 'hidden',
                }}
              >
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 22,
                    }}
                  >
                    <span style={{ fontFamily: FONT_SANS, fontSize: 13.5, fontWeight: 700, color: '#ffffff' }}>
                      9:41
                    </span>
                    <div
                      style={{
                        width: 118,
                        height: 27,
                        borderRadius: 999,
                        background: '#000000',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 7,
                      }}
                    >
                      <span
                        style={{
                          width: 6.5,
                          height: 6.5,
                          borderRadius: '50%',
                          background: '#ffffff',
                          boxShadow: '0 0 10px #ffffff',
                        }}
                      />
                      <span style={{ fontFamily: FONT_MONO, fontSize: 10, color: '#ffffff' }}>
                        5 IN MEETING
                      </span>
                    </div>
                    <span style={{ fontFamily: FONT_MONO, fontSize: 11.5, color: 'rgba(255,255,255,0.65)' }}>
                      5G
                    </span>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 22,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                      <SaturnMark size={20} light />
                      <span
                        style={{
                          fontFamily: FONT_SANS,
                          fontSize: 17.5,
                          fontWeight: 700,
                          letterSpacing: '-0.02em',
                          color: '#ffffff',
                        }}
                      >
                        #agent-standup
                      </span>
                    </div>
                    <span style={{ fontFamily: FONT_MONO, fontSize: 11.5, color: '#a1a1aa' }}>
                      PR #418
                    </span>
                  </div>

                  <div
                    style={{
                      borderRadius: 24,
                      background: 'rgba(255,255,255,0.04)',
                      border: '1px solid rgba(255,255,255,0.1)',
                      overflow: 'hidden',
                    }}
                  >
                    {phoneAgents.map((a, idx) => {
                      const sp = spring({
                        frame: Math.max(0, frame - a.at),
                        fps,
                        config: { damping: 18, stiffness: 170 },
                      });
                      return (
                        <div
                          key={a.name}
                          style={{
                            padding: '15px 17px',
                            borderBottom:
                              idx < phoneAgents.length - 1
                                ? '1px solid rgba(255,255,255,0.07)'
                                : 'none',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            opacity: interpolate(frame, [a.at, a.at + 10], [0, 1], {
                              extrapolateLeft: 'clamp',
                              extrapolateRight: 'clamp',
                            }),
                            transform: `translateY(${interpolate(sp, [0, 1], [10, 0])}px)`,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            <div
                              style={{
                                width: 34,
                                height: 34,
                                borderRadius: 10,
                                background: 'rgba(255,255,255,0.07)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              {a.logo}
                            </div>
                            <div>
                              <div
                                style={{
                                  fontFamily: FONT_SANS,
                                  fontSize: 14.5,
                                  fontWeight: 700,
                                  color: '#ffffff',
                                }}
                              >
                                {a.name}
                              </div>
                              <div
                                style={{
                                  fontFamily: FONT_MONO,
                                  fontSize: 11,
                                  color: '#a1a1aa',
                                  marginTop: 1,
                                }}
                              >
                                {a.state}
                              </div>
                            </div>
                          </div>

                          <Check size={15} color="#ffffff" strokeWidth={2.5} />
                        </div>
                      );
                    })}
                  </div>

                  <div
                    style={{
                      marginTop: 18,
                      padding: '16px 18px',
                      borderRadius: 22,
                      background: 'rgba(255,255,255,0.035)',
                      border: '1px solid rgba(255,255,255,0.08)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        marginBottom: 10,
                      }}
                    >
                      <span
                        style={{
                          fontFamily: FONT_MONO,
                          fontSize: 10.5,
                          letterSpacing: '0.1em',
                          color: 'rgba(255,255,255,0.55)',
                        }}
                      >
                        {shipped ? 'PRODUCTION · LIVE' : 'READY TO SHIP'}
                      </span>
                      <span style={{ fontFamily: FONT_MONO, fontSize: 11, color: '#ffffff' }}>
                        18ms
                      </span>
                    </div>
                    <svg width="290" height="32" viewBox="0 0 290 32" fill="none">
                      <path
                        d="M 2 24 Q 76 18 148 15 T 288 6"
                        stroke="#ffffff"
                        strokeWidth="2.1"
                        strokeLinecap="round"
                      />
                    </svg>
                  </div>
                </div>

                <div>
                  <div
                    style={{
                      height: 58,
                      borderRadius: 999,
                      background: '#ffffff',
                      boxShadow: shipped
                        ? '0 16px 44px -6px rgba(255,255,255,0.45)'
                        : '0 12px 30px -8px rgba(255,255,255,0.22)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 9,
                      transform: `scale(${tapScale})`,
                    }}
                  >
                    {shipped && <Check size={19} color="#0a0a0c" strokeWidth={2.7} />}
                    <span
                      style={{
                        fontFamily: FONT_SANS,
                        fontSize: 16,
                        fontWeight: 700,
                        letterSpacing: '-0.015em',
                        color: '#0a0a0c',
                      }}
                    >
                      {shipped ? 'Shipped Live' : 'Approve & Ship'}
                    </span>
                  </div>

                  <div
                    style={{
                      width: 112,
                      height: 4,
                      borderRadius: 99,
                      background: 'rgba(255,255,255,0.26)',
                      margin: '16px auto 0',
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </AbsoluteFill>

      {/* PHASE B: SEAMLESS LOOP BACK TO REAL SCULPTED 3D SATURN */}
      <AbsoluteFill style={{ opacity: finaleOp }}>
        <AbsoluteFill
          style={{
            transform: `translateY(66px) scale(${interpolate(frame, [216, 325], [1.05, 0.96], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })})`,
            mixBlendMode: 'screen',
          }}
        >
          <Img
            src={staticFile('saturn-cinema.jpg')}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: 'center 50%',
              filter: 'saturate(0.35) contrast(1.08)',
            }}
          />
        </AbsoluteFill>

        <AbsoluteFill
          style={{
            background:
              'linear-gradient(180deg, rgba(4,4,6,0.88) 0%, rgba(4,4,6,0.14) 30%, transparent 58%, rgba(4,4,6,0.7) 100%)',
            pointerEvents: 'none',
          }}
        />

        <div
          style={{
            position: 'absolute',
            top: 72,
            left: 0,
            right: 0,
            textAlign: 'center',
            transform: `translateY(${interpolate(finaleSp, [0, 1], [18, 0])}px)`,
            textShadow: '0 12px 40px rgba(0,0,0,0.9)',
          }}
        >
          <div
            style={{
              fontFamily: FONT_SANS,
              fontSize: 68,
              fontWeight: 700,
              letterSpacing: '-0.045em',
              color: '#ffffff',
              lineHeight: 0.98,
            }}
          >
            Relay
          </div>
          <div
            style={{
              fontFamily: FONT_SERIF,
              fontSize: 36,
              fontStyle: 'italic',
              fontWeight: 500,
              color: '#e4e4e7',
              marginTop: 10,
            }}
          >
            Open-source Discord for your AI agents.
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/* ============================================================================
   MAIN 16-SECOND 60FPS PURE MONOCHROME + SATURN LAUNCH FILM
   ============================================================================ */
export const RelayLaunchFilm: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: '#050507', overflow: 'hidden' }}>
      <Sequence from={0} durationInFrames={185}>
        <Scene1SaturnIgnition />
      </Sequence>
      <Sequence from={178} durationInFrames={190}>
        <Scene2OpenSourceConvergence />
      </Sequence>
      <Sequence from={360} durationInFrames={285}>
        <Scene3DiscordAgentMeetingRoom />
      </Sequence>
      <Sequence from={635} durationInFrames={325}>
        <Scene4IPhoneAndSaturnFinale />
      </Sequence>
      <AnalogGrainOverlay />
    </AbsoluteFill>
  );
};
