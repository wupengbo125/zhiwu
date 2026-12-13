import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { X } from 'lucide-react';

interface BottomSheetProps {
  title?: string;
  subtitle?: string;
  /** Desktop max-width class (default: max-w-[400px]) */
  desktopMaxWidth?: string;
  /** Full-height sheet on mobile (e.g. Settings) vs auto-height compact sheet */
  fullHeight?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * 统一 iOS 原生底部弹出 Sheet 底座（Portal 到 document.body + Framer Motion 物理弹簧）：
 * - 始终挂载在 body 顶层，永远 100% 全宽弹出，绝不会被 80% 抽屉裁剪
 * - 120fps GPU 直控下拉跟手 + 带手指初速度的弹簧回弹/收起
 */
export const BottomSheet: React.FC<BottomSheetProps> = ({
  title,
  subtitle,
  desktopMaxWidth = 'md:max-w-[400px]',
  fullHeight = false,
  onClose,
  children,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const y = useMotionValue(typeof window !== 'undefined' ? window.innerHeight * 0.65 : 500);
  const backdropBg = useTransform(y, [0, 360], ['rgba(0, 0, 0, 0.30)', 'rgba(0, 0, 0, 0.02)']);

  const dragRef = useRef<{
    active: boolean;
    startY: number;
    lastY: number;
    lastTime: number;
    vy: number;
  }>({ active: false, startY: 0, lastY: 0, lastTime: 0, vy: 0 });

  useEffect(() => {
    const controls = animate(y, 0, {
      type: 'spring',
      stiffness: 380,
      damping: 32,
      mass: 0.85,
    });
    return () => controls.stop();
  }, [y]);

  const dismiss = (velocity = 0) => {
    const target = Math.max(window.innerHeight * 0.75, 420);
    animate(y, target, {
      type: 'spring',
      stiffness: 420,
      damping: 36,
      velocity,
    });
    window.setTimeout(onClose, 210);
  };

  const handleTouchStart = (e: React.TouchEvent, fromHandle: boolean) => {
    const scrollTop = scrollRef.current?.scrollTop ?? 0;
    if (!fromHandle && scrollTop > 2) return;
    y.stop();
    const cy = e.touches[0].clientY;
    dragRef.current = {
      active: true,
      startY: cy,
      lastY: cy,
      lastTime: performance.now(),
      vy: 0,
    };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const d = dragRef.current;
    if (!d.active) return;
    const cy = e.touches[0].clientY;
    const dy = cy - d.startY;
    const now = performance.now();
    const dt = Math.max(1, now - d.lastTime);
    d.vy = ((cy - d.lastY) / dt) * 1000;
    d.lastY = cy;
    d.lastTime = now;

    if (dy >= 0) {
      y.set(dy);
    } else {
      y.set(dy * 0.14);
    }
  };

  const handleTouchEnd = () => {
    const d = dragRef.current;
    if (!d.active) return;
    d.active = false;
    const curY = y.get();
    if (curY > 88 || (curY > 36 && d.vy > 480)) {
      dismiss(d.vy);
    } else {
      animate(y, 0, {
        type: 'spring',
        stiffness: 420,
        damping: 30,
        mass: 0.85,
        velocity: d.vy,
      });
    }
  };

  const node = (
    <motion.div
      style={{ backgroundColor: backdropBg }}
      className="fixed inset-0 z-[60] flex items-end md:items-center justify-center md:p-4"
      onClick={() => dismiss()}
    >
      <motion.div
        data-spirit-modal="true"
        data-spirit-perch="card"
        style={{ y }}
        className={`w-full ${desktopMaxWidth} ${
          fullHeight
            ? 'h-[calc(100dvh-max(env(safe-area-inset-top,0px),14px)-12px)] md:h-auto md:max-h-[86dvh]'
            : 'max-h-[82dvh]'
        } flex flex-col rounded-t-[28px] md:rounded-[28px] zhiwu-sheet overflow-hidden will-change-transform`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Grabber Bar + Circular Close Button */}
        <div
          className="relative shrink-0 pt-2.5 pb-2 px-5 select-none touch-none cursor-grab active:cursor-grabbing"
          onTouchStart={(e) => handleTouchStart(e, true)}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          <div
            className="mx-auto w-11 h-[5px] rounded-full mb-2"
            style={{ backgroundColor: 'rgba(120, 120, 128, 0.36)' }}
          />

          <button
            type="button"
            onClick={() => dismiss()}
            className="absolute top-3.5 right-4 w-9 h-9 rounded-full zhiwu-pill-float flex items-center justify-center text-paper-ink hover:bg-paper-sub active:scale-95 transition"
            aria-label="关闭弹窗"
          >
            <X className="w-[17px] h-[17px]" strokeWidth={2} />
          </button>

          {title && (
            <div className="pr-10 pt-2 pb-1">
              <h2
                className={`${
                  fullHeight ? 'text-[24px]' : 'text-[17px]'
                } font-semibold tracking-tight text-paper-ink truncate`}
              >
                {title}
              </h2>
              {subtitle && (
                <p className="text-[12px] text-paper-muted truncate mt-0.5">{subtitle}</p>
              )}
            </div>
          )}
        </div>

        {/* Scrollable Content */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto overscroll-y-contain px-4"
          style={{ paddingBottom: 'calc(24px + env(safe-area-inset-bottom, 0px))' }}
          onTouchStart={(e) => handleTouchStart(e, false)}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          {children}
        </div>
      </motion.div>
    </motion.div>
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
};
