import React, { useEffect, useRef, useState } from 'react';
import {
  animate,
  motion,
  useMotionValue,
  useSpring,
  useTransform,
  type MotionValue,
} from 'framer-motion';

export interface SwipeAction {
  key: string;
  label: string;
  confirmLabel?: string;
  icon: React.ReactNode;
  tone: 'blue' | 'amber' | 'red' | 'neutral';
  onAction: () => void;
}

interface SwipeRowProps {
  id: string;
  isOpen: boolean;
  onOpenChange: (id: string | null) => void;
  actions: SwipeAction[];
  desktopActions?: React.ReactNode;
  roundedClass?: string;
  disabled?: boolean;
  children: React.ReactNode;
}

const ACTION_SLOT_WIDTH = 66;

const TONE_BG: Record<SwipeAction['tone'], string> = {
  blue: 'bg-[#007AFF] text-white shadow-[0_6px_16px_rgba(0,122,255,0.32)]',
  amber: 'bg-amber-400 text-white shadow-[0_6px_16px_rgba(245,158,11,0.34)]',
  red: 'bg-[#FF3B30] text-white shadow-[0_6px_16px_rgba(255,59,48,0.34)]',
  neutral: 'bg-paper-ink text-paper-bg shadow-[0_6px_14px_rgba(0,0,0,0.18)]',
};

interface SwipePillProps {
  action: SwipeAction;
  index: number;
  total: number;
  revealWidth: number;
  x: MotionValue<number>;
  isConfirming: boolean;
  onPress: () => void;
}

/**
 * 单个 Q 弹按钮：
 * 使用 Framer Motion 欠阻尼弹簧（useSpring）驱动 scale，
 * 手指左滑越过错峰阈值时，按钮从右往左依次真实弹跳放大（0.01 -> 1.15 -> 1.0），互不粘连。
 */
const SwipePill: React.FC<SwipePillProps> = ({
  action,
  index,
  total,
  revealWidth,
  x,
  isConfirming,
  onPress,
}) => {
  const reverseIdx = total - 1 - index; // 0 = 最右侧按钮（最先弹出）
  const step = total >= 3 ? 0.24 : 0.3;
  const startThreshold = -(revealWidth * (0.08 + reverseIdx * step));
  const fullThreshold = -(revealWidth * Math.min(0.95, 0.36 + reverseIdx * step));

  const targetScale = useTransform(x, [startThreshold, fullThreshold], [0.01, 1]);
  const springScale = useSpring(targetScale, {
    stiffness: 500,
    damping: 16,
    mass: 0.6,
  });

  const targetOpacity = useTransform(x, [startThreshold, startThreshold - 16], [0, 1]);
  const springOpacity = useSpring(targetOpacity, {
    stiffness: 460,
    damping: 26,
  });

  return (
    <motion.button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onPress();
      }}
      whileTap={{ scale: 0.86 }}
      style={{
        width: ACTION_SLOT_WIDTH - 4,
        scale: springScale,
        opacity: springOpacity,
      }}
      className="flex flex-col items-center justify-center gap-1 select-none origin-center will-change-transform shrink-0"
    >
      <span
        className={`h-8 flex items-center justify-center rounded-full transition-colors duration-150 ${
          isConfirming ? 'w-[56px] px-1.5 bg-[#E0241A] text-white' : `w-11 ${TONE_BG[action.tone]}`
        }`}
      >
        {isConfirming ? (
          <span className="text-[11px] font-semibold tracking-tight whitespace-nowrap">
            {action.confirmLabel || '确认'}
          </span>
        ) : (
          action.icon
        )}
      </span>
      <span className="text-[10.5px] font-medium text-paper-muted leading-none whitespace-nowrap">
        {isConfirming ? '再点确认' : action.label}
      </span>
    </motion.button>
  );
};

/**
 * Framer Motion 物理弹簧左滑行：
 * - 标记 data-swipe-row="true"，触摸落在条目上时 100% 归条目所有，绝不被外层目录抽屉抢走
 * - 轻轻一滑松手即带初速度自动滑完余下距离，按钮依次 Q 弹弹出且间距清晰不粘连
 */
