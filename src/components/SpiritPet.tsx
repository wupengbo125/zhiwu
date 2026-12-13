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
  /** Calmer rhythm while reading or typing in a note */
  quietMode?: boolean;
}

type PerchKind = 'dock' | 'fab' | 'toolbar' | 'btn' | 'bar' | 'card' | 'corner';

interface PerchCandidate {
  kind: PerchKind;
  el: HTMLElement | null;
  ratio: number; // 0..1 along element's top edge (or corner index when el is null)
  cornerIndex?: number;
  x: number;
  y: number;
  weight: number;
}

const PERCH_WEIGHT: Record<PerchKind, number> = {
  dock: 5,
  fab: 4,
  toolbar: 4.5,
  btn: 3,
  bar: 2.5,
  card: 1.8,
  corner: 1.4,
};

function computeCornerCoords(
  cornerIndex: number,
  petSize: number
): { x: number; y: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const isMobile = vw < 768;
  const topY = isMobile ? 64 : 58;
  const bottomY = Math.max(topY + 40, vh - petSize - (isMobile ? 92 : 24));
  const leftX = 14;
  const rightX = Math.max(14, vw - petSize - 16);

  switch (cornerIndex) {
    case 0:
      return { x: rightX, y: bottomY }; // bottom-right
    case 1:
      return { x: leftX, y: bottomY }; // bottom-left
    case 2:
      return { x: rightX, y: topY }; // top-right
    default:
      return { x: leftX, y: topY }; // top-left
  }
}

function computeAnchorCoords(
  el: HTMLElement | null,
  ratio: number,
  petSize: number,
  cornerIndex?: number
): { x: number; y: number } | null {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  if (!el) {
    return computeCornerCoords(cornerIndex ?? 0, petSize);
  }

  if (!el.isConnected) return null;
  const rect = el.getBoundingClientRect();
  // Must be visible on screen with enough room above its top edge for the spirit
  if (
    rect.width < 32 ||
    rect.height < 18 ||
    rect.top < 54 ||
    rect.top > vh - 10 ||
    rect.right < 24 ||
    rect.left > vw - 24
  ) {
    return null;
  }

  const kind = (el.getAttribute('data-spirit-perch') as PerchKind) || 'card';

  // Small circular/compact buttons: sit centered right on top of the button
  if (kind === 'fab' || rect.width <= petSize + 24) {
    const cx = rect.left + rect.width * 0.5 - petSize * 0.5;
    const x = Math.min(Math.max(8, cx), Math.max(8, vw - petSize - 8));
    const y = Math.max(8, rect.top - petSize + (kind === 'fab' ? 9 : 11));
    return { x, y };
  }

  const pad = kind === 'dock' ? 10 : 8;
  const minX = Math.max(8, rect.left + pad);
  const maxX = Math.min(vw - petSize - 8, rect.right - petSize - pad);
  if (maxX < minX) {
    const cx = rect.left + rect.width * 0.5 - petSize * 0.5;
    return {
      x: Math.min(Math.max(8, cx), Math.max(8, vw - petSize - 8)),
      y: Math.max(8, rect.top - petSize + 11),
    };
  }

  const x = minX + (maxX - minX) * ratio;
  const y = Math.max(8, rect.top - petSize + 11);
  return { x, y };
}

