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

const ACTION_SLOT_WIDTH = 58;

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
 * 使用 Framer Motion 欠阻尼弹簧（useSpring）驱动 scale & offsetX，
 * 手指左滑越过每个按钮的错峰阈值时，按钮从右往左依次真实弹跳放大（0 -> 1.14 -> 1.0）。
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
  const step = total >= 3 ? 0.22 : 0.28;
  const startThreshold = -(revealWidth * (0.1 + reverseIdx * step));
  const fullThreshold = -(revealWidth * Math.min(0.96, 0.42 + reverseIdx * step));

  const targetScale = useTransform(x, [startThreshold, fullThreshold], [0.01, 1]);
  const springScale = useSpring(targetScale, {
    stiffness: 540,
    damping: 18,
    mass: 0.62,
  });

  const targetOpacity = useTransform(x, [startThreshold, startThreshold - 16], [0, 1]);
  const springOpacity = useSpring(targetOpacity, {
    stiffness: 480,
    damping: 26,
  });

  const targetOffsetX = useTransform(x, [startThreshold, fullThreshold], [16, 0]);
  const springOffsetX = useSpring(targetOffsetX, {
    stiffness: 480,
    damping: 19,
    mass: 0.68,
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
        width: ACTION_SLOT_WIDTH - 2,
        scale: springScale,
        opacity: springOpacity,
        x: springOffsetX,
      }}
      className="flex flex-col items-center justify-center gap-1 select-none origin-center will-change-transform"
    >
      <span
        className={`h-8 flex items-center justify-center rounded-full transition-colors duration-150 ${
          isConfirming ? 'w-[54px] px-1.5 bg-[#E0241A] text-white' : `w-11 ${TONE_BG[action.tone]}`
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
      <span className="text-[10px] font-medium text-paper-muted leading-none whitespace-nowrap">
        {isConfirming ? '再点确认' : action.label}
      </span>
    </motion.button>
  );
};

/**
 * Framer Motion 物理弹簧左滑行：
 * - 右侧 24% 边缘区起手（未展开时）自动放行给外层目录抽屉，方便大手左滑直接关目录
 * - 行内左滑触发 120fps GPU 直控 + 真实手指初速度弹簧吸附 + 按钮依次 Q 弹弹出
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
  const revealWidth = Math.max(1, actions.length) * ACTION_SLOT_WIDTH + 10;

  const x = useMotionValue(0);

  const gestureRef = useRef<{
    startX: number;
    startY: number;
    baseX: number;
    lastX: number;
    lastTime: number;
    vx: number;
    locked: 'none' | 'horizontal' | 'vertical';
    moved: boolean;
    yieldToDrawer: boolean;
  }>({
    startX: 0,
    startY: 0,
    baseX: 0,
    lastX: 0,
    lastTime: 0,
    vx: 0,
    locked: 'none',
    moved: false,
    yieldToDrawer: false,
  });

  useEffect(() => {
    const target = isOpen ? -revealWidth : 0;
    if (!isOpen) setConfirmKey(null);
    const controls = animate(x, target, {
      type: 'spring',
      stiffness: 420,
      damping: 27,
      mass: 0.82,
    });
    return () => controls.stop();
  }, [isOpen, revealWidth, x]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (disabled || actions.length === 0) return;
    const t = e.touches[0];
    const current = x.get();
    // 未展开时，如果手指从屏幕右侧 24% 区域起手，视为用户想大范围左滑关闭整个目录抽屉
    const yieldToDrawer = !isOpen && current > -4 && t.clientX > window.innerWidth * 0.76;
    if (!yieldToDrawer) {
      x.stop();
    }
    gestureRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      baseX: current,
      lastX: t.clientX,
      lastTime: performance.now(),
      vx: 0,
      locked: 'none',
      moved: false,
      yieldToDrawer,
    };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (disabled || actions.length === 0) return;
    const g = gestureRef.current;
    if (g.yieldToDrawer) return;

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
    const dt = Math.max(1, now - g.lastTime);
    g.vx = ((t.clientX - g.lastX) / dt) * 1000;
    g.lastX = t.clientX;
    g.lastTime = now;

    const raw = g.baseX + dx;
    let nextX = raw;
    if (raw > 0) {
      nextX = raw * 0.16;
    } else if (raw < -revealWidth) {
      const excess = -revealWidth - raw;
      nextX = -revealWidth - excess * 0.26;
    }
    x.set(nextX);
  };

  const handleTouchEnd = () => {
    const g = gestureRef.current;
    if (g.yieldToDrawer || g.locked !== 'horizontal') return;

    const cur = x.get();
    const shouldOpen = cur < -revealWidth * 0.34 || g.vx < -340;
    const target = shouldOpen ? -revealWidth : 0;

    animate(x, target, {
      type: 'spring',
      stiffness: 430,
      damping: 24,
      mass: 0.8,
      velocity: g.vx,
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
    <div className={`relative overflow-hidden group touch-pan-y ${roundedClass}`}>
      {/* 底层 Q 弹弹簧操作区（移动端） */}
      {!disabled && actions.length > 0 && (
        <div
          className="md:hidden absolute inset-y-0 right-0 flex items-center justify-end gap-0.5 pr-1.5"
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
