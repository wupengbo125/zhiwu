import React, { useEffect, useRef, useState } from 'react';
import { getSpiritOption, type SpiritKey, type SpiritOption } from '../lib/spirits';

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
  /** Slightly calmer rhythm while actively typing */
  quietMode?: boolean;
}

type PerchKind = 'dock' | 'fab' | 'toolbar' | 'btn' | 'bar' | 'card' | 'frame';

/**
 * Built-in screen frame spots so ground climbers (cats/foxes/deer) can freely
 * stroll along the bottom floor and climb straight up the phone's left/right borders
 * onto the top ledge — WITHOUT needing the user to open any sidebar or settings!
 */
type FrameSpotId =
  | 'floor-left'
  | 'floor-right'
  | 'top-left'
  | 'top-right'
  | 'wall-left-mid'
  | 'wall-right-mid';

interface PerchCandidate {
  kind: PerchKind;
  el: HTMLElement | null;
  ratio: number;
  frameSpot?: FrameSpotId;
  x: number;
  y: number;
  weight: number;
}

type SegmentMode = 'walk' | 'climb' | 'hop' | 'swim' | 'fly';

interface MoveSegment {
  mode: SegmentMode;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  ctrlX: number;
  ctrlY: number;
  duration: number;
  wallSide?: 'left' | 'right';
}

const PERCH_WEIGHT: Record<PerchKind, number> = {
  dock: 4.2,
  fab: 3.6,
  toolbar: 3.2,
  btn: 2.8,
  bar: 2.4,
  card: 2.0,
  frame: 3.6, // High enough that frame borders/top ledge are always actively explored
};

function getHeaderBottomY(): number {
  const headers = Array.from(document.querySelectorAll<HTMLElement>('header'));
  let maxBottom = 56;
  for (const h of headers) {
    const r = h.getBoundingClientRect();
    if (r.width > 120 && r.height > 24 && r.top >= -4 && r.bottom <= 120) {
      maxBottom = Math.max(maxBottom, r.bottom);
    }
  }
  return maxBottom;
}

function getFloorY(petSize: number): number {
  const vh = window.innerHeight;
  // If an editor toolbar or dock sits at the bottom, use its top rim as the floor
  const bottomBar = document.querySelector<HTMLElement>(
    '[data-spirit-perch="toolbar"], [data-spirit-perch="dock"]'
  );
  if (bottomBar) {
    const r = bottomBar.getBoundingClientRect();
    if (r.width > 120 && r.top > vh * 0.65 && r.top < vh) {
      return Math.max(64, r.top - petSize + 11);
    }
  }
  return Math.max(64, vh - petSize - 6);
}

function computeFrameSpotCoords(
  spot: FrameSpotId,
  petSize: number
): { x: number; y: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const headerBottom = getHeaderBottomY();
  const floorY = getFloorY(petSize);
  const topLedgeY = Math.max(54, headerBottom + 4);
  const midWallY = Math.max(topLedgeY + 60, Math.min(floorY - 80, vh * 0.42));

  switch (spot) {
    case 'floor-left':
      return { x: 16, y: floorY };
    case 'floor-right':
      return { x: Math.max(16, vw - petSize - 18), y: floorY };
    case 'top-left':
      return { x: 14, y: topLedgeY };
    case 'top-right':
      return { x: Math.max(14, vw - petSize - 16), y: topLedgeY };
    case 'wall-left-mid':
      return { x: -8, y: midWallY };
    case 'wall-right-mid':
      return { x: vw - petSize + 8, y: midWallY };
  }
}

