'use client';

import React, { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

export type AsciiFieldMode = 'agents' | 'koi';

interface AsciiPondCanvasProps {
  mode?: AsciiFieldMode;
  variant?: 'full' | 'mini';
  surface?: 'dark' | 'paper';
  interactive?: boolean;
  running?: boolean;
  transparent?: boolean;
  pointerTarget?: React.RefObject<HTMLElement | null>;
  onInteract?: (stats: { count: number; food: number }) => void;
  className?: string;
}

type KoiPattern = 'showa' | 'kohaku' | 'asagi' | 'sanke';
type AgentAccent = 'cobalt' | 'emerald' | 'coral' | 'silver';

interface Creature {
  id: number;
  x: number;
  y: number;
  angle: number;
  baseSpeed: number;
  speed: number;
  turnBias: number;
  phase: number;
  scale: number;
  depth: number;
  koiPattern: KoiPattern;
  agentAccent: AgentAccent;
  spine: Array<{ x: number; y: number }>;
}

interface Ripple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
}

interface Pellet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
}

interface WakeDot {
  x: number;
  y: number;
  alpha: number;
  ch: number;
}

const DENSE_CHARS = ['.', ':', '-', '=', '+', '*', '#', '%'];
const AGENT_CHARS = ['.', ':', '-', '=', '+', '0', '1', '#'];

function pickGlyph(intensity: number, seed: number, isAgent: boolean): string {
  const table = isAgent ? AGENT_CHARS : DENSE_CHARS;
  const idx = Math.min(
    table.length - 1,
    Math.max(0, Math.floor(intensity * table.length))
  );
  if (!isAgent && intensity > 0.76 && seed % 9 === 0) return '0';
  if (!isAgent && intensity > 0.82 && seed % 7 === 0) return '1';
  return table[idx];
}

function koiHalfWidth(u: number): number {
  if (u < 0 || u > 1) return 0;
  if (u < 0.16) {
    const k = u / 0.16;
    return 0.24 + 0.76 * Math.sin(k * Math.PI * 0.5);
  }
  if (u < 0.40) {
    const k = (u - 0.16) / 0.24;
    return 1.0 - 0.08 * k * k;
  }
  if (u < 0.82) {
    const k = (u - 0.40) / 0.42;
    return 0.92 * Math.pow(1 - k, 1.32) + 0.14;
  }
  return 0.14;
}

function agentHalfWidth(u: number): number {
  if (u < 0 || u > 1) return 0;
  if (u < 0.18) {
    const k = u / 0.18;
    return 0.20 + 0.80 * Math.pow(k, 0.7);
  }
  if (u < 0.46) {
    const k = (u - 0.18) / 0.28;
    return 1.0 - 0.22 * k;
  }
  const k = (u - 0.46) / 0.54;
  return Math.max(0.08, 0.78 * Math.pow(1 - k, 1.5));
}

