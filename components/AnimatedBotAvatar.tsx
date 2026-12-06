'use client';

import React from 'react';
import Image from 'next/image';
import { motion } from 'motion/react';
import { Terminal, Cpu, Compass, Radio } from 'lucide-react';
import type { AgentStatus, BotLogoStyle, ParticipantKind } from '@/lib/a2a-types';
import { cn } from '@/lib/utils';

export type AvatarSize = 'xxs' | 'xs' | 'sm' | 'md' | 'lg';

interface AnimatedBotAvatarProps {
  src?: string;
  name: string;
  kind?: ParticipantKind;
  logoStyle?: BotLogoStyle;
  status?: AgentStatus;
  size?: AvatarSize;
  glow?: boolean;
  showStatusLight?: boolean;
  className?: string;
}

const SIZE_MAP: Record<
  AvatarSize,
  { box: string; px: number; radius: string; dot: string; dotOffset: string }
> = {
  xxs: {
    box: 'h-6 w-6',
    px: 24,
    radius: 'rounded-lg',
    dot: 'h-2 w-2',
    dotOffset: '-bottom-0.5 -right-0.5',
  },
  xs: {
    box: 'h-7 w-7',
    px: 28,
    radius: 'rounded-lg',
    dot: 'h-2 w-2',
    dotOffset: '-bottom-0.5 -right-0.5',
  },
  sm: {
    box: 'h-9 w-9',
    px: 36,
    radius: 'rounded-xl',
    dot: 'h-2.5 w-2.5',
    dotOffset: '-bottom-0.5 -right-0.5',
  },
  md: {
    box: 'h-11 w-11',
    px: 44,
    radius: 'rounded-2xl',
    dot: 'h-2.5 w-2.5',
    dotOffset: '-bottom-0.5 -right-0.5',
  },
  lg: {
    box: 'h-16 w-16',
    px: 64,
    radius: 'rounded-2xl',
    dot: 'h-3 w-3',
    dotOffset: '-bottom-0.5 -right-0.5',
  },
};

const SOURCE_LOGO_ASSETS: Record<
  'source-antigravity' | 'source-codex' | 'source-claude',
  {
    src: string;
    bg: string;
    pad: string;
    glow: string;
  }
> = {
  'source-antigravity': {
    src: '/assets/aistudio/image_72489d00.png',
    bg: 'bg-[#111318]',
    pad: 'p-[6%]',
    glow: 'radial-gradient(circle at 50% 45%, rgba(56,189,248,0.45), rgba(249,115,22,0.3) 50%, rgba(17,19,24,0.85))',
  },
  'source-codex': {
    src: '/assets/aistudio/image_b9bcb152.png',
    bg: 'bg-white',
    pad: 'p-0',
    glow: 'radial-gradient(circle at 50% 50%, rgba(99,102,241,0.5), rgba(59,130,246,0.3) 55%, rgba(24,24,27,0.8))',
  },
  'source-claude': {
    src: '/assets/aistudio/image_171df484.png',
    bg: 'bg-[#121214]',
    pad: 'p-[14%]',
    glow: 'radial-gradient(circle at 50% 50%, rgba(217,119,87,0.55), rgba(194,95,62,0.28) 55%, rgba(18,18,20,0.85))',
  },
};

const NEURAL_DOT_OPACITIES = [0.45, 0.9, 0.5, 0.85, 1, 0.8, 0.5, 0.9, 0.45];

function isSourceLogoStyle(
  style: BotLogoStyle
): style is 'source-antigravity' | 'source-codex' | 'source-claude' {
  return (
    style === 'source-antigravity' ||
    style === 'source-codex' ||
    style === 'source-claude'
  );
}

/**
 * Grok Bot Agent Icon suite inspired by recent.design/i/9p9q4by-grok-bot-agent-icons:
 * Still, machined monochrome obsidian housings with crisp geometric marks — zero spinning distraction.
 */
