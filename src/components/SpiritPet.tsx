import React, { useEffect, useRef, useState } from 'react';
import { getSpiritOption, type SpiritKey } from '../lib/spirits';

interface SpiritSpriteProps {
  spirit: SpiritKey;
  row: number;
  col: number;
  size: number;
  facing?: 1 | -1;
}

export const SpiritSprite: React.FC<SpiritSpriteProps> = ({
  spirit,
  row,
  col,
  size,
  facing = 1,
}) => (
  <div
    style={{
      width: size,
      height: size,
      backgroundImage: `url(/spirits/${spirit}-sheet.webp)`,
      backgroundRepeat: 'no-repeat',
      backgroundSize: `${size * 4}px ${size * 3}px`,
      backgroundPosition: `-${col * size}px -${row * size}px`,
      transform: `scaleX(${facing})`,
      transformOrigin: 'center center',
      filter: 'drop-shadow(0 6px 12px rgba(24, 32, 48, 0.22))',
    }}
    aria-hidden="true"
  />
);

interface SpiritStageProps {
  spirit: SpiritKey;
  size?: number;
  className?: string;
}

/**
 * 轻量安静的灵兽漫步/滑翔轨道，可点击轻跳互动，不打扰正文读写。
 */
export const SpiritStage: React.FC<SpiritStageProps> = ({
  spirit,
  size = 64,
  className = '',
}) => {
  const opt = getSpiritOption(spirit);
  const trackRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{
    x: number;
    y: number;
    facing: 1 | -1;
    action: 'move' | 'sit' | 'jump';
    frame: number;
  }>({ x: 16, y: 0, facing: 1, action: 'move', frame: 0 });

  const stateRef = useRef({
    x: 16,
    facing: 1 as 1 | -1,
    action: 'move' as 'move' | 'sit' | 'jump',
    timer: 0,
    phase: 0,
    frame: 0,
    frameAcc: 0,
  });

  useEffect(() => {
    stateRef.current = {
      x: 16,
      facing: 1,
      action: 'move',
      timer: 0,
      phase: 0,
      frame: 0,
      frameAcc: 0,
    };
  }, [spirit]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = stateRef.current;
      const width = trackRef.current?.clientWidth || 240;
      const maxX = Math.max(24, width - size - 16);

      s.phase += dt;
      s.timer += dt;
      s.frameAcc += dt;

      const fps = s.action === 'sit' ? 5 : opt.calm ? 8 : 11;
      if (s.frameAcc >= 1 / fps) {
        s.frameAcc = 0;
        s.frame = (s.frame + 1) % 4;
      }

      if (s.action === 'jump') {
        if (s.timer >= 0.65) {
          s.action = 'move';
          s.timer = 0;
        }
      } else if (s.action === 'sit') {
        if (s.timer >= 3.2) {
          s.action = 'move';
          s.timer = 0;
        }
      } else {
        const speed = opt.calm ? 22 : opt.motion === 'fly' ? 32 : 28;
        s.x += s.facing * speed * dt;
        if (s.x >= maxX) {
          s.x = maxX;
          s.facing = -1;
          s.action = 'sit';
          s.timer = 0;
        } else if (s.x <= 12) {
          s.x = 12;
          s.facing = 1;
          s.action = 'sit';
          s.timer = 0;
        } else if (s.timer > 6.5) {
          s.action = 'sit';
          s.timer = 0;
        }
      }

      const hoverY =
        s.action === 'jump'
          ? -Math.sin((s.timer / 0.65) * Math.PI) * 14
          : opt.motion === 'fly'
            ? Math.sin(s.phase * 2.4) * 5 - 4
            : 0;

      setState({
        x: s.x,
        y: hoverY,
        facing: s.facing,
        action: s.action,
        frame: s.frame,
      });

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [opt.calm, opt.motion, size]);

  const row = state.action === 'sit' ? 1 : state.action === 'jump' ? 2 : 0;

  return (
    <div
      ref={trackRef}
      className={`relative w-full overflow-hidden select-none cursor-pointer ${className}`}
      style={{ height: size + 8 }}
      onClick={() => {
        stateRef.current.action = 'jump';
        stateRef.current.timer = 0;
      }}
      title={`${opt.label}（点一下互动）`}
    >
      <div
        className="absolute bottom-1 left-0 will-change-transform"
        style={{
          transform: `translate3d(${state.x.toFixed(1)}px, ${state.y.toFixed(1)}px, 0)`,
        }}
      >
        <SpiritSprite spirit={spirit} row={row} col={state.frame} size={size} facing={state.facing} />
      </div>
    </div>
  );
};