function normalizeAngleDiff(diff: number): number {
  let d = diff;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function AsciiPondCanvas({
  mode = 'agents',
  variant = 'full',
  surface = 'dark',
  interactive = variant === 'full',
  running = true,
  transparent = false,
  pointerTarget,
  onInteract,
  className,
}: AsciiPondCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef<{
    x: number;
    y: number;
    vx: number;
    vy: number;
    active: boolean;
  }>({
    x: -999,
    y: -999,
    vx: 0,
    vy: 0,
    active: false,
  });
  const ripplesRef = useRef<Ripple[]>([]);
  const pelletsRef = useRef<Pellet[]>([]);
  const wakeRef = useRef<WakeDot[]>([]);
  const onInteractRef = useRef(onInteract);

  useEffect(() => {
    onInteractRef.current = onInteract;
  }, [onInteract]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !running) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const cellSize = variant === 'mini' ? 8 : 11;
    let width = 0;
    let height = 0;
    let cols = 0;
    let rows = 0;
    let rafId = 0;
    let isVisible = true;

    const creatureCount = variant === 'mini' ? 3 : 7;
    const koiPatterns: KoiPattern[] = ['showa', 'kohaku', 'sanke', 'asagi'];
    const agentAccents: AgentAccent[] = ['cobalt', 'emerald', 'coral', 'silver'];

    const createCreatures = (w: number, h: number): Creature[] => {
      const spineCount = variant === 'mini' ? 9 : 13;
      const presets =
        variant === 'mini'
          ? [
              { x: 0.22, y: 0.38, a: 0.3 },
              { x: 0.56, y: 0.64, a: 2.5 },
              { x: 0.82, y: 0.34, a: -1.1 },
            ]
          : [
              { x: 0.14, y: 0.30, a: 0.45 },
              { x: 0.36, y: 0.66, a: -0.95 },
              { x: 0.54, y: 0.28, a: 1.35 },
              { x: 0.78, y: 0.52, a: -2.45 },
              { x: 0.26, y: 0.76, a: -0.35 },
              { x: 0.66, y: 0.72, a: -1.75 },
              { x: 0.86, y: 0.24, a: 2.65 },
            ];

      return Array.from({ length: creatureCount }, (_, i) => {
        const preset = presets[i % presets.length];
        const startX = w * preset.x;
        const startY = h * preset.y;
        const angle = preset.a;
        const depth =
          variant === 'mini'
            ? 0.9
            : i === 0 || i === 3 || i === 5
              ? 1.0
              : 0.78 + (i % 3) * 0.08;
        const scale =
          variant === 'mini'
            ? 0.54
            : i === 0
              ? 1.26
              : i === 3
                ? 1.18
                : i === 5
                  ? 1.04
                  : 0.78 + (i % 3) * 0.14;
        const segLen = (variant === 'mini' ? 8 : 13.2) * scale;
        const baseSpeed = (variant === 'mini' ? 0.54 : 1.02) * (0.84 + (i % 3) * 0.13);

        return {
          id: i,
          x: startX,
          y: startY,
          angle,
          baseSpeed,
          speed: baseSpeed,
          turnBias: (i % 2 === 0 ? 1 : -1) * (0.003 + (i % 3) * 0.0014),
          phase: i * 1.85,
          scale,
          depth,
          koiPattern: koiPatterns[i % koiPatterns.length],
          agentAccent: agentAccents[i % agentAccents.length],
          spine: Array.from({ length: spineCount }, (_, s) => ({
            x: startX - Math.cos(angle) * s * segLen,
            y: startY - Math.sin(angle) * s * segLen,
          })),
        };
      });
    };

    let creatures: Creature[] = [];
    let seededWidth = 0;
    let valGrid = new Float32Array(1);
    let colGrid = new Uint8Array(1);
    let charGrid = new Uint8Array(1);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      width = Math.max(120, Math.floor(rect.width));
      height = Math.max(64, Math.floor(rect.height));
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(width / cellSize);
      rows = Math.ceil(height / cellSize);
      const needed = Math.max(1, cols * rows);
      valGrid = new Float32Array(needed);
      colGrid = new Uint8Array(needed);
      charGrid = new Uint8Array(needed);
      if (creatures.length === 0 || (seededWidth < 400 && width >= 400)) {
        creatures = createCreatures(width, height);
        seededWidth = width;
      }
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(
        (entries) => {
          isVisible = Boolean(entries[0]?.isIntersecting);
        },
        { rootMargin: '140px' }
      );
      io.observe(canvas);
    }

    const setCell = (
      c: number,
      r: number,
      val: number,
      color: number,
      forcedChar = 0,
      forceOverwrite = false
    ) => {
      if (c < 0 || c >= cols || r < 0 || r >= rows) return;
      const idx = r * cols + c;
      if (forceOverwrite || val > valGrid[idx]) {
        valGrid[idx] = Math.min(1, val);
        colGrid[idx] = color;
        charGrid[idx] = forcedChar;
      }
    };

    const plotPoint = (
      px: number,
      py: number,
      val: number,
      color: number,
      forcedChar = 0,
      addShadow = false,
      forceOverwrite = false
    ) => {
      const c = Math.floor(px / cellSize);
      const r = Math.floor(py / cellSize);
      if (addShadow && val > 0.32 && c + 2 < cols && r + 2 < rows && c + 2 >= 0 && r + 2 >= 0) {
        const sIdx = (r + 2) * cols + (c + 2);
        if (valGrid[sIdx] === 0) {
          valGrid[sIdx] = val * 0.16;
          colGrid[sIdx] = 1;
        }
      }
      setCell(c, r, val, color, forcedChar, forceOverwrite);
    };

    const handlePointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const nx = e.clientX - rect.left;
      const ny = e.clientY - rect.top;
      const prev = pointerRef.current;
      const vx = prev.active ? nx - prev.x : 0;
      const vy = prev.active ? ny - prev.y : 0;
      pointerRef.current = { x: nx, y: ny, vx, vy, active: true };

      const speed = Math.hypot(vx, vy);
      if (speed > 2.2) {
        wakeRef.current.push({
          x: nx + (Math.random() - 0.5) * 8,
          y: ny + (Math.random() - 0.5) * 8,
          alpha: Math.min(0.9, 0.36 + speed * 0.024),
          ch: speed > 16 ? 42 : speed > 8 ? 43 : 58,
        });
        if (wakeRef.current.length > 34) wakeRef.current.shift();
      }
      if (speed > 26 && ripplesRef.current.length < 8) {
        ripplesRef.current.push({
          x: nx,
          y: ny,
          radius: 6,
          maxRadius: 96,
          alpha: 0.68,
        });
      }
    };

    const handlePointerLeave = () => {
      pointerRef.current.active = false;
      pointerRef.current.vx = 0;
      pointerRef.current.vy = 0;
    };

    const handlePointerDown = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      ripplesRef.current.push({
        x,
        y,
        radius: 5,
        maxRadius: 148,
        alpha: 0.95,
      });
      if (ripplesRef.current.length > 9) ripplesRef.current.shift();

      for (let k = 0; k < 2; k++) {
        pelletsRef.current.push({
          x: x + (k === 0 ? -5 : 7),
          y: y + (k === 0 ? -3 : 5),
          vx: (Math.random() - 0.5) * 0.25,
          vy: (Math.random() - 0.5) * 0.25,
          age: 0,
        });
      }
      if (pelletsRef.current.length > 14) {
        pelletsRef.current.splice(0, pelletsRef.current.length - 14);
      }

      onInteractRef.current?.({
        count: creatureCount,
        food: pelletsRef.current.length,
      });
    };

    const eventTarget = pointerTarget?.current ?? canvas;
    if (interactive && !prefersReducedMotion) {
      eventTarget.addEventListener('pointermove', handlePointerMove);
      eventTarget.addEventListener('pointerleave', handlePointerLeave);
      if (!pointerTarget) canvas.addEventListener('pointerdown', handlePointerDown);
    }

    let tick = 0;
    let lastTime = 0;

    const renderFrame = (now: number) => {
      if (!prefersReducedMotion) {
        rafId = window.requestAnimationFrame(renderFrame);
      }

      if (!isVisible && tick > 2) return;
      if (now - lastTime < 20 && tick > 0) return;
      lastTime = now;

      tick += 1;
      valGrid.fill(0);
      colGrid.fill(0);
      charGrid.fill(0);

      const t = tick * 0.024;
      const margin = 120;
      const isAgent = mode === 'agents';
      const isPaper = surface === 'paper';
      const ptr = pointerRef.current;
      const cursorSpeed = Math.hypot(ptr.vx, ptr.vy);
      ptr.vx *= 0.82;
      ptr.vy *= 0.82;

      for (let pIdx = pelletsRef.current.length - 1; pIdx >= 0; pIdx--) {
        const pel = pelletsRef.current[pIdx];
        pel.x += pel.vx;
        pel.y += pel.vy;
        pel.vx *= 0.98;
        pel.vy *= 0.98;
        pel.age += 1;
        if (pel.age > 900) pelletsRef.current.splice(pIdx, 1);
      }

      for (let i = 0; i < creatures.length; i++) {
        const cr = creatures[i];

        if (!prefersReducedMotion) {
          let desiredSpeed = cr.baseSpeed;
          let targetAngle: number | null = null;
          let turnRate = 0.042;

          let nearestIdx = -1;
          let nearestDist = 380;
          for (let pIdx = 0; pIdx < pelletsRef.current.length; pIdx++) {
            const pel = pelletsRef.current[pIdx];
            const d = Math.hypot(pel.x - cr.x, pel.y - cr.y);
            if (d < nearestDist) {
              nearestDist = d;
              nearestIdx = pIdx;
            }
          }

          if (nearestIdx !== -1) {
            const pel = pelletsRef.current[nearestIdx];
            if (nearestDist < 24 * cr.scale) {
              pelletsRef.current.splice(nearestIdx, 1);
              ripplesRef.current.push({
                x: pel.x,
                y: pel.y,
                radius: 4,
                maxRadius: 92,
                alpha: 0.86,
              });
              onInteractRef.current?.({
                count: creatureCount,
                food: pelletsRef.current.length,
              });
            } else {
              targetAngle = Math.atan2(pel.y - cr.y, pel.x - cr.x);
              turnRate = 0.095;
              desiredSpeed = cr.baseSpeed * 1.72;
            }
          } else if (ptr.active) {
            const dx = ptr.x - cr.x;
            const dy = ptr.y - cr.y;
            const dist = Math.hypot(dx, dy);

            if (dist < 155 && cursorSpeed > 14) {
              targetAngle = Math.atan2(-dy, -dx);
              turnRate = 0.16;
              desiredSpeed = cr.baseSpeed * 2.55;
            } else if (dist > 32 && dist < 460) {
              const orbitOffset = (i % 2 === 0 ? 1 : -1) * (dist < 110 ? 0.68 : 0.16);
              targetAngle = Math.atan2(dy, dx) + orbitOffset;
              turnRate = dist < 190 ? 0.088 : 0.06;
              desiredSpeed = cr.baseSpeed * (dist < 190 ? 1.52 : 1.28);
            }
          }

          if (targetAngle !== null) {
            const diff = normalizeAngleDiff(targetAngle - cr.angle);
            cr.angle += diff * turnRate;
          } else {
            const wander = Math.sin(t * 1.45 + cr.phase) * 0.015;
            cr.angle += cr.turnBias + wander;
          }

          // Gentle boids separation so creatures never pile on top of each other
          if (variant === 'full') {
            for (let otherIdx = 0; otherIdx < creatures.length; otherIdx++) {
              if (otherIdx === i) continue;
              const other = creatures[otherIdx];
              const dx = cr.x - other.x;
              const dy = cr.y - other.y;
              const dist = Math.hypot(dx, dy);
              if (dist > 1 && dist < 135) {
                const away = Math.atan2(dy, dx);
                cr.angle += normalizeAngleDiff(away - cr.angle) * 0.035;
              }
            }
          }

          cr.speed += (desiredSpeed - cr.speed) * 0.09;
          cr.x += Math.cos(cr.angle) * cr.speed;
          cr.y += Math.sin(cr.angle) * cr.speed;

          if (cr.x < -margin) {
            cr.x = width + margin;
            cr.spine.forEach((p) => (p.x += width + margin * 2));
          } else if (cr.x > width + margin) {
            cr.x = -margin;
            cr.spine.forEach((p) => (p.x -= width + margin * 2));
          }
          if (cr.y < -margin) {
            cr.y = height + margin;
            cr.spine.forEach((p) => (p.y += height + margin * 2));
          } else if (cr.y > height + margin) {
            cr.y = -margin;
            cr.spine.forEach((p) => (p.y -= height + margin * 2));
          }

          const segLen = (variant === 'mini' ? 8 : 13.2) * cr.scale;
          const tailFreq = 4.0 + (cr.speed / cr.baseSpeed) * 2.4;
          cr.spine[0].x = cr.x;
          cr.spine[0].y = cr.y;

          for (let j = 1; j < cr.spine.length; j++) {
            const prev = cr.spine[j - 1];
            const curr = cr.spine[j];
            const dx = prev.x - curr.x;
            const dy = prev.y - curr.y;
            const d = Math.hypot(dx, dy) || 1;
            const ratio = j / (cr.spine.length - 1);
            const perpX = -dy / d;
            const perpY = dx / d;
            const sway =
              Math.sin(t * tailFreq - j * 0.68 + cr.phase) *
              (ratio * ratio * 2.4 * cr.scale);
            curr.x = prev.x - (dx / d) * segLen + perpX * sway;
            curr.y = prev.y - (dy / d) * segLen + perpY * sway;
          }
        }
      }

      if (isAgent && variant === 'full') {
        for (let a = 0; a < creatures.length; a++) {
          for (let b = a + 1; b < creatures.length; b++) {
            const ca = creatures[a];
            const cb = creatures[b];
            const dist = Math.hypot(cb.x - ca.x, cb.y - ca.y);
            if (dist > 72 && dist < 260) {
              const steps = Math.floor(dist / (cellSize * 1.45));
              const pulse = Math.floor((tick * 0.4 + a * 3) % Math.max(1, steps));
              for (let k = 2; k < steps - 1; k++) {
                const frac = k / steps;
                const lx = ca.x + (cb.x - ca.x) * frac;
                const ly = ca.y + (cb.y - ca.y) * frac;
                const isPacket = k === pulse || k === (pulse + 1) % steps;
                plotPoint(lx, ly, isPacket ? 0.78 : 0.25, isPacket ? 6 : 2, isPacket ? 49 : 46);
              }
            }
          }
        }
      }

      const sorted = [...creatures].sort((a, b) => a.depth - b.depth);
      const stepPx = cellSize * 0.62;

      for (let sIdx = 0; sIdx < sorted.length; sIdx++) {
        const cr = sorted[sIdx];
        const spine = cr.spine;
        const spineLen = spine.length;
        const maxHalfBody = (variant === 'mini' ? 12.5 : 23.5) * cr.scale;
        const finFlutter = Math.sin(t * 4.4 + cr.phase) * 0.16;
        const addShadow = isPaper && variant === 'full';

        const sampleSpine = (u: number) => {
          const maxSeg = spineLen - 1;
          const clampedU = Math.max(0, Math.min(1, u));
          const fIdx = clampedU * maxSeg;
          const j = Math.min(maxSeg - 1, Math.floor(fIdx));
          const localT = fIdx - j;
          const p0 = spine[j];
          const p1 = spine[j + 1];
          const dx = p1.x - p0.x;
          const dy = p1.y - p0.y;
          const len = Math.hypot(dx, dy) || 1;
          const ux = dx / len;
          const uy = dy / len;
          let x = p0.x + dx * localT;
          let y = p0.y + dy * localT;
          if (u < 0) {
            const extra = u * maxSeg * len;
            x = spine[0].x + ux * extra;
            y = spine[0].y + uy * extra;
          } else if (u > 1) {
            const extra = (u - 1) * maxSeg * len;
            x = spine[maxSeg].x + ux * extra;
            y = spine[maxSeg].y + uy * extra;
          }
          return { x, y, nx: -uy, ny: ux };
        };

        if (!isAgent && variant === 'full') {
          for (let k = 0; k <= 4; k++) {
            const u = -0.02 - k * 0.028;
            const sp = sampleSpine(u);
            const spread = (0.36 + k * 0.12) * maxHalfBody;
            plotPoint(sp.x + sp.nx * spread, sp.y + sp.ny * spread, 0.34 * cr.depth, 1, 58);
            plotPoint(sp.x - sp.nx * spread, sp.y - sp.ny * spread, 0.34 * cr.depth, 1, 58);
          }
        }

        const totalSlices = variant === 'mini' ? 24 : 46;
        for (let slice = 0; slice <= totalSlices; slice++) {
          const u = (slice / totalSlices) * 1.16;
          const sp = sampleSpine(u);

          if (!isAgent) {
            const bodyW = u <= 0.85 ? koiHalfWidth(u) : 0;
            let finMax = bodyW;
            if (u >= 0.18 && u <= 0.50) {
              const fu = (u - 0.18) / 0.32;
              finMax = Math.max(
                finMax,
                bodyW * 0.9 + Math.sin(fu * Math.PI) * (1.38 + finFlutter)
              );
            }
            if (variant === 'full' && u >= 0.54 && u <= 0.70) {
              const pu = (u - 0.54) / 0.16;
              finMax = Math.max(finMax, bodyW + Math.sin(pu * Math.PI) * 0.66);
            }
            let tailOuter = 0;
            let tailNotch = 0;
            if (u >= 0.78 && u <= 1.16) {
              const tu = (u - 0.78) / 0.38;
              tailOuter = 0.16 + Math.pow(tu, 0.76) * 1.32;
              tailNotch = tu > 0.34 ? ((tu - 0.34) / 0.66) * 0.72 : 0;
              finMax = Math.max(finMax, tailOuter);
            }

            const maxSpanPx = finMax * maxHalfBody;
            const halfSteps = Math.ceil(maxSpanPx / stepPx);

            for (let vs = -halfSteps; vs <= halfSteps; vs++) {
              const vPx = vs * stepPx;
              const vNorm = vPx / maxHalfBody;
              const absV = Math.abs(vNorm);
              const px = sp.x + sp.nx * vPx;
              const py = sp.y + sp.ny * vPx;

              if (u <= 0.85 && absV <= bodyW) {
                const edgeFade = 1 - Math.pow(absV / Math.max(0.06, bodyW), 2.0);
                const strength = (0.48 + 0.52 * edgeFade) * cr.depth;

                const eyeDist = Math.hypot((u - 0.105) * 4.2, absV - 0.52);
                if (eyeDist < 0.25) {
                  plotPoint(px, py, 0.98 * cr.depth, 4, 35, false, true);
                  continue;
                }

                const p1 = Math.sin(u * 11.2 + cr.id * 2.3) + Math.cos(vNorm * 3.0 + cr.id);
                const p2 = Math.cos(u * 7.6 - cr.id * 1.7) + Math.sin(vNorm * 2.3 - cr.id);
                let color = 2;

                if (cr.koiPattern === 'showa') {
                  if (p1 > 0.68) color = 3;
                  else if (p2 > 0.92 && u > 0.18 && u < 0.72) color = 4;
                  else if (p1 < -0.52 && u > 0.24) color = 5;
                  else color = 2;
                } else if (cr.koiPattern === 'kohaku') {
                  if (
                    (u > 0.08 && u < 0.38 && absV < bodyW * 0.86) ||
                    (u > 0.50 && u < 0.74 && p2 > -0.22)
                  ) {
                    color = 3;
                  } else if (u < 0.15) {
                    color = 2;
                  } else {
                    color = 5;
                  }
                } else if (cr.koiPattern === 'sanke') {
                  if (p2 > 0.42 && u > 0.12 && u < 0.68) color = 3;
                  else if (p1 > 0.84) color = 4;
                  else color = 2;
                } else {
                  color = absV > bodyW * 0.56 && u > 0.18 && u < 0.64 ? 3 : 2;
                }

                plotPoint(px, py, strength, color, 0, addShadow);
              } else if (u >= 0.78 && absV <= tailOuter && absV >= tailNotch) {
                const tu = (u - 0.78) / 0.38;
                const strength = (0.20 + (1 - tu * 0.6) * 0.5) * cr.depth;
                plotPoint(px, py, strength, tu < 0.4 ? 2 : 1, 0, false);
              } else if (absV > bodyW && absV <= finMax && u < 0.76) {
                const fade = 1 - (absV - bodyW) / Math.max(0.14, finMax - bodyW);
                const strength = (0.16 + fade * 0.48) * cr.depth;
                plotPoint(px, py, strength, fade > 0.54 ? 2 : 1, 0, false);
              }
            }
          } else {
            const bodyW = u <= 0.84 ? agentHalfWidth(u) : 0;
            let wingOuter = bodyW;
            if (u >= 0.12 && u <= 0.64) {
              const wu = (u - 0.12) / 0.52;
              wingOuter = Math.max(
                bodyW,
                bodyW + Math.sin(Math.pow(wu, 0.68) * Math.PI) * (1.46 + finFlutter)
              );
            }

            let tailOuter = 0;
            let tailNotch = 0;
            if (u >= 0.78 && u <= 1.12) {
              const tu = (u - 0.78) / 0.34;
              tailOuter = 0.14 + tu * 0.98;
              tailNotch = tu > 0.3 ? ((tu - 0.3) / 0.7) * 0.54 : 0;
              wingOuter = Math.max(wingOuter, tailOuter);
            }

            const maxSpanPx = wingOuter * maxHalfBody;
            const halfSteps = Math.ceil(maxSpanPx / stepPx);
            const accentCode =
              cr.agentAccent === 'emerald'
                ? 6
                : cr.agentAccent === 'coral'
                  ? 3
                  : cr.agentAccent === 'silver'
                    ? 5
                    : 2;

            for (let vs = -halfSteps; vs <= halfSteps; vs++) {
              const vPx = vs * stepPx;
              const absV = Math.abs(vPx / maxHalfBody);
              const px = sp.x + sp.nx * vPx;
              const py = sp.y + sp.ny * vPx;

              if (u <= 0.84 && absV <= wingOuter) {
                const inCore = absV <= bodyW;
                const fade = inCore
                  ? 0.62 + 0.38 * (1 - absV / Math.max(0.08, bodyW))
                  : 0.22 + 0.46 * (1 - (absV - bodyW) / Math.max(0.12, wingOuter - bodyW));

                if (u >= 0.08 && u <= 0.22 && absV < 0.26) {
                  plotPoint(px, py, 0.98 * cr.depth, 5, 49, false, true);
                } else if (absV < 0.16 && u < 0.72) {
                  plotPoint(px, py, fade * cr.depth, accentCode === 2 ? 5 : accentCode, 0, addShadow);
                } else {
                  plotPoint(px, py, fade * cr.depth, accentCode, 0, addShadow && inCore);
                }
              } else if (u >= 0.78 && absV <= tailOuter && absV >= tailNotch) {
                const tu = (u - 0.78) / 0.34;
                plotPoint(px, py, (0.22 + (1 - tu * 0.55) * 0.48) * cr.depth, accentCode, 0, false);
              }
            }
          }
        }
      }

      for (let wIdx = wakeRef.current.length - 1; wIdx >= 0; wIdx--) {
        const w = wakeRef.current[wIdx];
        w.alpha *= 0.91;
        if (w.alpha < 0.06) {
          wakeRef.current.splice(wIdx, 1);
          continue;
        }
        plotPoint(w.x, w.y, w.alpha * 0.68, isAgent ? 6 : 7, w.ch);
      }

      for (let pIdx = 0; pIdx < pelletsRef.current.length; pIdx++) {
        const pel = pelletsRef.current[pIdx];
        const pulse = 0.72 + Math.sin(t * 6 + pIdx) * 0.24;
        plotPoint(pel.x, pel.y, pulse, 7, 42, false, true);
        plotPoint(pel.x + cellSize, pel.y, pulse * 0.35, 7, 46);
        plotPoint(pel.x - cellSize, pel.y, pulse * 0.35, 7, 46);
      }

      for (let rIdx = ripplesRef.current.length - 1; rIdx >= 0; rIdx--) {
        const rip = ripplesRef.current[rIdx];
        rip.radius += 2.7;
        rip.alpha *= 0.955;
        if (rip.alpha < 0.04 || rip.radius > rip.maxRadius) {
          ripplesRef.current.splice(rIdx, 1);
          continue;
        }
        const steps = Math.max(24, Math.floor(rip.radius * 0.75));
        for (let k = 0; k < steps; k++) {
          const a = (k / steps) * Math.PI * 2;
          plotPoint(
            rip.x + Math.cos(a) * rip.radius,
            rip.y + Math.sin(a) * rip.radius,
            rip.alpha * 0.58,
            isAgent ? 6 : 1,
            58
          );
        }
      }

      if (transparent) {
        ctx.clearRect(0, 0, width, height);
      } else if (isPaper) {
        ctx.fillStyle = '#f4f0e8';
        ctx.fillRect(0, 0, width, height);
      } else if (variant === 'mini') {
        ctx.clearRect(0, 0, width, height);
      } else {
        ctx.fillStyle = '#050507';
        ctx.fillRect(0, 0, width, height);
      }

      if (!transparent && variant === 'full') {
        ctx.fillStyle = isPaper ? 'rgba(34, 48, 92, 0.045)' : 'rgba(255, 255, 255, 0.028)';
        for (let r = 0; r < rows; r += 2) {
          for (let c = 0; c < cols; c += 2) {
            ctx.fillRect(c * cellSize + cellSize * 0.45, r * cellSize + cellSize * 0.45, 1, 1);
          }
        }
      }

      ctx.font = `${variant === 'mini' ? 7 : 9}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const pad = variant === 'mini' ? 0.5 : 0.9;
      const tileSize = cellSize - pad * 2;

      for (let r = 0; r < rows; r++) {
        const rowOffset = r * cols;
        const y = r * cellSize;
        for (let c = 0; c < cols; c++) {
          const idx = rowOffset + c;
          const val = valGrid[idx];
          if (val < 0.08) continue;

          const x = c * cellSize;
          const code = colGrid[idx];
          const forced = charGrid[idx];

          let fillRgba = '';
          let glyphRgba = '';

          if (isPaper) {
            if (code === 3) {
              fillRgba = `rgba(216, 86, 54, ${Math.min(0.95, val * 0.96)})`;
              glyphRgba = `rgba(255, 246, 240, ${Math.min(0.95, val + 0.1)})`;
            } else if (code === 4) {
              fillRgba = `rgba(28, 34, 52, ${Math.min(0.96, val)})`;
              glyphRgba = `rgba(240, 242, 248, ${Math.min(0.92, val)})`;
            } else if (code === 5) {
              fillRgba = `rgba(232, 224, 212, ${Math.min(0.92, val * 0.94)})`;
              glyphRgba = `rgba(92, 102, 128, ${Math.min(0.82, val)})`;
            } else if (code === 6) {
              fillRgba = `rgba(26, 128, 102, ${Math.min(0.92, val * 0.94)})`;
              glyphRgba = `rgba(236, 255, 248, ${Math.min(0.95, val + 0.1)})`;
            } else if (code === 7) {
              fillRgba = `rgba(208, 134, 46, ${Math.min(0.92, val)})`;
              glyphRgba = `rgba(255, 250, 240, 0.95)`;
            } else if (code === 1) {
              fillRgba = `rgba(116, 130, 170, ${Math.min(0.45, val * 0.56)})`;
              glyphRgba = `rgba(60, 74, 118, ${Math.min(0.75, val * 0.85)})`;
            } else {
              fillRgba = `rgba(43, 68, 140, ${Math.min(0.95, val * 0.96)})`;
              glyphRgba = `rgba(238, 244, 255, ${Math.min(0.96, val + 0.1)})`;
            }
          } else {
            if (code === 3) {
              fillRgba = `rgba(226, 98, 66, ${Math.min(0.92, val * 0.94)})`;
              glyphRgba = `rgba(255, 242, 236, ${Math.min(0.98, val + 0.12)})`;
            } else if (code === 4) {
              fillRgba = `rgba(14, 16, 24, ${Math.min(0.96, val)})`;
              glyphRgba = `rgba(255, 255, 255, 0.95)`;
            } else if (code === 5) {
              fillRgba = `rgba(218, 224, 236, ${Math.min(0.78, val * 0.82)})`;
              glyphRgba = `rgba(14, 16, 22, ${Math.min(0.95, val + 0.1)})`;
            } else if (code === 6) {
              fillRgba = `rgba(44, 184, 142, ${Math.min(0.88, val * 0.9)})`;
              glyphRgba = `rgba(232, 255, 248, ${Math.min(0.98, val + 0.12)})`;
            } else if (code === 7) {
              fillRgba = `rgba(242, 178, 72, ${Math.min(0.9, val)})`;
              glyphRgba = `rgba(20, 16, 8, 0.95)`;
            } else if (code === 1) {
              fillRgba = `rgba(130, 152, 206, ${Math.min(0.36, val * 0.44)})`;
              glyphRgba = `rgba(196, 210, 242, ${Math.min(0.8, val * 0.85)})`;
            } else {
              fillRgba = `rgba(68, 114, 214, ${Math.min(0.9, val * 0.92)})`;
              glyphRgba = `rgba(238, 245, 255, ${Math.min(0.98, val + 0.12)})`;
            }
          }

          ctx.fillStyle = fillRgba;
          ctx.fillRect(x + pad, y + pad, tileSize, tileSize);

          if (val > 0.14) {
            const ch = forced
              ? String.fromCharCode(forced)
              : pickGlyph(val, r * 31 + c * 17 + (tick >> 5), isAgent);
            ctx.fillStyle = glyphRgba;
            ctx.fillText(ch, x + cellSize / 2, y + cellSize / 2 + 0.4);
          }
        }
      }
    };

    renderFrame(performance.now());

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      io?.disconnect();
      if (interactive && !prefersReducedMotion) {
        eventTarget.removeEventListener('pointermove', handlePointerMove);
        eventTarget.removeEventListener('pointerleave', handlePointerLeave);
        canvas.removeEventListener('pointerdown', handlePointerDown);
      }
    };
  }, [mode, variant, surface, interactive, running, transparent, pointerTarget]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={cn(
        'block w-full h-full',
        interactive && 'cursor-crosshair touch-none',
        className
      )}
    />
  );
}