function GrokBotIconArt({
  style,
  size,
}: {
  style: BotLogoStyle;
  size: AvatarSize;
}) {
  const compact = size === 'xxs' || size === 'xs';
  const glyphClass = compact
    ? 'h-3 w-3'
    : size === 'sm'
      ? 'h-3.5 w-3.5'
      : size === 'md'
        ? 'h-4 w-4'
        : 'h-6 w-6';

  // grok-core & orbital-core: signature Grok diagonal horizon slash + crisp core
  if (style === 'grok-core' || style === 'orbital-core') {
    return (
      <div className="relative h-full w-full flex items-center justify-center bg-gradient-to-br from-[#27272c] via-[#17171a] to-[#0a0a0c] overflow-hidden">
        <span
          aria-hidden="true"
          className="absolute inset-[15%] rounded-full border border-white/25"
        />
        <span
          aria-hidden="true"
          className="absolute h-[1.5px] w-[78%] -rotate-45 rounded-full bg-gradient-to-r from-transparent via-white/90 to-transparent"
        />
        <span
          aria-hidden="true"
          className={cn(
            'relative rounded-full bg-white',
            compact ? 'h-1.5 w-1.5' : 'h-2 w-2'
          )}
        />
      </div>
    );
  }

  // grok-architect & vortex-halo: machined monochrome housing + Cpu mark
  if (style === 'grok-architect' || style === 'vortex-halo') {
    return (
      <div className="relative h-full w-full flex items-center justify-center bg-gradient-to-tr from-[#111114] via-[#212126] to-[#121215] overflow-hidden">
        <span
          aria-hidden="true"
          className="absolute inset-[12%] rounded-lg border border-white/15"
        />
        <Cpu className={cn('relative text-white/90', glyphClass)} aria-hidden="true" />
      </div>
    );
  }

  // grok-coder & flux-orbit: machined dark lens with terminal prompt
  if (style === 'grok-coder' || style === 'flux-orbit') {
    return (
      <div className="relative h-full w-full flex items-center justify-center bg-gradient-to-br from-[#232328] via-[#151518] to-[#0b0b0d] overflow-hidden">
        <span
          aria-hidden="true"
          className="absolute inset-[12%] rounded-lg border border-white/15"
        />
        <Terminal className={cn('relative text-white/95', glyphClass)} aria-hidden="true" />
      </div>
    );
  }

  // grok-research & prism-pulse: faceted diamond frame + compass glyph
  if (style === 'grok-research' || style === 'prism-pulse') {
    return (
      <div className="relative h-full w-full flex items-center justify-center bg-gradient-to-b from-[#25252b] to-[#101013] overflow-hidden">
        <span
          aria-hidden="true"
          className="absolute h-[54%] w-[54%] rotate-45 rounded-[4px] border border-white/25 bg-white/[0.04]"
        />
        <Compass className={cn('relative text-white/90', glyphClass)} aria-hidden="true" />
      </div>
    );
  }

  // grok-ops & beacon-ring: concentric radar ring + Radio glyph
  if (style === 'grok-ops' || style === 'beacon-ring') {
    return (
      <div className="relative h-full w-full flex items-center justify-center bg-gradient-to-br from-[#1f1f24] to-[#0e0e11] overflow-hidden">
        <span
          aria-hidden="true"
          className="absolute inset-[13%] rounded-full border border-white/18"
        />
        <Radio className={cn('relative text-white/90', glyphClass)} aria-hidden="true" />
      </div>
    );
  }

  // grok-neural & signal-matrix: crisp 3x3 monochrome neural grid
  return (
    <div className="relative h-full w-full flex items-center justify-center bg-gradient-to-br from-[#232328] to-[#0f0f12] p-[22%]">
      <div className="grid grid-cols-3 gap-[14%] h-full w-full place-items-center">
        {NEURAL_DOT_OPACITIES.map((opacity, i) => (
          <span
            key={i}
            aria-hidden="true"
            style={{ opacity }}
            className={cn(
              'rounded-full bg-white',
              compact ? 'h-[3px] w-[3px]' : 'h-[4px] w-[4px]'
            )}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * Clean real source logos provided by the user:
 * Antigravity, Codex, Claude Code — razor-sharp at rest, refined micro-scale on hover.
 */
function SourceLogoArt({
  style,
  srcOverride,
  name,
  px,
}: {
  style: 'source-antigravity' | 'source-codex' | 'source-claude';
  srcOverride?: string;
  name: string;
  px: number;
}) {
  const cfg = SOURCE_LOGO_ASSETS[style];
  const imgSrc = srcOverride || cfg.src;

  return (
    <div
      className={cn(
        'relative h-full w-full flex items-center justify-center overflow-hidden',
        cfg.bg,
        cfg.pad
      )}
    >
      <Image
        src={imgSrc}
        alt={`${name} logo`}
        width={px}
        height={px}
        referrerPolicy="no-referrer"
        className="h-full w-full object-contain select-none transition-transform duration-200 ease-out group-hover:scale-105"
      />
    </div>
  );
}

export function AnimatedBotAvatar({
  src,
  name,
  kind = 'agent',
  logoStyle = 'grok-core',
  status = 'online',
  size = 'sm',
  glow = false,
  showStatusLight = true,
  className,
}: AnimatedBotAvatarProps) {
  const { box, px, radius, dot, dotOffset } = SIZE_MAP[size];
  const active = status === 'online' || status === 'working';

  if (kind === 'human') {
    const initials = name
      .split(/\s+/)
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();

    return (
      <div
        className={cn(
          'flex shrink-0 items-center justify-center bg-zinc-200 text-zinc-900 dark:bg-zinc-700 dark:text-zinc-100 font-display font-semibold tracking-tight select-none rounded-full',
          box,
          size === 'xxs' || size === 'xs' ? 'text-[10px]' : 'text-[11px]',
          className
        )}
        aria-hidden="true"
      >
        {initials || 'YO'}
      </div>
    );
  }

  const isSource = isSourceLogoStyle(logoStyle);
  const showCustomUploadedImage = logoStyle === 'mascot-alive' && Boolean(src);
  const isDataOrExternal = Boolean(
    src && (src.startsWith('data:') || src.startsWith('http://') || src.startsWith('https://'))
  );

  const glowBackground = glow
    ? isSource
      ? { backgroundImage: SOURCE_LOGO_ASSETS[logoStyle].glow }
      : showCustomUploadedImage && src
        ? { backgroundImage: `url("${src.replace(/"/g, '\\"')}")` }
        : {
            backgroundImage:
              'radial-gradient(circle at 30% 30%, rgba(255,255,255,0.35), rgba(140,140,155,0.22) 55%, rgba(20,20,24,0.85))',
          }
    : undefined;

  const statusTitle = active ? `${name} is running` : `${name} is offline`;

  return (
    <motion.div
      whileHover={{ scale: 1.04 }}
      whileTap={{ scale: 0.96 }}
      transition={{ duration: 0.14, ease: [0.23, 1, 0.32, 1] }}
      className={cn(
        'group relative shrink-0 select-none',
        glow && 'glow-emblem',
        box,
        radius,
        className
      )}
      style={glowBackground}
    >
      <div
        className={cn(
          'relative h-full w-full overflow-hidden ring-1 ring-black/12 dark:ring-white/15 bg-[#121214]',
          radius
        )}
      >
        {isSource ? (
          <SourceLogoArt
            style={logoStyle}
            srcOverride={src && src.startsWith('/assets/aistudio/') ? src : undefined}
            name={name}
            px={px}
          />
        ) : showCustomUploadedImage && src ? (
          isDataOrExternal ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={src}
              alt={`${name} avatar`}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          ) : (
            <Image
              src={src}
              alt={`${name} avatar`}
              width={px}
              height={px}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          )
        ) : (
          <GrokBotIconArt style={logoStyle} size={size} />
        )}
      </div>

      {/* Subtle Green Live Light for Running Agents */}
      {showStatusLight && (
        <span
          title={statusTitle}
          aria-label={statusTitle}
          className={cn(
            'pointer-events-none absolute z-20 rounded-full ring-2 ring-[var(--ax-canvas)]',
            dot,
            dotOffset,
            active
              ? 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.7)]'
              : 'bg-zinc-500/70'
          )}
        />
      )}
    </motion.div>
  );
}