function discoverPerches(petSize: number): PerchCandidate[] {
  const candidates: PerchCandidate[] = [];

  // If a modal (e.g. Desktop Settings) is open, only target perches on/inside the modal + screen corners
  const activeModal = document.querySelector<HTMLElement>('[data-spirit-modal="true"]');
  const scopeRoot: ParentNode = activeModal ?? document;

  const els: HTMLElement[] = [];
  if (activeModal && activeModal.hasAttribute('data-spirit-perch')) {
    els.push(activeModal);
  }
  els.push(...Array.from(scopeRoot.querySelectorAll<HTMLElement>('[data-spirit-perch]')));

  for (const el of els) {
    const rawKind = el.getAttribute('data-spirit-perch') as PerchKind | null;
    if (!rawKind || !(rawKind in PERCH_WEIGHT)) continue;

    const rect = el.getBoundingClientRect();
    if (rect.width < 32 || rect.height < 18) continue;

    let ratios: number[];
    if (rawKind === 'fab' || rawKind === 'btn' || rect.width <= 130) {
      ratios = [0.5];
    } else if (rawKind === 'dock' || rawKind === 'toolbar') {
      ratios = rect.width >= 200 ? [0.14, 0.5, 0.86] : [0.22, 0.78];
    } else {
      // Wide bars & cards: perch cleanly near the left or right rim so center labels stay clear
      ratios = [0.1, 0.9];
    }

    const perSpotWeight = PERCH_WEIGHT[rawKind] / ratios.length;
    for (const ratio of ratios) {
      const coords = computeAnchorCoords(el, ratio, petSize);
      if (coords) {
        candidates.push({
          kind: rawKind,
          el,
          ratio,
          x: coords.x,
          y: coords.y,
          weight: perSpotWeight,
        });
      }
    }
  }

  // Always include the 4 real screen safe corners so the spirit can roam the whole screen
  for (let i = 0; i < 4; i++) {
    const c = computeCornerCoords(i, petSize);
    candidates.push({
      kind: 'corner',
      el: null,
      ratio: 0,
      cornerIndex: i,
      x: c.x,
      y: c.y,
      weight: PERCH_WEIGHT.corner / 4,
    });
  }

  return candidates;
}

function pickWeighted(pool: PerchCandidate[]): PerchCandidate {
  const total = pool.reduce((sum, p) => sum + p.weight, 0);
  let r = Math.random() * total;
  for (const p of pool) {
    r -= p.weight;
    if (r <= 0) return p;
  }
  return pool[pool.length - 1];
}

