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
  /** Quiet corner mode when actively typing on mobile */
  quietMode?: boolean;
}

interface PerchTarget {
  x: number;
  y: number;
}

function discoverPerches(petSize: number, quietMode: boolean): PerchTarget[] {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const targets: PerchTarget[] = [];

  if (!quietMode) {
    const els = Array.from(document.querySelectorAll<HTMLElement>('[data-spirit-perch]'));
    for (const el of els) {
      const rect = el.getBoundingClientRect();
      // Must be visible inside viewport with room above it for the pet
      if (
        rect.width < 44 ||
        rect.height < 20 ||
        rect.top < 54 ||
        rect.top > vh - 24 ||
        rect.left < -10 ||
        rect.right > vw + 10
      ) {
        continue;
      }

      const kind = el.getAttribute('data-spirit-perch');
      const minX = Math.max(8, rect.left + 8);
      const maxX = Math.min(vw - petSize - 8, rect.right - petSize - 8);
      if (maxX < minX) continue;

      const perchY = rect.top - petSize + 10;
      if (perchY < 8) continue;

      // Pick 1–2 landing spots along the top edge of this element
      if (kind === 'dock' || rect.width > 200) {
        targets.push({ x: minX + (maxX - minX) * 0.14, y: perchY });
        targets.push({ x: minX + (maxX - minX) * 0.84, y: perchY });
      } else {
        targets.push({ x: (minX + maxX) * 0.5, y: perchY });
      }
    }
  }

  // Always include calm screen edge / corner perches so the spirit can roam anywhere
  targets.push(
    { x: Math.max(12, vw - petSize - 16), y: Math.max(68, vh - petSize - 110) },
    { x: 14, y: Math.max(68, vh - petSize - 110) },
    { x: Math.max(12, vw - petSize - 18), y: 68 }
  );

  return targets;
}

/**
 * 全屏自由漫游灵宠引擎：
 * - 无方框裁剪、底部柔和椭圆投影，随跳跃/飞行自然淡化
 * - 自动识别当前屏幕上的 Dock、按钮、卡片、边角（[data-spirit-perch]）并沿平滑弧线飞落
 * - 点击灵宠可轻跳并换一个新的落脚点
 */
