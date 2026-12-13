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
  ratio: number;
  cornerIndex?: number;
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
  const leftX = 12;
  const rightX = Math.max(12, vw - petSize - 14);

  switch (cornerIndex) {
    case 0:
      return { x: rightX, y: bottomY };
    case 1:
      return { x: leftX, y: bottomY };
    case 2:
      return { x: rightX, y: topY };
    default:
      return { x: leftX, y: topY };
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

function discoverPerches(petSize: number): PerchCandidate[] {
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
      ratios = rect.width >= 200 ? [0.14, 0.5, 0.86] : [0.22, 0.78];
    } else {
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

function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * 按物种生态构建自然移动轨迹：
 * - ground（猫/狐/鹿）：同层慢走或轻跳；跨高度先走到最近屏幕边框 -> 贴边慢爬上下 -> 走到落脚点
 * - swim（水母/锦鲤/灵龟/灵鲸）：把整屏当大海，超慢优雅大弧度游弋，绝不跳跃
 * - fly（鸟/蝶/鹤/龙/天马）：舒缓滑翔 + 软着陆停枝，告别“嗖一下”瞬移
 */
function buildRoute(
  motion: 'ground' | 'swim' | 'fly',
  calm: boolean,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  petSize: number
): MoveSegment[] {
  const vw = window.innerWidth;
  const dist = Math.hypot(toX - fromX, toY - fromY);

  if (motion === 'swim') {
    const speed = calm ? 44 : 54;
    const duration = Math.min(7.2, Math.max(2.2, dist / speed));
    const sway = (Math.random() > 0.5 ? 1 : -1) * Math.min(90, Math.max(28, dist * 0.25));
    const ctrlX = Math.min(Math.max(12, (fromX + toX) * 0.5 + sway * 0.45), vw - petSize - 12);
    const ctrlY = Math.max(54, (fromY + toY) * 0.5 - Math.abs(sway) * 0.35);
    return [
      {
        mode: 'swim',
        fromX,
        fromY,
        toX,
        toY,
        ctrlX,
        ctrlY,
        duration,
      },
    ];
  }

  if (motion === 'fly') {
    const speed = calm ? 82 : 102;
    const duration = Math.min(5.2, Math.max(1.7, dist / speed));
    const lift = Math.min(110, Math.max(38, dist * 0.3));
    const ctrlX = (fromX + toX) * 0.5;
    const ctrlY = Math.max(46, Math.min(fromY, toY) - lift);
    return [
      {
        mode: 'fly',
        fromX,
        fromY,
        toX,
        toY,
        ctrlX,
        ctrlY,
        duration,
      },
    ];
  }

  // GROUND (cat / fox / deer): never rocket-jump vertically across the whole screen
  const dy = Math.abs(toY - fromY);
  const dx = Math.abs(toX - fromX);

  // Same horizontal ledge -> calm stroll
  if (dy <= 16) {
    const duration = Math.max(0.9, dx / 78);
    return [
      {
        mode: 'walk',
        fromX,
        fromY,
        toX,
        toY,
        ctrlX: (fromX + toX) * 0.5,
        ctrlY: (fromY + toY) * 0.5,
        duration,
      },
    ];
  }

  // Nearby low step (e.g. Dock <-> adjacent FAB button) -> gentle low hop
  if (dy <= 72 && dx <= 190) {
    const duration = Math.max(0.85, dist / 95);
    return [
      {
        mode: 'hop',
        fromX,
        fromY,
        toX,
        toY,
        ctrlX: (fromX + toX) * 0.5,
        ctrlY: Math.max(48, Math.min(fromY, toY) - Math.min(34, Math.max(18, dy * 0.45))),
        duration,
      },
    ];
  }

  // Large elevation change -> walk to nearest screen border, climb along the frame, then walk onto ledge
  const leftDist = fromX + toX;
  const rightDist = vw - petSize - fromX + (vw - petSize - toX);
  const wallSide: 'left' | 'right' = leftDist <= rightDist ? 'left' : 'right';
  const edgeX = wallSide === 'left' ? -8 : vw - petSize + 8;

  const segments: MoveSegment[] = [];

  // 1. Walk to border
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
      duration: Math.max(0.7, d1 / 82),
    });
  }

  // 2. Climb up or down along the screen border
  const d2 = Math.abs(toY - fromY);
  segments.push({
    mode: 'climb',
    fromX: edgeX,
    fromY,
    toX: edgeX,
    toY,
    ctrlX: edgeX,
    ctrlY: (fromY + toY) * 0.5,
    duration: Math.max(1.2, d2 / 58),
    wallSide,
  });

  // 3. Walk from border onto the target perch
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
      duration: Math.max(0.7, d3 / 82),
    });
  }

  return segments;
}