function computeAnchorCoords(
  el: HTMLElement | null,
  ratio: number,
  petSize: number,
  frameSpot?: FrameSpotId
): { x: number; y: number } | null {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  if (!el) {
    return computeFrameSpotCoords(frameSpot ?? 'floor-right', petSize);
  }

  if (!el.isConnected) return null;
  const rect = el.getBoundingClientRect();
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

function discoverPerches(petSize: number, motion: SpiritOption['motion']): PerchCandidate[] {
  const candidates: PerchCandidate[] = [];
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
      ratios = rect.width >= 200 ? [0.16, 0.84] : [0.22, 0.78];
    } else {
      ratios = [0.12, 0.88];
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

  // Natural screen perimeter spots (always active even on a clean blank note page!)
  const frameSpots: FrameSpotId[] =
    motion === 'ground'
      ? ['floor-left', 'floor-right', 'top-left', 'top-right', 'wall-left-mid', 'wall-right-mid']
      : ['floor-left', 'floor-right', 'top-left', 'top-right'];

  // Give top/wall spots generous weight so ground pets actively climb the phone frame on their own
  for (const spot of frameSpots) {
    const c = computeFrameSpotCoords(spot, petSize);
    const isHighOrWall = spot.startsWith('top-') || spot.startsWith('wall-');
    candidates.push({
      kind: 'frame',
      el: null,
      ratio: 0,
      frameSpot: spot,
      x: c.x,
      y: c.y,
      weight: (PERCH_WEIGHT.frame / frameSpots.length) * (isHighOrWall ? 1.55 : 0.9),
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

function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * 按物种生态构建自然移动轨迹：
 * - ground（猫/狐/鹿）：同层慢走或轻跳；跨高度顺着手机/屏幕左右边框90度垂直贴边攀爬
 * - swim（水母/锦鲤/灵龟/灵鲸）：全屏当大海，超慢优雅大弧度游弋，绝不跳跃
 * - fly（鸟/蝶/鹤/龙/天马）：舒缓滑翔 + 软着陆停枝
 */
function buildRoute(
  opt: SpiritOption,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  petSize: number
): MoveSegment[] {
  const vw = window.innerWidth;
  const dist = Math.hypot(toX - fromX, toY - fromY);
  const { moveSpeed, climbSpeed = 54 } = opt.behavior;

  if (opt.motion === 'swim') {
    const duration = Math.min(7.5, Math.max(2.4, dist / moveSpeed));
    const sway = (Math.random() > 0.5 ? 1 : -1) * Math.min(92, Math.max(28, dist * 0.25));
    const ctrlX = Math.min(Math.max(12, (fromX + toX) * 0.5 + sway * 0.45), vw - petSize - 12);
    const ctrlY = Math.max(54, (fromY + toY) * 0.5 - Math.abs(sway) * 0.35);
    return [{ mode: 'swim', fromX, fromY, toX, toY, ctrlX, ctrlY, duration }];
  }

  if (opt.motion === 'fly') {
    const duration = Math.min(5.4, Math.max(1.8, dist / moveSpeed));
    const lift = Math.min(115, Math.max(40, dist * 0.3));
    const ctrlX = (fromX + toX) * 0.5;
    const ctrlY = Math.max(46, Math.min(fromY, toY) - lift);
    return [{ mode: 'fly', fromX, fromY, toX, toY, ctrlX, ctrlY, duration }];
  }

  // GROUND (cat / fox / deer)
  const dy = Math.abs(toY - fromY);
  const dx = Math.abs(toX - fromX);

  // Already on the same vertical wall? Climb directly along that wall!
  const leftEdgeX = -8;
  const rightEdgeX = vw - petSize + 8;
  if (Math.abs(fromX - leftEdgeX) <= 14 && Math.abs(toX - leftEdgeX) <= 14 && dy > 16) {
    return [
      {
        mode: 'climb',
        fromX: leftEdgeX,
        fromY,
        toX: leftEdgeX,
        toY,
        ctrlX: leftEdgeX,
        ctrlY: (fromY + toY) * 0.5,
        duration: Math.max(1.2, dy / climbSpeed),
        wallSide: 'left',
      },
    ];
  }
  if (Math.abs(fromX - rightEdgeX) <= 14 && Math.abs(toX - rightEdgeX) <= 14 && dy > 16) {
    return [
      {
        mode: 'climb',
        fromX: rightEdgeX,
        fromY,
        toX: rightEdgeX,
        toY,
        ctrlX: rightEdgeX,
        ctrlY: (fromY + toY) * 0.5,
        duration: Math.max(1.2, dy / climbSpeed),
        wallSide: 'right',
      },
    ];
  }

  // Same horizontal ledge -> calm stroll
  if (dy <= 16) {
    return [
      {
        mode: 'walk',
        fromX,
        fromY,
        toX,
        toY,
        ctrlX: (fromX + toX) * 0.5,
        ctrlY: (fromY + toY) * 0.5,
        duration: Math.max(0.9, dx / moveSpeed),
      },
    ];
  }

  // Nearby low step -> gentle low hop
  if (dy <= 70 && dx <= 185) {
    return [
      {
        mode: 'hop',
        fromX,
        fromY,
        toX,
        toY,
        ctrlX: (fromX + toX) * 0.5,
        ctrlY: Math.max(48, Math.min(fromY, toY) - Math.min(32, Math.max(18, dy * 0.42))),
        duration: Math.max(0.85, dist / (moveSpeed + 18)),
      },
    ];
  }

  // Vertical elevation change -> walk to nearest phone border -> 90° vertical climb -> step onto target ledge
  const leftDist = Math.abs(fromX - leftEdgeX) + Math.abs(toX - leftEdgeX);
  const rightDist = Math.abs(fromX - rightEdgeX) + Math.abs(toX - rightEdgeX);
  const wallSide: 'left' | 'right' = leftDist <= rightDist ? 'left' : 'right';
  const edgeX = wallSide === 'left' ? leftEdgeX : rightEdgeX;

  const segments: MoveSegment[] = [];

  const d1 = Math.abs(edgeX - fromX);
  if (d1 > 10) {
    segments.push({
      mode: 'walk',
      fromX,
      fromY,
      toX: edgeX,
      toY: fromY,
      ctrlX: (fromX + edgeX) * 0.5,
      ctrlY: fromY,
      duration: Math.max(0.7, d1 / moveSpeed),
    });
  }

  segments.push({
    mode: 'climb',
    fromX: edgeX,
    fromY,
    toX: edgeX,
    toY,
    ctrlX: edgeX,
    ctrlY: (fromY + toY) * 0.5,
    duration: Math.max(1.2, dy / climbSpeed),
    wallSide,
  });

  const d3 = Math.abs(toX - edgeX);
  if (d3 > 10) {
    segments.push({
      mode: 'walk',
      fromX: edgeX,
      fromY: toY,
      toX,
      toY,
      ctrlX: (edgeX + toX) * 0.5,
      ctrlY: toY,
      duration: Math.max(0.7, d3 / moveSpeed),
    });
  }

  return segments;
}

function randomRest(opt: SpiritOption, quietMode: boolean): number {
  const [min, max] = opt.behavior.restRange;
  const base = min + Math.random() * (max - min);
  return quietMode ? base * 1.15 : base;
}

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
    row: 1,
    frame: 0,
    shadowScale: 1,
    shadowOpacity: 0.24,
    ready: false,
  });

  const simRef = useRef({
    x: 24,
    y: 120,
    facing: 1 as 1 | -1,
    tilt: 0,
    state: 'sit' as 'sit' | 'move' | 'playfulHop',
    frame: 0,
    frameAcc: 0,
    timer: 0,
    sitDuration: 5,
    anchorEl: null as HTMLElement | null,
    anchorRatio: 0.85,
    anchorFrame: 'floor-right' as FrameSpotId | undefined,
    targetEl: null as HTMLElement | null,
    targetRatio: 0.85,
    targetFrame: 'floor-right' as FrameSpotId | undefined,
    segments: [] as MoveSegment[],
    segIdx: 0,
    segT: 0,
    initialized: false,
  });

  const chooseNextPerch = (preferFar = true, preferFloorStart = false): PerchCandidate | null => {
    const s = simRef.current;
    const all = discoverPerches(petSize, opt.motion);
    if (!all.length) return null;

    if (preferFloorStart) {
      const starts = all.filter(
        (p) =>
          p.kind === 'dock' ||
          p.kind === 'toolbar' ||
          p.kind === 'fab' ||
          p.frameSpot === 'floor-right' ||
          p.frameSpot === 'floor-left'
      );
      if (starts.length > 0) return pickWeighted(starts);
    }

    if (preferFar) {
      const far = all.filter((p) => Math.hypot(p.x - s.x, p.y - s.y) > 90);
      if (far.length > 0) return pickWeighted(far);
    }
    return pickWeighted(all);
  };

  const startRouteToPerch = (target: PerchCandidate) => {
    const s = simRef.current;
    const dist = Math.hypot(target.x - s.x, target.y - s.y);
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (dist < 14 || reducedMotion) {
      s.anchorEl = target.el;
      s.anchorRatio = target.ratio;
      s.anchorFrame = target.frameSpot;
      s.x = target.x;
      s.y = target.y;
      s.tilt = 0;
      s.state = 'sit';
      s.timer = 0;
      s.sitDuration = randomRest(opt, quietMode);
      if (reducedMotion) {
        setRender((prev) => ({
          ...prev,
          x: target.x,
          y: target.y,
          tilt: 0,
          row: 1,
          shadowScale: 1,
          shadowOpacity: 0.26,
          ready: true,
        }));
      }
      return;
    }

    s.targetEl = target.el;
    s.targetRatio = target.ratio;
    s.targetFrame = target.frameSpot;
    s.segments = buildRoute(opt, s.x, s.y, target.x, target.y, petSize);
    s.segIdx = 0;
    s.segT = 0;
    s.state = 'move';
    s.timer = 0;
  };

  // Initial placement & transition when switching screens / species
  useEffect(() => {
    if (!visible) {
      simRef.current.anchorEl = null;
      simRef.current.targetEl = null;
      return;
    }
    const timer = window.setTimeout(() => {
      const s = simRef.current;
      const target = chooseNextPerch(false, !s.initialized);
      if (!target) return;

      if (!s.initialized) {
        s.x = target.x;
        s.y = target.y;
        s.anchorEl = target.el;
        s.anchorRatio = target.ratio;
        s.anchorFrame = target.frameSpot;
        s.initialized = true;
        s.state = 'sit';
        s.timer = 0;
        // Start exploring relatively soon after opening the app so it feels alive right away
        s.sitDuration = opt.motion === 'swim' ? 2.5 : 4.5;
        setRender((prev) => ({
          ...prev,
          x: target.x,
          y: target.y,
          row: 1,
          ready: true,
        }));
      } else {
        startRouteToPerch(target);
      }
    }, 150);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, sceneKey, spirit]);

  // 60fps ecological motion loop
  useEffect(() => {
    if (!visible) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    let raf = 0;
    let last = performance.now();

    let lastRendered = {
      x: Number.NaN,
      y: Number.NaN,
      facing: 0,
      tilt: Number.NaN,
      row: -1,
      frame: -1,
      shadowScale: Number.NaN,
      shadowOpacity: Number.NaN,
    };
    let anchorCheckAcc = 0;

    const step = (now: number) => {
      if (document.hidden) {
        last = now;
        raf = 0;
        return;
      }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = simRef.current;
      if (!s.initialized) {
        raf = requestAnimationFrame(step);
        return;
      }

      s.timer += dt;
      s.frameAcc += dt;

      const curSeg = s.state === 'move' ? s.segments[s.segIdx] : null;
      const fps =
        s.state === 'sit'
          ? opt.motion === 'swim'
            ? 4.2
            : 4.8
          : curSeg?.mode === 'swim'
            ? opt.behavior.pulse
              ? 5.2
              : 6.5
            : curSeg?.mode === 'climb'
              ? 7.5
              : opt.calm
                ? 7.5
                : 9.5;

      if (s.frameAcc >= 1 / fps) {
        s.frameAcc = 0;
        s.frame = (s.frame + 1) % 4;
      }

      let yOffset = 0;
      let row = 1;
      let shadowScale = 1;
      let shadowOpacity = 0.25;

      if (s.state === 'playfulHop') {
        const live = computeAnchorCoords(s.anchorEl, s.anchorRatio, petSize, s.anchorFrame);
        if (live) {
          s.x = live.x;
          s.y = live.y;
        }
        const p = Math.min(1, s.timer / 0.48);
        const hop = Math.sin(p * Math.PI);
        yOffset = -hop * 16;
        row = 2;
        s.tilt = 0;
        shadowScale = Math.max(0.55, 1 - hop * 0.4);
        shadowOpacity = Math.max(0.08, 0.25 - hop * 0.14);

        if (s.timer >= 0.48) {
          const next = chooseNextPerch(true, false);
          if (next) startRouteToPerch(next);
          else {
            s.state = 'sit';
            s.timer = 0;
          }
        }
      } else if (s.state === 'move' && curSeg) {
        const isLastSeg = s.segIdx === s.segments.length - 1;
        if (isLastSeg) {
          const liveDest = computeAnchorCoords(s.targetEl, s.targetRatio, petSize, s.targetFrame);
          if (liveDest) {
            curSeg.toX = liveDest.x;
            curSeg.toY = liveDest.y;
          }
        }

        s.segT = Math.min(1, s.segT + dt / Math.max(0.25, curSeg.duration));

        let u = easeInOutSine(s.segT);
        if (curSeg.mode === 'swim' && opt.behavior.pulse) {
          u = Math.min(1, Math.max(0, s.segT + 0.032 * Math.sin(s.segT * Math.PI * 6)));
        } else if (curSeg.mode === 'fly' && s.segT > 0.72) {
          const tail = (s.segT - 0.72) / 0.28;
          u = 0.78 + 0.22 * easeOutCubic(tail);
        }

        const inv = 1 - u;
        let nextX = inv * inv * curSeg.fromX + 2 * inv * u * curSeg.ctrlX + u * u * curSeg.toX;
        let nextY = inv * inv * curSeg.fromY + 2 * inv * u * curSeg.ctrlY + u * u * curSeg.toY;

        if (curSeg.mode === 'swim') {
          nextY += Math.sin(s.segT * Math.PI * 2) * (opt.behavior.waveAmp ?? 10);
        } else if (curSeg.mode === 'fly' && (opt.behavior.waveAmp ?? 0) >= 10) {
          // Gentle butterfly/moth flutter
          nextY += Math.sin(s.segT * Math.PI * 4) * 6;
        }

        const dx = nextX - s.x;
        const dy = nextY - s.y;
        s.x = nextX;
        s.y = nextY;

        if (curSeg.mode === 'climb') {
          const goingUp = curSeg.toY < curSeg.fromY;
          if (curSeg.wallSide === 'left') {
            s.facing = goingUp ? -1 : 1;
            s.tilt = (goingUp ? -90 : 90) + Math.sin(s.timer * 10) * 3;
          } else {
            s.facing = goingUp ? 1 : -1;
            s.tilt = (goingUp ? -90 : 90) + Math.sin(s.timer * 10) * 3;
          }
          row = 0;
          shadowScale = 0;
          shadowOpacity = 0;
        } else if (curSeg.mode === 'walk') {
          if (Math.abs(dx) > 0.15) s.facing = dx >= 0 ? 1 : -1;
          s.tilt = Math.sin(s.timer * 9) * 2.2;
          yOffset = -Math.abs(Math.sin(s.timer * 9)) * 2;
          row = 0;
          shadowScale = 0.94;
          shadowOpacity = 0.24;
        } else if (curSeg.mode === 'hop') {
          if (Math.abs(dx) > 0.15) s.facing = dx >= 0 ? 1 : -1;
          const arc = Math.sin(u * Math.PI);
          s.tilt = Math.max(-10, Math.min(10, (dy / (Math.abs(dx) + 8)) * 7 * s.facing));
          row = 2;
          shadowScale = Math.max(0.5, 1 - arc * 0.45);
          shadowOpacity = Math.max(0.08, 0.24 - arc * 0.15);
        } else if (curSeg.mode === 'swim') {
          if (Math.abs(dx) > 0.15) s.facing = dx >= 0 ? 1 : -1;
          s.tilt = opt.behavior.pulse
            ? Math.max(-7, Math.min(7, dx * 2.2))
            : Math.max(-11, Math.min(11, (dy / (Math.abs(dx) + 10)) * 9 * s.facing));
          row = 0;
          shadowScale = 0.58;
          shadowOpacity = 0.11;
        } else {
          if (Math.abs(dx) > 0.15) s.facing = dx >= 0 ? 1 : -1;
          const arc = Math.sin(u * Math.PI);
          s.tilt = Math.max(-12, Math.min(12, (dy / (Math.abs(dx) + 10)) * 9 * s.facing));
          row = 0;
          shadowScale = Math.max(0.42, 1 - arc * 0.48);
          shadowOpacity = Math.max(0.08, 0.24 - arc * 0.16);
        }

        if (s.segT >= 1) {
          s.x = curSeg.toX;
          s.y = curSeg.toY;
          if (s.segIdx + 1 < s.segments.length) {
            s.segIdx += 1;
            s.segT = 0;
          } else {
            s.anchorEl = s.targetEl;
            s.anchorRatio = s.targetRatio;
            s.anchorFrame = s.targetFrame;
            s.tilt = 0;
            s.state = 'sit';
            s.timer = 0;
            s.sitDuration = randomRest(opt, quietMode);
          }
        }
      } else {
        anchorCheckAcc += dt;
        if (anchorCheckAcc >= 0.25) {
          anchorCheckAcc = 0;
          const live = computeAnchorCoords(s.anchorEl, s.anchorRatio, petSize, s.anchorFrame);
          if (live) {
            s.x = live.x;
            s.y = live.y;
          } else {
            const next = chooseNextPerch(false, false);
            if (next) startRouteToPerch(next);
          }
        }

        // If perched mid-wall on left/right phone frame, keep clinging cleanly to the border!
        if (opt.motion === 'ground' && s.anchorFrame === 'wall-left-mid') {
          s.facing = -1;
          s.tilt = -90;
          row = 1;
          shadowScale = 0;
          shadowOpacity = 0;
        } else if (opt.motion === 'ground' && s.anchorFrame === 'wall-right-mid') {
          s.facing = 1;
          s.tilt = -90;
          row = 1;
          shadowScale = 0;
          shadowOpacity = 0;
        } else if (opt.motion === 'swim') {
          row = 0;
          yOffset = Math.sin(s.timer * (opt.behavior.pulse ? 1.7 : 1.3)) * 4.5 - 3;
          s.tilt = Math.sin(s.timer * 1.1) * 2.5;
          shadowScale = 0.62;
          shadowOpacity = 0.12;
        } else {
          s.tilt = 0;
          row = 1;
          shadowScale = 1;
          shadowOpacity = 0.26;
        }

        if (s.timer >= s.sitDuration) {
          const next = chooseNextPerch(true, false);
          if (next) startRouteToPerch(next);
          else {
            s.timer = 0;
            s.sitDuration = randomRest(opt, quietMode);
          }
        }
      }

      const qx = Math.round(s.x * 2) / 2;
      const qy = Math.round((s.y + yOffset) * 2) / 2;
      const qtilt = Math.round(s.tilt * 2) / 2;
      const qss = Math.round(shadowScale * 100) / 100;
      const qso = Math.round(shadowOpacity * 100) / 100;

      if (
        qx !== lastRendered.x ||
        qy !== lastRendered.y ||
        s.facing !== lastRendered.facing ||
        qtilt !== lastRendered.tilt ||
        row !== lastRendered.row ||
        s.frame !== lastRendered.frame ||
        qss !== lastRendered.shadowScale ||
        qso !== lastRendered.shadowOpacity
      ) {
        lastRendered = {
          x: qx,
          y: qy,
          facing: s.facing,
          tilt: qtilt,
          row,
          frame: s.frame,
          shadowScale: qss,
          shadowOpacity: qso,
        };
        setRender({
          x: qx,
          y: qy,
          facing: s.facing,
          tilt: qtilt,
          row,
          frame: s.frame,
          shadowScale: qss,
          shadowOpacity: qso,
          ready: true,
        });
      }

      raf = requestAnimationFrame(step);
    };

    const onVisibility = () => {
      if (!document.hidden && raf === 0) {
        last = performance.now();
        raf = requestAnimationFrame(step);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    raf = requestAnimationFrame(step);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (raf) cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, spirit, quietMode]);

  if (!visible || !render.ready) return null;

  const handleTap = () => {
    const s = simRef.current;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const clingingWall =
      s.anchorFrame === 'wall-left-mid' || s.anchorFrame === 'wall-right-mid';
    if (!reducedMotion && opt.motion === 'ground' && s.state === 'sit' && !clingingWall) {
      s.state = 'playfulHop';
      s.timer = 0;
    } else {
      const next = chooseNextPerch(true, false);
      if (next) startRouteToPerch(next);
    }
  };

  const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
  const bottomOffsetY = render.y - (viewportHeight - petSize);

  return (
    <div
      className="fixed bottom-0 left-0 z-[25] pointer-events-auto cursor-pointer select-none will-change-transform"
      aria-hidden="true"
      style={{
        width: petSize,
        height: petSize,
        transform: `translate3d(${render.x.toFixed(1)}px, ${bottomOffsetY.toFixed(1)}px, 0)`,
      }}
      onClick={handleTap}
      title={`${opt.label}（点一下换个地方）`}
    >
        <div
          className="absolute left-1/2 bottom-[3px] -translate-x-1/2 rounded-full pointer-events-none"
          style={{
            width: petSize * 0.54,
            height: 7,
            background:
              'radial-gradient(ellipse at center, rgba(20, 24, 34, 0.52) 0%, rgba(20, 24, 34, 0) 72%)',
            opacity: render.shadowOpacity,
            transform: `translateX(-50%) scale(${render.shadowScale.toFixed(2)})`,
          }}
        />
      <SpiritSprite
        spirit={spirit}
        row={render.row}
        col={render.frame}
        size={petSize}
        facing={render.facing}
        tiltDeg={render.tilt}
      />
    </div>
  );
};
