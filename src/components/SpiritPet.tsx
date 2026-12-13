import React, { useEffect, useRef, useState } from 'react';
import { getSpiritOption, type SpiritKey } from '../lib/spirits';

interface SpiritSpriteProps {
  spirit: SpiritKey;
  row: number;
  col: number;
  size: number;
  facing?: 1 | -1;
  tiltDeg?: number;
}

export const SpiritSprite: React.FC<SpiritSpriteProps> = ({
  spirit,
  row,
  col,
  size,
  facing = 1,
  tiltDeg = 0,
}) => (
  <div
    style={{
      width: size,
      height: size,
      backgroundImage: `url(/spirits/${spirit}-sheet.webp)`,
      backgroundRepeat: 'no-repeat',
      backgroundSize: `${size * 4}px ${size * 3}px`,
      backgroundPosition: `-${col * size}px -${row * size}px`,
      transform: `scaleX(${facing}) rotate(${tiltDeg.toFixed(1)}deg)`,
      transformOrigin: 'center center',
    }}
    aria-hidden="true"
  />
);

interface FloatingSpiritProps {
  spirit: SpiritKey;
  visible: boolean;
  /** Changes whenever route/screen changes so the spirit finds a fresh perch */
  sceneKey: string;
  /** Quiet corner mode when reading/writing notes */
  quietMode?: boolean;
}

interface AnchorPerch {
  el: HTMLElement | null;
  ratio: number; // 0..1 along the element's top edge
  x: number;
  y: number;
}

function computeAnchorCoords(
  el: HTMLElement | null,
  ratio: number,
  petSize: number
): { x: number; y: number } | null {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  if (!el) {
    // Calm bottom-right safe corner fallback (used on reading view where no Dock exists)
    return {
      x: Math.max(12, vw - petSize - 18),
      y: Math.max(72, vh - petSize - 24),
    };
  }

  if (!el.isConnected) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width < 60 || rect.height < 20) return null;
  if (rect.top < 48 || rect.top > vh - 12) return null;

  const pad = 10;
  const minX = Math.max(8, rect.left + pad);
  const maxX = Math.min(vw - petSize - 8, rect.right - petSize - pad);
  if (maxX < minX) return null;

  // Sit snugly on the top rim of the Dock / toolbar
  const y = Math.max(8, rect.top - petSize + 11);
  const x = minX + (maxX - minX) * ratio;
  return { x, y };
}

function discoverFixedPerches(petSize: number): AnchorPerch[] {
  const perches: AnchorPerch[] = [];
  // Only land on dedicated, fixed surfaces (Dock or editor toolbar) — never on scrolling cards or mid-air
  const els = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[data-spirit-perch="dock"], [data-spirit-perch="toolbar"]'
    )
  );

  for (const el of els) {
    const rect = el.getBoundingClientRect();
    if (rect.width < 60 || rect.height < 20) continue;
    if (rect.top < 48 || rect.top > window.innerHeight - 12) continue;

    const kind = el.getAttribute('data-spirit-perch');
    // For toolbar, keep spirit unobtrusively near the right edge; for Dock, allow left/center/right strolling
    const ratios =
      kind === 'toolbar'
        ? [0.88]
        : rect.width >= 180
          ? [0.14, 0.5, 0.86]
          : [0.22, 0.78];

    for (const ratio of ratios) {
      const coords = computeAnchorCoords(el, ratio, petSize);
      if (coords) {
        perches.push({ el, ratio, x: coords.x, y: coords.y });
      }
    }
  }

  if (perches.length === 0) {
    const corner = computeAnchorCoords(null, 1, petSize)!;
    perches.push({ el: null, ratio: 1, x: corner.x, y: corner.y });
  }

  return perches;
}

/**
 * 精准停靠型灵宠引擎：
 * - 首页/我的页：稳稳落在底部悬浮 Dock 上沿，只在 Dock 左右轻轻踱步或小跳，绝不挡列表
 * - 笔记页：编辑时停在底部工具栏右上沿，阅读时安静守在右下角留白处，绝不挡正文
 * - 实时绑定锚点 DOM 坐标，滚动或缩放页面都不会悬空脱锚
 */