export const SwipeRow: React.FC<SwipeRowProps> = ({
  id,
  isOpen,
  onOpenChange,
  actions,
  desktopActions,
  roundedClass = 'rounded-[16px]',
  disabled = false,
  children,
}) => {
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const revealWidth = Math.max(1, actions.length) * ACTION_SLOT_WIDTH + 14;

  const x = useMotionValue(0);

  const gestureRef = useRef<{
    startX: number;
    startY: number;
    baseX: number;
    samples: { x: number; t: number }[];
    locked: 'none' | 'horizontal' | 'vertical';
    moved: boolean;
  }>({
    startX: 0,
    startY: 0,
    baseX: 0,
    samples: [],
    locked: 'none',
    moved: false,
  });

  useEffect(() => {
    const target = isOpen ? -revealWidth : 0;
    if (!isOpen) setConfirmKey(null);
    const controls = animate(x, target, {
      type: 'spring',
      stiffness: 390,
      damping: 25,
      mass: 0.8,
    });
    return () => controls.stop();
  }, [isOpen, revealWidth, x]);

  const computeVelocity = (samples: { x: number; t: number }[]): number => {
    if (samples.length < 2) return 0;
    const last = samples[samples.length - 1];
    let first = samples[0];
    for (let i = samples.length - 2; i >= 0; i--) {
      if (last.t - samples[i].t >= 45) {
        first = samples[i];
        break;
      }
    }
    const dt = Math.max(1, last.t - first.t);
    return ((last.x - first.x) / dt) * 1000;
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (disabled || actions.length === 0) return;
    const t = e.touches[0];
    x.stop();
    const now = performance.now();
    gestureRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      baseX: x.get(),
      samples: [{ x: t.clientX, t: now }],
      locked: 'none',
      moved: false,
    };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (disabled || actions.length === 0) return;
    const g = gestureRef.current;
    const t = e.touches[0];
    const dx = t.clientX - g.startX;
    const dy = t.clientY - g.startY;

    if (g.locked === 'none') {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      if (Math.abs(dy) > Math.abs(dx) * 1.15) {
        g.locked = 'vertical';
        return;
      }
      if (dx > 0 && g.baseX >= -2) {
        g.locked = 'vertical';
        return;
      }
      g.locked = 'horizontal';
      g.moved = true;
    }

    if (g.locked !== 'horizontal') return;
    e.stopPropagation();

    const now = performance.now();
    g.samples.push({ x: t.clientX, t: now });
    if (g.samples.length > 6) g.samples.shift();

    const raw = g.baseX + dx;
    let nextX = raw;
    if (raw > 0) {
      nextX = raw * 0.14;
    } else if (raw < -revealWidth) {
      const excess = -revealWidth - raw;
      nextX = -revealWidth - excess * 0.24;
    }
    x.set(nextX);
  };

  const handleTouchEnd = () => {
    const g = gestureRef.current;
    if (g.locked !== 'horizontal') return;

    const cur = x.get();
    const vx = computeVelocity(g.samples);
    // 轻轻左滑超过 42px 或轻甩即可自动滑完剩余距离
    const shouldOpen = cur < -Math.min(48, revealWidth * 0.28) || vx < -220;
    const target = shouldOpen ? -revealWidth : 0;

    animate(x, target, {
      type: 'spring',
      stiffness: 380,
      damping: 23,
      mass: 0.78,
      velocity: vx,
    });

    if (shouldOpen) {
      if (!isOpen) onOpenChange(id);
    } else {
      if (isOpen) onOpenChange(null);
      setConfirmKey(null);
    }
  };

  const handleForegroundClickCapture = (e: React.MouseEvent) => {
    if (gestureRef.current.moved) {
      gestureRef.current.moved = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (isOpen) {
      e.preventDefault();
      e.stopPropagation();
      onOpenChange(null);
    }
  };

  const handleActionPress = (action: SwipeAction) => {
    if (action.confirmLabel) {
      if (confirmKey === action.key) {
        setConfirmKey(null);
        onOpenChange(null);
        action.onAction();
      } else {
        setConfirmKey(action.key);
      }
      return;
    }
    onOpenChange(null);
    action.onAction();
  };

  return (
    <div
      data-swipe-row={actions.length > 0 && !disabled ? 'true' : undefined}
      className={`relative overflow-hidden group touch-pan-y ${roundedClass}`}
    >
      {/* 底层 Q 弹弹簧操作区（移动端） */}
      {!disabled && actions.length > 0 && (
        <div
          className="md:hidden absolute inset-y-0 right-0 flex items-center justify-end gap-1.5 pr-2.5"
          style={{ width: revealWidth }}
          aria-hidden={!isOpen}
        >
          {actions.map((action, idx) => (
            <SwipePill
              key={action.key}
              action={action}
              index={idx}
              total={actions.length}
              revealWidth={revealWidth}
              x={x}
              isConfirming={confirmKey === action.key}
              onPress={() => handleActionPress(action)}
            />
          ))}
        </div>
      )}

      {/* 前景内容层：Framer Motion GPU 直控 */}
      <motion.div
        style={{ x }}
        className={`relative z-10 flex items-center bg-paper-sidebar will-change-transform ${roundedClass}`}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onClickCapture={handleForegroundClickCapture}
      >
        <div className="flex-1 min-w-0">{children}</div>
        {desktopActions}
      </motion.div>
    </div>
  );
};
