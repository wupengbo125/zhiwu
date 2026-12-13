import React, { useEffect, useRef, useState } from 'react';

export interface SwipeAction {
  key: string;
  label: string;
  confirmLabel?: string;
  icon: React.ReactNode;
  /** Pill background color class (e.g. bg-amber-500, bg-red-500) */
  pillClass: string;
  confirmPillClass?: string;
  onTrigger: () => void;
}

interface SwipeRowProps {
  id: string;
  isOpen: boolean;
  onOpenChange: (id: string | null) => void;
  actions: SwipeAction[];
  /** Optional desktop hover buttons rendered cleanly on the right */
  desktopActions?: React.ReactNode;
  roundedClass?: string;
  children: React.ReactNode;
}

const ACTION_SLOT_WIDTH = 66;

/**
 * 120fps GPU 直控 Q 弹左滑行组件（参考腾讯 ima / iOS 原生手感）：
 * - touchmove 全程零 React setState，直接驱动 DOM transform，彻底告别掉帧
 * - 右侧胶囊图标按顺序交错由小到大（scale 0.25 -> 1.0）Q 弹冒出，松手带弹性回弹
 * - touch-action: pan-y 保证纵向滚动顺滑，横向左滑立刻响应不与外层抽屉打架
 */
export const SwipeRow: React.FC<SwipeRowProps> = ({
  id,
  isOpen,
  onOpenChange,
  actions,
  desktopActions,
  roundedClass = 'rounded-[16px]',
  children,
}) => {
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const confirmTimerRef = useRef<number | null>(null);

  const totalWidth = actions.length * ACTION_SLOT_WIDTH + 8;

  const gestureRef = useRef<{
    startX: number;
    startY: number;
    baseX: number;
    locked: 'h' | 'v' | null;
    currentX: number;
  }>({ startX: 0, startY: 0, baseX: 0, locked: null, currentX: 0 });

  // Apply staggered Q-bouncy scale to each pill button directly on DOM (zero React re-renders)
  const updateButtonsForOffset = (offsetX: number, withSpring: boolean) => {
    const progress = Math.min(1.12, Math.max(0, -offsetX / totalWidth));
    const count = actions.length;

    actions.forEach((_, idx) => {
      const btn = btnRefs.current[idx];
      if (!btn) return;
      // Rightmost button (highest idx) pops in FIRST, then each button to its left staggers in
      const orderFromRight = count - 1 - idx;
      const startAt = orderFromRight * 0.24;
      const localP = Math.min(1, Math.max(0, (progress - startAt) / (1 - startAt * 0.65)));

      const scale = 0.22 + 0.78 * localP;
      const opacity = Math.min(1, localP * 1.35);

      if (withSpring) {
        const delayMs = orderFromRight * 38;
        btn.style.transition = `transform 0.36s cubic-bezier(0.34, 1.56, 0.64, 1) ${delayMs}ms, opacity 0.2s ease ${delayMs}ms`;
      } else {
        btn.style.transition = 'none';
      }
      btn.style.transform = `scale(${scale.toFixed(3)})`;
      btn.style.opacity = opacity.toFixed(3);
    });
  };

  // Sync visual position whenever `isOpen` changes externally
  useEffect(() => {
    const targetX = isOpen ? -totalWidth : 0;
    gestureRef.current.currentX = targetX;
    if (rowRef.current) {
      rowRef.current.style.transition = isOpen
        ? 'transform 0.34s cubic-bezier(0.34, 1.32, 0.64, 1)'
        : 'transform 0.26s cubic-bezier(0.25, 1, 0.5, 1)';
      rowRef.current.style.transform = `translate3d(${targetX}px, 0, 0)`;
    }
    updateButtonsForOffset(targetX, true);
    if (!isOpen) setConfirmKey(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, totalWidth]);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current) window.clearTimeout(confirmTimerRef.current);
    };
  }, []);

  if (actions.length === 0) {
    return (
      <div className={`group relative flex items-center ${roundedClass}`}>
        <div className="flex-1 min-w-0">{children}</div>
        {desktopActions}
      </div>
    );
  }

  const handleTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (!t) return;
    gestureRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      baseX: isOpen ? -totalWidth : 0,
      locked: null,
      currentX: isOpen ? -totalWidth : 0,
    };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (!t) return;
    const g = gestureRef.current;
    const dx = t.clientX - g.startX;
    const dy = t.clientY - g.startY;

    if (g.locked === null) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      g.locked = Math.abs(dx) > Math.abs(dy) * 1.1 ? 'h' : 'v';
    }

    if (g.locked !== 'h') return;

    // Only intercept left-swipe (or right-swipe when already open) so drawer left-swipe elsewhere still works
    if (!isOpen && dx > 0) return;

    e.stopPropagation();
    const raw = g.baseX + dx;
    let clamped = raw;
    if (raw > 0) {
      clamped = 0;
    } else if (raw < -totalWidth) {
      // Soft rubber-band over-pull
      clamped = -totalWidth - Math.min(26, (-raw - totalWidth) * 0.28);
    }

    g.currentX = clamped;
    if (rowRef.current) {
      rowRef.current.style.transition = 'none';
      rowRef.current.style.transform = `translate3d(${clamped.toFixed(1)}px, 0, 0)`;
    }
    updateButtonsForOffset(clamped, false);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const g = gestureRef.current;
    if (g.locked !== 'h') return;
    e.stopPropagation();

    const shouldOpen = g.currentX < -totalWidth * 0.38;
    if (shouldOpen !== isOpen) {
      onOpenChange(shouldOpen ? id : null);
    } else {
      // Snap back with spring
      const targetX = isOpen ? -totalWidth : 0;
      g.currentX = targetX;
      if (rowRef.current) {
        rowRef.current.style.transition = 'transform 0.3s cubic-bezier(0.34, 1.3, 0.64, 1)';
        rowRef.current.style.transform = `translate3d(${targetX}px, 0, 0)`;
      }
      updateButtonsForOffset(targetX, true);
    }
    g.locked = null;
  };

  const handleActionPress = (action: SwipeAction, e: React.MouseEvent) => {
    e.stopPropagation();
    if (action.confirmLabel && confirmKey !== action.key) {
      setConfirmKey(action.key);
      if (confirmTimerRef.current) window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = window.setTimeout(() => setConfirmKey(null), 3000);
      return;
    }
    setConfirmKey(null);
    onOpenChange(null);
    action.onTrigger();
  };

  return (
    <div
      className={`relative overflow-hidden touch-pan-y select-none ${roundedClass}`}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* Staggered Q-Bouncy Pill Action Buttons (Mobile) */}
      <div
        className="md:hidden absolute inset-y-0 right-1 flex items-center justify-end gap-1.5"
        style={{ width: totalWidth - 4 }}
      >
        {actions.map((action, idx) => {
          const isConfirming = confirmKey === action.key;
          return (
            <button
              key={action.key}
              ref={(el) => {
                btnRefs.current[idx] = el;
              }}
              type="button"
              onClick={(e) => handleActionPress(action, e)}
              className="flex flex-col items-center justify-center gap-0.5 will-change-transform"
              style={{
                width: ACTION_SLOT_WIDTH - 6,
                transform: 'scale(0.22)',
                opacity: 0,
              }}
              aria-label={action.label}
            >
              <span
                className={`w-11 h-7 rounded-full text-white flex items-center justify-center shadow-sm transition-colors ${
                  isConfirming && action.confirmPillClass
                    ? action.confirmPillClass
                    : action.pillClass
                }`}
              >
                {action.icon}
              </span>
              <span className="text-[10px] font-medium text-paper-muted leading-none">
                {isConfirming && action.confirmLabel ? action.confirmLabel : action.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Foreground Sliding Row */}
      <div
        ref={rowRef}
        className={`group relative z-10 flex items-center bg-paper-sidebar will-change-transform ${roundedClass}`}
        onClick={(e) => {
          if (isOpen) {
            e.preventDefault();
            e.stopPropagation();
            onOpenChange(null);
          }
        }}
      >
        <div className="flex-1 min-w-0">{children}</div>
        {desktopActions}
      </div>
    </div>
  );
};