export const FloatingSpirit: React.FC<FloatingSpiritProps> = ({
  spirit,
  visible,
  sceneKey,
  quietMode = false,
}) => {
  const petSize = 58;
  const opt = getSpiritOption(spirit);

  const [render, setRender] = useState({
    x: 24,
    y: 120,
    facing: 1 as 1 | -1,
    tilt: 0,
    action: 'sit' as 'fly' | 'sit' | 'jump',
    frame: 0,
    airborne: 0,
    ready: false,
  });

  const simRef = useRef({
    x: 24,
    y: 120,
    facing: 1 as 1 | -1,
    tilt: 0,
    action: 'sit' as 'fly' | 'sit' | 'jump',
    frame: 0,
    frameAcc: 0,
    timer: 0,
    sitDuration: 18,
    anchorEl: null as HTMLElement | null,
    anchorRatio: 0.84,
    targetEl: null as HTMLElement | null,
    targetRatio: 0.84,
    // Quadratic Bezier hop points
    t: 0,
    duration: 1.1,
    p0x: 24,
    p0y: 120,
    p1x: 120,
    p1y: 60,
    p2x: 200,
    p2y: 200,
    initialized: false,
  });

  const pickNextPerch = (preferDifferent = true): AnchorPerch | null => {
    const s = simRef.current;
    const perches = discoverFixedPerches(petSize);
    if (!perches.length) return null;

    if (preferDifferent && perches.length > 1) {
      const others = perches.filter(
        (p) => Math.hypot(p.x - s.x, p.y - s.y) > 28
      );
      if (others.length > 0) {
        return others[Math.floor(Math.random() * others.length)];
      }
    }
    return perches[Math.floor(Math.random() * perches.length)];
  };

  const hopToPerch = (target: AnchorPerch) => {
    const s = simRef.current;
    const dist = Math.hypot(target.x - s.x, target.y - s.y);

    // If essentially same spot, just stay seated and update anchor
    if (dist < 10) {
      s.anchorEl = target.el;
      s.anchorRatio = target.ratio;
      s.x = target.x;
      s.y = target.y;
      s.action = 'sit';
      s.timer = 0;
      s.sitDuration = quietMode ? 22 + Math.random() * 10 : 14 + Math.random() * 12;
      return;
    }

    s.targetEl = target.el;
    s.targetRatio = target.ratio;
    s.p0x = s.x;
    s.p0y = s.y;
    s.p2x = target.x;
    s.p2y = target.y;

    // Gentle low arc when hopping along the Dock, slightly higher when changing corners
    const arcLift = Math.min(72, Math.max(26, dist * 0.28));
    s.p1x = (s.p0x + s.p2x) * 0.5;
    s.p1y = Math.max(12, Math.min(s.p0y, s.p2y) - arcLift);

    s.facing = target.x >= s.x ? 1 : -1;
    s.t = 0;
    s.duration = Math.min(1.45, Math.max(0.65, dist / (opt.calm ? 175 : 220)));
    s.action = 'fly';
    s.timer = 0;
  };

  // Snap to best perch on mount or screen switch
  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(() => {
      const s = simRef.current;
      const perches = discoverFixedPerches(petSize);
      // Prefer the right-side perch on the Dock initially so it looks balanced
      const initial = perches[perches.length - 1] || perches[0];
      if (!initial) return;

      if (!s.initialized) {
        s.x = initial.x;
        s.y = initial.y;
        s.anchorEl = initial.el;
        s.anchorRatio = initial.ratio;
        s.initialized = true;
        s.action = 'sit';
        s.timer = 0;
        s.sitDuration = quietMode ? 24 : 16;
        setRender((prev) => ({
          ...prev,
          x: initial.x,
          y: initial.y,
          action: 'sit',
          airborne: 0,
          ready: true,
        }));
      } else {
        hopToPerch(initial);
      }
    }, 120);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, sceneKey, spirit, quietMode]);

  // 60fps animation loop with live DOM anchor tracking
  useEffect(() => {
    if (!visible) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    let raf = 0;
    let last = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = simRef.current;
      if (!s.initialized) {
        raf = requestAnimationFrame(step);
        return;
      }

      s.timer += dt;
      s.frameAcc += dt;

      const fps = s.action === 'sit' ? 5 : opt.calm ? 8.5 : 10.5;
      if (s.frameAcc >= 1 / fps) {
        s.frameAcc = 0;
        s.frame = (s.frame + 1) % 4;
      }

      let airborne = 0;
      let yOffset = 0;

      if (s.action === 'jump') {
        // Keep aligned to anchor while jumping in place
        const live = computeAnchorCoords(s.anchorEl, s.anchorRatio, petSize);
        if (live) {
          s.x = live.x;
          s.y = live.y;
        }
        const p = Math.min(1, s.timer / 0.48);
        const hop = Math.sin(p * Math.PI);
        yOffset = -hop * 18;
        airborne = hop;
        s.tilt = 0;
        if (s.timer >= 0.48) {
          const next = pickNextPerch(true);
          if (next) hopToPerch(next);
          else {
            s.action = 'sit';
            s.timer = 0;
          }
        }
      } else if (s.action === 'fly') {
        // Track live destination coordinates so landing is pixel-accurate even if layout shifts
        const liveDest = computeAnchorCoords(s.targetEl, s.targetRatio, petSize);
        if (liveDest) {
          s.p2x = liveDest.x;
          s.p2y = liveDest.y;
        }

        s.t = Math.min(1, s.t + dt / s.duration);
        const u = s.t < 0.5 ? 4 * s.t * s.t * s.t : 1 - Math.pow(-2 * s.t + 2, 3) / 2;
        const inv = 1 - u;

        const nextX = inv * inv * s.p0x + 2 * inv * u * s.p1x + u * u * s.p2x;
        const nextY = inv * inv * s.p0y + 2 * inv * u * s.p1y + u * u * s.p2y;

        const dx = nextX - s.x;
        const dy = nextY - s.y;
        s.x = nextX;
        s.y = nextY;
        if (Math.abs(dx) > 0.2) s.facing = dx >= 0 ? 1 : -1;
        s.tilt = Math.max(-10, Math.min(10, (dy / (Math.abs(dx) + 8)) * 9 * s.facing));
        airborne = Math.sin(u * Math.PI);

        if (s.t >= 1) {
          s.x = s.p2x;
          s.y = s.p2y;
          s.anchorEl = s.targetEl;
          s.anchorRatio = s.targetRatio;
          s.tilt = 0;
          s.action = 'sit';
          s.timer = 0;
          s.sitDuration = quietMode ? 22 + Math.random() * 10 : 14 + Math.random() * 12;
        }
      } else {
        // Seated: lock snugly onto current Dock/toolbar/corner anchor
        const live = computeAnchorCoords(s.anchorEl, s.anchorRatio, petSize);
        if (live) {
          s.x = live.x;
          s.y = live.y;
        } else {
          // Current anchor disappeared (e.g. switched view), smoothly re-anchor
          const fallback = pickNextPerch(false);
          if (fallback) {
            hopToPerch(fallback);
          }
        }

        s.tilt = 0;
        if (opt.motion === 'fly') {
          yOffset = Math.sin(s.timer * 2.2) * 2.5 - 1.5;
          airborne = 0.2;
        }

        // Only move occasionally when there are multiple valid spots on the Dock
        if (s.timer >= s.sitDuration) {
          const next = pickNextPerch(true);
          if (next && Math.hypot(next.x - s.x, next.y - s.y) > 24) {
            hopToPerch(next);
          } else {
            s.timer = 0;
            s.sitDuration = 20 + Math.random() * 10;
          }
        }
      }

      setRender({
        x: s.x,
        y: s.y + yOffset,
        facing: s.facing,
        tilt: s.tilt,
        action: s.action,
        frame: s.frame,
        airborne,
        ready: true,
      });

      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, spirit, opt.calm, opt.motion, quietMode]);

  if (!visible || !render.ready) return null;

  const row = render.action === 'sit' ? 1 : render.action === 'jump' ? 2 : 0;
  const shadowScale = Math.max(0.45, 1 - render.airborne * 0.45);
  const shadowOpacity = Math.max(0.08, 0.26 - render.airborne * 0.16);

  return (
    <div className="fixed inset-0 pointer-events-none z-40" aria-hidden="true">
      <div
        className="absolute top-0 left-0 pointer-events-auto cursor-pointer select-none will-change-transform"
        style={{
          width: petSize,
          height: petSize,
          transform: `translate3d(${render.x.toFixed(1)}px, ${render.y.toFixed(1)}px, 0)`,
        }}
        onClick={() => {
          simRef.current.action = 'jump';
          simRef.current.timer = 0;
        }}
        title={`${opt.label}（点一下轻跳换边）`}
      >
        <div
          className="absolute left-1/2 bottom-[3px] -translate-x-1/2 rounded-full pointer-events-none"
          style={{
            width: petSize * 0.52,
            height: 7,
            background:
              'radial-gradient(ellipse at center, rgba(20, 24, 34, 0.5) 0%, rgba(20, 24, 34, 0) 72%)',
            opacity: shadowOpacity,
            transform: `translateX(-50%) scale(${shadowScale.toFixed(2)})`,
          }}
        />
        <SpiritSprite
          spirit={spirit}
          row={row}
          col={render.frame}
          size={petSize}
          facing={render.facing}
          tiltDeg={render.tilt}
        />
      </div>
    </div>
  );
};
