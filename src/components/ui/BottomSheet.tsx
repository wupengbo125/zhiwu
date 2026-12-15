import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { animate, motion, useMotionValue, useTransform } from 'framer-motion';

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
 * 统一 iOS 26 Liquid Glass 底部弹出 Sheet（Portal 到 document.body + Framer Motion 物理弹簧）：
 * - 贴底全宽（零底部空白）+ 32px 大圆角 + 半透明毛玻璃质感 + 清晰不模糊的轻遮罩
 * - 顶部醒目拖动横杠 + 呼出到顶轻微 Q 弹定住（底部带防过冲延展区，弹起绝不露底缝）
 * - 展开期间锁定底层页面滚动，下拉任意区域都不会带动背后的笔记页滚动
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
  const y = useMotionValue(typeof window !== 'undefined' ? window.innerHeight * 0.62 : 480);
  // 清晰不模糊的轻量半透明遮罩
  const backdropBg = useTransform(y, [0, 360], ['rgba(0, 0, 0, 0.22)', 'rgba(0, 0, 0, 0.01)']);

  const dragRef = useRef<{
    active: boolean;
    fromHandle: boolean;
    startY: number;
    lastY: number;
    lastTime: number;
    vy: number;
  }>({ active: false, fromHandle: false, startY: 0, lastY: 0, lastTime: 0, vy: 0 });

  useEffect(() => {
    const controls = animate(y, 0, {
      type: 'spring',
      stiffness: 560,
      damping: 32,
      mass: 0.72,
    });
    return () => controls.stop();
  }, [y]);

  // 弹出层展开时锁死底层页面滚动（若已被抽屉锁住则不重复覆盖）
  useEffect(() => {
    if (typeof window === 'undefined' || window.innerWidth >= 768) return;
    const html = document.documentElement;
    const body = document.body;
    if (body.style.position === 'fixed') return;

    const scrollY = window.scrollY;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyPosition = body.style.position;
    const prevBodyTop = body.style.top;
    const prevBodyLeft = body.style.left;
    const prevBodyRight = body.style.right;
    const prevBodyWidth = body.style.width;
    const prevBodyOverflow = body.style.overflow;

    html.style.overflow = 'hidden';
    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    body.style.overflow = 'hidden';

    return () => {
      html.style.overflow = prevHtmlOverflow;
      body.style.position = prevBodyPosition;
      body.style.top = prevBodyTop;
      body.style.left = prevBodyLeft;
      body.style.right = prevBodyRight;
      body.style.width = prevBodyWidth;
      body.style.overflow = prevBodyOverflow;
      window.scrollTo(0, scrollY);
    };
  }, []);

  const findScrollableAncestor = (
    target: EventTarget | null,
    boundary: HTMLElement | null
  ): HTMLElement | null => {
    let cur = target instanceof HTMLElement ? target : null;
    while (cur && cur !== boundary) {
      if (cur.scrollHeight > cur.clientHeight + 1) {
        const overflowY = window.getComputedStyle(cur).overflowY;
        if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') {
          return cur;
        }
      }
      cur = cur.parentElement;
    }
    return null;
  };

  // 非 passive touchmove：在内容区顶部下拉关闭（或内容未超出无需滚动）时阻止原生滚动穿透到底层笔记
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onNativeTouchMove = (e: TouchEvent) => {
      const d = dragRef.current;
      if (!d.active) return;
      const cy = e.touches[0]?.clientY ?? d.startY;
      const dy = cy - d.startY;
      const nested = !d.fromHandle ? findScrollableAncestor(e.target, el) : null;
      if (nested && nested.scrollTop > 2) return;
      const canScroll = el.scrollHeight > el.clientHeight + 1 || nested !== null;

      if (d.fromHandle || dy > 0 || !canScroll) {
        if (e.cancelable) e.preventDefault();
      }
    };
    el.addEventListener('touchmove', onNativeTouchMove, { passive: false });
    return () => el.removeEventListener('touchmove', onNativeTouchMove);
  }, []);

  const dismissTimerRef = useRef<number | null>(null);
  const isDismissingRef = useRef(false);

  useEffect(() => {
    return () => {
      if (dismissTimerRef.current !== null) {
        window.clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = null;
      }
    };
  }, []);

  const dismiss = (velocity = 0) => {
    if (isDismissingRef.current) return;
    isDismissingRef.current = true;
    const target = Math.max(window.innerHeight * 0.78, 460);
    animate(y, target, {
      type: 'spring',
      stiffness: 500,
      damping: 36,
      mass: 0.72,
      velocity,
    });
    dismissTimerRef.current = window.setTimeout(() => {
      dismissTimerRef.current = null;
      onClose();
    }, 185);
  };

  const handleTouchStart = (e: React.TouchEvent, fromHandle: boolean) => {
    const el = scrollRef.current;
    const scrollTop = el?.scrollTop ?? 0;
    if (!fromHandle && scrollTop > 2) return;
    if (!fromHandle) {
      const nested = findScrollableAncestor(e.target, el);
      if (nested && nested.scrollTop > 2) return;
    }
    y.stop();
    const cy = e.touches[0].clientY;
    dragRef.current = {
      active: true,
      fromHandle,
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

    // 内容区本身可滚动且用户向上滑时，把控制权交还给内容区滚动
    const el = scrollRef.current;
    const nested = !d.fromHandle ? findScrollableAncestor(e.target, el) : null;
    const canScroll = (el && el.scrollHeight > el.clientHeight + 1) || nested !== null;
    if (!d.fromHandle && dy < 0 && canScroll) {
      d.active = false;
      y.set(0);
      return;
    }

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
        stiffness: 560,
        damping: 32,
        mass: 0.72,
        velocity: d.vy,
      });
    }
  };

  const node = (
    <motion.div
      style={{ backgroundColor: backdropBg }}
      className="fixed inset-0 z-[60] flex items-end md:items-center justify-center md:p-4 touch-none"
      onClick={() => dismiss()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      onTouchCancel={(e) => e.stopPropagation()}
    >
      <motion.div
        data-spirit-modal="true"
        data-spirit-perch="card"
        style={{ y }}
        className={`relative w-full ${desktopMaxWidth} ${
          fullHeight
            ? 'h-[calc(100dvh-max(env(safe-area-inset-top,0px),14px)-12px)] md:h-auto md:max-h-[86dvh]'
            : 'max-h-[82dvh]'
        } flex flex-col rounded-t-[32px] md:rounded-[28px] zhiwu-liquid-glass-sheet border-b-0 md:border-b-[0.5px] mb-[-36px] pb-[36px] md:mb-0 md:pb-0 overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Grabber Bar */}
        <div
          className="relative shrink-0 pt-2.5 pb-2 px-5 select-none touch-none cursor-grab active:cursor-grabbing"
          onTouchStart={(e) => handleTouchStart(e, true)}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
        >
          <div
            className="mx-auto w-11 h-[5px] rounded-full mb-2"
            style={{ backgroundColor: 'rgba(120, 120, 128, 0.42)' }}
          />

          {title && (
            <div className="pt-1.5 pb-1">
              <h2
                className={`${
                  fullHeight ? 'text-[23px]' : 'text-[17px]'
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
          className="flex-1 overflow-y-auto overscroll-y-contain px-4 touch-pan-y"
          style={{ paddingBottom: 'calc(24px + env(safe-area-inset-bottom, 0px))' }}
          onTouchStart={(e) => handleTouchStart(e, false)}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
        >
          {children}
        </div>
      </motion.div>
    </motion.div>
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
};