/**
 * 生态拟真全屏灵宠引擎：
 * - 猫/狐/鹿：同层漫步或轻跳，跨高低落脚点沿屏幕左右边框自然攀爬，绝不违背物理乱飞
 * - 水母/锦鲤/灵龟/灵鲸：把整片屏幕当成大海，超慢速舒缓游弋（水母带轻柔脉冲浮游），绝不蹦跳
 * - 鸟/蝶/鹤/青鸾/应龙：慢速优雅滑翔并软着陆停在 Dock、按钮、设置项或四角边沿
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
    sitDuration: 12,
    anchorEl: null as HTMLElement | null,
    anchorRatio: 0.85,
    anchorCorner: 0 as number | undefined,
    targetEl: null as HTMLElement | null,
    targetRatio: 0.85,
    targetCorner: 0 as number | undefined,
    segments: [] as MoveSegment[],
    segIdx: 0,
    segT: 0,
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
      const far = all.filter((p) => Math.hypot(p.x - s.x, p.y - s.y) > 70);
      if (far.length > 0) return pickWeighted(far);
    }
    return pickWeighted(all);
  };

  const startRouteToPerch = (target: PerchCandidate) => {
    const s = simRef.current;
    const dist = Math.hypot(target.x - s.x, target.y - s.y);

    if (dist < 14) {
      s.anchorEl = target.el;
      s.anchorRatio = target.ratio;
      s.anchorCorner = target.cornerIndex;
      s.x = target.x;
      s.y = target.y;
      s.state = 'sit';
      s.timer = 0;
      s.sitDuration = quietMode ? 15 + Math.random() * 10 : 10 + Math.random() * 8;
      return;
    }

    s.targetEl = target.el;
    s.targetRatio = target.ratio;
    s.targetCorner = target.cornerIndex;
    s.segments = buildRoute(opt.motion, !!opt.calm, s.x, s.y, target.x, target.y, petSize);
    s.segIdx = 0;
    s.segT = 0;
    s.state = 'move';
    s.timer = 0;
  };

  // Initial placement & graceful transition when switching screens / spirit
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
        s.state = 'sit';
        s.timer = 0;
        s.sitDuration = opt.motion === 'swim' ? 5 : quietMode ? 14 : 10;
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
    }, 160);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, sceneKey, spirit, quietMode]);

  // 60fps ecological motion loop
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

      const curSeg = s.state === 'move' ? s.segments[s.segIdx] : null;
      const fps =
        s.state === 'sit'
          ? opt.motion === 'swim'
            ? 4.2
            : 4.8
          : curSeg?.mode === 'swim'
            ? opt.pulse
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
      let row = 1; // 0 = move/fly/swim, 1 = sit/rest, 2 = hop/playful
      let shadowScale = 1;
      let shadowOpacity = 0.25;

      if (s.state === 'playfulHop') {
        // Only ground creatures do a playful little hop when tapped
        const live = computeAnchorCoords(s.anchorEl, s.anchorRatio, petSize, s.anchorCorner);
        if (live) {
          s.x = live.x;
          s.y = live.y;
        }
        const p = Math.min(1, s.timer / 0.5);
        const hop = Math.sin(p * Math.PI);
        yOffset = -hop * 16;
        row = 2;
        s.tilt = 0;
        shadowScale = Math.max(0.55, 1 - hop * 0.4);
        shadowOpacity = Math.max(0.08, 0.25 - hop * 0.14);

        if (s.timer >= 0.5) {
          const next = chooseNextPerch(true, false);
          if (next) startRouteToPerch(next);
          else {
            s.state = 'sit';
            s.timer = 0;
          }
        }
      } else if (s.state === 'move' && curSeg) {
        // Keep final destination synced to live DOM element
        const isLastSeg = s.segIdx === s.segments.length - 1;
        if (isLastSeg) {
          const liveDest = computeAnchorCoords(
            s.targetEl,
            s.targetRatio,
            petSize,
            s.targetCorner
          );
          if (liveDest) {
            curSeg.toX = liveDest.x;
            curSeg.toY = liveDest.y;
          }
        }

        s.segT = Math.min(1, s.segT + dt / Math.max(0.25, curSeg.duration));

        // Species-appropriate easing (never jerky or bullet-fast)
        let u = easeInOutSine(s.segT);
        if (curSeg.mode === 'swim' && opt.pulse) {
          // Gentle jellyfish umbrella pulse: subtle surge and glide
          u = Math.min(1, Math.max(0, s.segT + 0.032 * Math.sin(s.segT * Math.PI * 6)));
        } else if (curSeg.mode === 'fly' && s.segT > 0.72) {
          // Soft gentle landing flare for birds/butterflies
          const tail = (s.segT - 0.72) / 0.28;
          u = 0.78 + 0.22 * easeOutCubic(tail);
        }

        const inv = 1 - u;
        let nextX = inv * inv * curSeg.fromX + 2 * inv * u * curSeg.ctrlX + u * u * curSeg.toX;
        let nextY = inv * inv * curSeg.fromY + 2 * inv * u * curSeg.ctrlY + u * u * curSeg.toY;

        // Subtle organic wave for swimming creatures
        if (curSeg.mode === 'swim') {
          nextY += Math.sin(s.segT * Math.PI * 2) * (opt.pulse ? 9 : 12);
        }

        const dx = nextX - s.x;
        const dy = nextY - s.y;
        s.x = nextX;
        s.y = nextY;

        if (curSeg.mode === 'climb') {
          // 90-degree vertical wall climb: paws pressed flat against screen border, head up/down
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
          // Gentle aquatic drift angle (jellyfish stays nearly upright)
          s.tilt = opt.pulse
            ? Math.max(-7, Math.min(7, dx * 2.2))
            : Math.max(-11, Math.min(11, (dy / (Math.abs(dx) + 10)) * 9 * s.facing));
          row = 0;
          shadowScale = 0.58;
          shadowOpacity = 0.11;
        } else {
          // fly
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
            // Arrived cleanly at perch
            s.anchorEl = s.targetEl;
            s.anchorRatio = s.targetRatio;
            s.anchorCorner = s.targetCorner;
            s.tilt = 0;
            s.state = 'sit';
            s.timer = 0;
            // Swimming creatures pause briefly then keep gently exploring the "ocean";
            // Birds & cats settle comfortably on their perch for longer
            s.sitDuration =
              opt.motion === 'swim'
                ? quietMode
                  ? 7 + Math.random() * 5
                  : 3.5 + Math.random() * 3.5
                : quietMode
                  ? 16 + Math.random() * 10
                  : 10 + Math.random() * 8;
          }
        }
      } else {
        // Seated / hovering at current anchor
        const live = computeAnchorCoords(s.anchorEl, s.anchorRatio, petSize, s.anchorCorner);
        if (live) {
          s.x = live.x;
          s.y = live.y;
        } else {
          const next = chooseNextPerch(false, true);
          if (next) startRouteToPerch(next);
        }

        s.tilt = 0;
        row = opt.motion === 'swim' ? 0 : 1;

        if (opt.motion === 'swim') {
          // Gentle underwater buoyancy bob (never hopping!)
          yOffset = Math.sin(s.timer * (opt.pulse ? 1.7 : 1.3)) * 4.5 - 3;
          s.tilt = Math.sin(s.timer * 1.1) * 2.5;
          shadowScale = 0.62;
          shadowOpacity = 0.12;
        } else {
          shadowScale = 1;
          shadowOpacity = 0.26;
        }

        if (s.timer >= s.sitDuration) {
          const next = chooseNextPerch(true, false);
          if (next) startRouteToPerch(next);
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
        row,
        frame: s.frame,
        shadowScale,
        shadowOpacity,
        ready: true,
      });

      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, spirit, opt.calm, opt.motion, opt.pulse, quietMode]);

  if (!visible || !render.ready) return null;

  const handleTap = () => {
    const s = simRef.current;
    if (opt.motion === 'ground') {
      // Cats/foxes/deer do a cute little hop, then walk/climb to a new perch
      s.state = 'playfulHop';
      s.timer = 0;
    } else {
      // Jellyfish/fish/birds NEVER jump — they smoothly glide or fly off to a new spot
      const next = chooseNextPerch(true, false);
      if (next) startRouteToPerch(next);
    }
  };

  return (
    <div className="fixed inset-0 pointer-events-none z-[60]" aria-hidden="true">
      <div
        className="absolute top-0 left-0 pointer-events-auto cursor-pointer select-none will-change-transform"
        style={{
          width: petSize,
          height: petSize,
          transform: `translate3d(${render.x.toFixed(1)}px, ${render.y.toFixed(1)}px, 0)`,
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
    </div>
  );
};
