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

// 适配 80vw 抽屉的紧凑圆形按钮：3 个按钮总宽 152px，左侧留足 160px+ 清晰显示标题
const ACTION_SLOT_WIDTH = 46;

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
      style={{
        width: ACTION_SLOT_WIDTH,
        scale: springScale,
        opacity: springOpacity,
      }}
      className="flex flex-col items-center justify-center gap-0.5 select-none origin-center shrink-0"
    >
      <span
        className={`h-8 flex items-center justify-center rounded-full transition-all duration-150 active:scale-90 ${
          isConfirming ? 'w-11 px-1 bg-[#E0241A] text-white' : `w-8 ${TONE_BG[action.tone]}`
        }`}
      >
        {isConfirming ? (
          <span className="text-[10.5px] font-semibold tracking-tight whitespace-nowrap">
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
 * - 触摸监听挂在整行外层：无论手指点在文字上还是三个按钮上，只要横向滑动超过 8px 就直接顺滑跟手收起，绝不误点按钮
 * - 点按（移动 < 8px）按钮正常触发操作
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
      stiffness: 600,
      damping: 32,
      mass: 0.68,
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
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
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
    if (g.moved) {
      window.setTimeout(() => {
        gestureRef.current.moved = false;
      }, 60);
    }
    if (g.locked !== 'horizontal') {
      const target = isOpen ? -revealWidth : 0;
      if (Math.abs(x.get() - target) > 0.5) {
        animate(x, target, {
          type: 'spring',
          stiffness: 600,
          damping: 32,
          mass: 0.68,
        });
      }
      return;
    }

    const cur = x.get();
    const dx = cur - g.baseX;
    const vx = computeVelocity(g.samples);

    let shouldOpen: boolean;
    if (g.baseX < -10) {
      // 已展开状态：无论在文字上还是三个按钮上，只要向右轻划 22px 或轻甩即刻收起
      const shouldClose = dx > 22 || vx > 150 || cur > -revealWidth * 0.65;
      shouldOpen = !shouldClose;
    } else {
      // 关闭状态：向左轻划 34px 或轻甩即刻 Q 弹展开
      shouldOpen = cur < -34 || vx < -200;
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

  const handleRowClickCapture = (e: React.MouseEvent) => {
    // 如果刚刚发生了横向滑动（包括在按钮区右滑），吞掉紧随其后的 click，彻底避免误触按钮
    if (gestureRef.current.moved) {
      gestureRef.current.moved = false;
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const handleForegroundClickCapture = (e: React.MouseEvent) => {
    if (isOpen && !gestureRef.current.moved) {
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
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      onClickCapture={handleRowClickCapture}
    >
      {/* 底层 Q 弹圆形操作区（直接在按钮上右滑也能顺滑收起，点按则正常执行） */}
      {!disabled && actions.length > 0 && (
        <div
          className="md:hidden absolute inset-y-0 right-0 flex items-center justify-end gap-1 pr-2"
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
        className={`relative z-10 flex items-center bg-paper-sidebar ${roundedClass}`}
        onClickCapture={handleForegroundClickCapture}
      >
        <div className="flex-1 min-w-0">{children}</div>
        {desktopActions}
      </motion.div>
    </div>
  );
};