/**
 * 全屏智能落脚灵宠引擎：
 * - 全屏自由飞翔，可落在底部 Dock、圆形写字按钮、功能按钮、搜索栏、分组卡片顶边、设置页元素及屏幕四角
 * - Dock 与主按钮拥有高权重，优先落到顺眼的位置
 * - 实时绑定当前落脚 DOM，页面滚动或缩放不会悬空脱锚；若原落脚元素滚出屏幕，自动优雅起飞换新落脚点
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
    sitDuration: 10,
    anchorEl: null as HTMLElement | null,
    anchorRatio: 0.85,
    anchorCorner: 0 as number | undefined,
    targetEl: null as HTMLElement | null,
    targetRatio: 0.85,
    targetCorner: 0 as number | undefined,
    // Quadratic Bezier flight points
    t: 0,
    duration: 1.5,
    p0x: 24,
    p0y: 120,
    p1x: 120,
    p1y: 60,
    p2x: 200,
    p2y: 200,
    initialized: false,
  });

  const chooseNextPerch = (preferFar = true, preferPrimary = false): PerchCandidate | null => {
    const s = simRef.current;
    const all = discoverPerches(petSize);
    if (!all.length) return null;

    if (preferPrimary) {
      const primaries = all.filter(
        (p) => p.kind === 'dock' || p.kind === 'fab' || p.kind === 'toolbar' || p.kind === 'bar'
      );
      if (primaries.length > 0) return pickWeighted(primaries);
    }

    if (preferFar) {
      const far = all.filter((p) => Math.hypot(p.x - s.x, p.y - s.y) > 65);
      if (far.length > 0) return pickWeighted(far);
    }
    return pickWeighted(all);
  };

  const flyToPerch = (target: PerchCandidate) => {
    const s = simRef.current;
    const dist = Math.hypot(target.x - s.x, target.y - s.y);

    if (dist < 12) {
      s.anchorEl = target.el;
      s.anchorRatio = target.ratio;
      s.anchorCorner = target.cornerIndex;
      s.x = target.x;
      s.y = target.y;
      s.action = 'sit';
      s.timer = 0;
      s.sitDuration = quietMode ? 14 + Math.random() * 10 : 8 + Math.random() * 6;
      return;
    }

    s.targetEl = target.el;
    s.targetRatio = target.ratio;
    s.targetCorner = target.cornerIndex;
    s.p0x = s.x;
    s.p0y = s.y;
    s.p2x = target.x;
    s.p2y = target.y;

    const arcLift = Math.min(130, Math.max(44, dist * 0.34));
    s.p1x = (s.p0x + s.p2x) * 0.5;
    s.p1y = Math.max(12, Math.min(s.p0y, s.p2y) - arcLift);

    s.facing = target.x >= s.x ? 1 : -1;
    s.t = 0;
    s.duration = Math.min(2.1, Math.max(0.85, dist / (opt.calm ? 175 : 225)));
    s.action = 'fly';
    s.timer = 0;
  };

  // Initial placement & graceful re-perch when switching screens / modals
  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(() => {
      const s = simRef.current;
      const target = chooseNextPerch(false, true);
      if (!target) return;

      if (!s.initialized) {
        s.x = target.x;
        s.y = target.y;
        s.anchorEl = target.el;
        s.anchorRatio = target.ratio;
        s.anchorCorner = target.cornerIndex;
        s.initialized = true;
        s.action = 'sit';
        s.timer = 0;
        s.sitDuration = quietMode ? 14 : 9;
        setRender((prev) => ({
          ...prev,
          x: target.x,
          y: target.y,
          action: 'sit',
          airborne: 0,
          ready: true,
        }));
      } else {
        flyToPerch(target);
      }
    }, 160);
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

      const fps = s.action === 'sit' ? 5.5 : opt.calm ? 8.5 : 11;
      if (s.frameAcc >= 1 / fps) {
        s.frameAcc = 0;
        s.frame = (s.frame + 1) % 4;
      }

      let airborne = 0;
      let yOffset = 0;

      if (s.action === 'jump') {
        const live = computeAnchorCoords(s.anchorEl, s.anchorRatio, petSize, s.anchorCorner);
        if (live) {
          s.x = live.x;
          s.y = live.y;
        }
        const p = Math.min(1, s.timer / 0.48);
        const hop = Math.sin(p * Math.PI);
        yOffset = -hop * 20;
        airborne = hop;
        s.tilt = 0;
        if (s.timer >= 0.48) {
          const next = chooseNextPerch(true, false);
          if (next) flyToPerch(next);
          else {
            s.action = 'sit';
            s.timer = 0;
          }
        }
      } else if (s.action === 'fly') {
        const liveDest = computeAnchorCoords(s.targetEl, s.targetRatio, petSize, s.targetCorner);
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
        s.tilt = Math.max(-13, Math.min(13, (dy / (Math.abs(dx) + 6)) * 11 * s.facing));
        airborne = Math.sin(u * Math.PI);

        if (s.t >= 1) {
          s.x = s.p2x;
          s.y = s.p2y;
          s.anchorEl = s.targetEl;
          s.anchorRatio = s.targetRatio;
          s.anchorCorner = s.targetCorner;
          s.tilt = 0;
          s.action = 'sit';
          s.timer = 0;
          s.sitDuration = quietMode ? 14 + Math.random() * 10 : 8 + Math.random() * 6;
        }
      } else {
        // Seated: stick smoothly to the anchored button / Dock / card / corner
        const live = computeAnchorCoords(s.anchorEl, s.anchorRatio, petSize, s.anchorCorner);
        if (live) {
          s.x = live.x;
          s.y = live.y;
        } else {
          // Anchored element scrolled out of view or closed -> take off to a visible perch
          const next = chooseNextPerch(false, true);
          if (next) flyToPerch(next);
        }

        s.tilt = 0;
        if (opt.motion === 'fly') {
          yOffset = Math.sin(s.timer * 2.4) * 2.8 - 2;
          airborne = 0.22;
        }

        if (s.timer >= s.sitDuration) {
          const next = chooseNextPerch(true, false);
          if (next) flyToPerch(next);
          else {
            s.timer = 0;
            s.sitDuration = 10;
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
  const shadowScale = Math.max(0.42, 1 - render.airborne * 0.48);
  const shadowOpacity = Math.max(0.08, 0.28 - render.airborne * 0.18);

  return (
    <div className="fixed inset-0 pointer-events-none z-[60]" aria-hidden="true">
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
        title={`${opt.label}（点一下换个地方落脚）`}
      >
        <div
          className="absolute left-1/2 bottom-[3px] -translate-x-1/2 rounded-full pointer-events-none"
          style={{
            width: petSize * 0.54,
            height: 7,
            background:
              'radial-gradient(ellipse at center, rgba(20, 24, 34, 0.52) 0%, rgba(20, 24, 34, 0) 72%)',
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
