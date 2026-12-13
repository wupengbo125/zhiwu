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

// 紧凑圆形按钮（参考腾讯 ima）：3 个按钮总宽仅 166px，左侧标题依然清晰可见
const ACTION_SLOT_WIDTH = 50;

const TONE_BG: Record<SwipeAction['tone'], string> = {
  blue: 'bg-[#007AFF] text-white shadow-[0_4px_12px_rgba(0,122,255,0.30)]',
  amber: 'bg-[#FF9500] text-white shadow-[0_4px_12px_rgba(255,149,0,0.30)]',
  red: 'bg-[#FF3B30] text-white shadow-[0_4px_12px_rgba(255,59,48,0.30)]',
  neutral: 'bg-paper-ink text-paper-bg shadow-[0_4px_10px_rgba(0,0,0,0.18)]',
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
 * 单个 Q 弹圆形按钮：
 * 注意 Framer Motion 的 useTransform 输入区间必须严格升序 [fullThreshold, startThreshold]（负数小的在前）！
 * 欠阻尼弹簧驱动从右往左依次真实弹跳放大（0 -> 1.14 -> 1.0）。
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
  const startThreshold = -(revealWidth * (0.08 + reverseIdx * step));
  const fullThreshold = -(revealWidth * Math.min(0.96, 0.38 + reverseIdx * step));

  // 严格升序区间：[更负的全开位置, 较浅的起跳位置] -> [1, 0.01]
  const targetScale = useTransform(x, [fullThreshold, startThreshold], [1, 0.01]);
  const springScale = useSpring(targetScale, {
    stiffness: 520,
    damping: 17,
    mass: 0.6,
  });

  const targetOpacity = useTransform(x, [startThreshold - 16, startThreshold], [1, 0]);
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
        width: ACTION_SLOT_WIDTH,
        scale: springScale,
        opacity: springOpacity,
      }}
      className="flex flex-col items-center justify-center gap-0.5 select-none origin-center will-change-transform shrink-0"
    >
      <span
        className={`h-9 flex items-center justify-center rounded-full transition-colors duration-150 ${
          isConfirming ? 'w-12 px-1 bg-[#E0241A] text-white' : `w-9 ${TONE_BG[action.tone]}`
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
 * - 左滑轻划即可弹簧展开；展开后右滑仅需轻划 24px 即刻弹回关闭
 * - 按钮区触摸隔离，点击或轻碰按钮不会误把按钮滑没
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
  const revealWidth = Math.max(1, actions.length) * ACTION_SLOT_WIDTH + 16;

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
      stiffness: 400,
      damping: 26,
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
      nextX = -revealWidth - excess * 0.22;
    }
    x.set(nextX);
  };

  const handleTouchEnd = () => {
    const g = gestureRef.current;
    if (g.locked !== 'horizontal') return;

    const cur = x.get();
    const dx = cur - g.baseX;
    const vx = computeVelocity(g.samples);

    let shouldOpen: boolean;
    if (g.baseX < -10) {
      // 已展开状态：只需向右轻划 24px 或轻甩即刻关闭，告别艰难右滑
      const shouldClose = dx > 24 || vx > 160 || cur > -revealWidth * 0.65;
      shouldOpen = !shouldClose;
    } else {
      // 关闭状态：向左轻划 36px 或轻甩即刻 Q 弹展开
      shouldOpen = cur < -36 || vx < -200;
    }

    const target = shouldOpen ? -revealWidth : 0;
    animate(x, target, {
      type: 'spring',
      stiffness: 400,
      damping: 25,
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
      {/* 底层 Q 弹圆形操作区（触摸隔离，轻碰/点击按钮不会误把按钮滑没） */}
      {!disabled && actions.length > 0 && (
        <div
          className="md:hidden absolute inset-y-0 right-0 flex items-center justify-end gap-1 pr-2.5"
          style={{ width: revealWidth }}
          aria-hidden={!isOpen}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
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