export const FloatingSpirit: React.FC<FloatingSpiritProps> = ({
  spirit,
  visible,
  sceneKey,
  quietMode = false,
}) => {
  const petSize = 62;
  const opt = getSpiritOption(spirit);

  const [render, setRender] = useState({
    x: 24,
    y: 120,
    facing: 1 as 1 | -1,
    tilt: 0,
    action: 'sit' as 'fly' | 'sit' | 'jump',
    frame: 0,
    airborne: 0, // 0 = perched on surface, 1 = high in air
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
    sitDuration: 4.5,
    // Quadratic Bezier flight points
    t: 0,
    duration: 1.8,
    p0x: 24,
    p0y: 120,
    p1x: 120,
    p1y: 60,
    p2x: 200,
    p2y: 200,
    initialized: false,
  });

  const launchToNewPerch = (preferFar = true) => {
    const s = simRef.current;
    const perches = discoverPerches(petSize, quietMode);
    if (!perches.length) return;

    const far = preferFar
      ? perches.filter((p) => Math.hypot(p.x - s.x, p.y - s.y) > 75)
      : perches;
    const pool = far.length > 0 ? far : perches;
    const target = pool[Math.floor(Math.random() * pool.length)];

    s.p0x = s.x;
    s.p0y = s.y;
    s.p2x = target.x;
    s.p2y = target.y;

    const dist = Math.hypot(target.x - s.x, target.y - s.y);
    const arcLift = Math.min(130, Math.max(48, dist * 0.34));
    s.p1x = (s.p0x + s.p2x) * 0.5;
    s.p1y = Math.max(12, Math.min(s.p0y, s.p2y) - arcLift);

    s.facing = target.x >= s.x ? 1 : -1;
    s.t = 0;
    s.duration = Math.min(2.4, Math.max(1.05, dist / (opt.calm ? 160 : 210)));
    s.action = 'fly';
    s.timer = 0;
  };

  // Initial placement & re-perch when switching screens or spirit
  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(() => {
      const s = simRef.current;
      if (!s.initialized) {
        const perches = discoverPerches(petSize, quietMode);
        const first = perches[0] || { x: window.innerWidth - petSize - 20, y: 120 };
        s.x = first.x;
        s.y = first.y;
        s.initialized = true;
        s.action = 'sit';
        s.timer = 0;
        s.sitDuration = 3.5;
        setRender((prev) => ({ ...prev, x: first.x, y: first.y, action: 'sit', airborne: 0 }));
      } else {
        launchToNewPerch(false);
      }
    }, 220);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, sceneKey, spirit, quietMode]);

  // Keep inside viewport on resize
  useEffect(() => {
    if (!visible) return;
    const onResize = () => {
      const s = simRef.current;
      s.x = Math.min(Math.max(8, s.x), Math.max(8, window.innerWidth - petSize - 8));
      s.y = Math.min(Math.max(12, s.y), Math.max(12, window.innerHeight - petSize - 12));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [visible]);

  // 60fps animation loop
  useEffect(() => {
    if (!visible) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    let raf = 0;
    let last = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = simRef.current;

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
        const p = Math.min(1, s.timer / 0.55);
        const hop = Math.sin(p * Math.PI);
        yOffset = -hop * 22;
        airborne = hop;
        s.tilt = 0;
        if (s.timer >= 0.55) {
          launchToNewPerch(true);
        }
      } else if (s.action === 'fly') {
        s.t = Math.min(1, s.t + dt / s.duration);
        // Smooth easeInOutCubic
        const u = s.t < 0.5 ? 4 * s.t * s.t * s.t : 1 - Math.pow(-2 * s.t + 2, 3) / 2;
        const inv = 1 - u;

        const nextX = inv * inv * s.p0x + 2 * inv * u * s.p1x + u * u * s.p2x;
        const nextY = inv * inv * s.p0y + 2 * inv * u * s.p1y + u * u * s.p2y;

        const dx = nextX - s.x;
        const dy = nextY - s.y;
        s.x = nextX;
        s.y = nextY;
        if (Math.abs(dx) > 0.2) s.facing = dx >= 0 ? 1 : -1;
        s.tilt = Math.max(-14, Math.min(14, (dy / (Math.abs(dx) + 6)) * 12 * s.facing));
        airborne = Math.sin(u * Math.PI);

        if (s.t >= 1) {
          s.x = s.p2x;
          s.y = s.p2y;
          s.tilt = 0;
          s.action = 'sit';
          s.timer = 0;
          s.sitDuration = quietMode ? 12 + Math.random() * 8 : 5 + Math.random() * 5;
        }
      } else {
        // Sitting / gently bobbing on perch
        s.tilt = 0;
        if (opt.motion === 'fly') {
          yOffset = Math.sin(s.timer * 2.4) * 3 - 2;
          airborne = 0.25;
        }
        if (s.timer >= s.sitDuration) {
          launchToNewPerch(true);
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
      });

      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, spirit, opt.calm, opt.motion, quietMode]);

  if (!visible) return null;

  const row = render.action === 'sit' ? 1 : render.action === 'jump' ? 2 : 0;
  const shadowScale = Math.max(0.42, 1 - render.airborne * 0.48);
  const shadowOpacity = Math.max(0.08, 0.28 - render.airborne * 0.18);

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
        title={`${opt.label}（点一下换个地方落脚）`}
      >
        {/* 柔和椭圆投影（无方框裁剪，随起跳/飞行自然缩放淡化） */}
        <div
          className="absolute left-1/2 bottom-[3px] -translate-x-1/2 rounded-full pointer-events-none"
          style={{
            width: petSize * 0.56,
            height: 8,
            background: 'radial-gradient(ellipse at center, rgba(20, 24, 34, 0.55) 0%, rgba(20, 24, 34, 0) 72%)',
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
