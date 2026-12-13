import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

interface BottomSheetProps {
  title?: string;
  subtitle?: string;
  /** Desktop max-width class (default: max-w-[400px]) */
  desktopMaxWidth?: string;
  /** Full-height sheet on mobile (e.g. Settings) vs auto-height compact sheet (e.g. ActionSheet / Move) */
  fullHeight?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * 统一 iOS 原生底部弹出 Sheet 底座：
 * - 120fps GPU 直控下拉跟手（拖动过程零 React 重渲染，彻底杜绝掉帧）
 * - 统一顶部灰横杠 + 顺滑弹簧入场 + 柔和暗遮罩（绝不强行缩放底层目录产生黑框跳动）
 */
export const BottomSheet: React.FC<BottomSheetProps> = ({
  title,
  subtitle,
  desktopMaxWidth = 'md:max-w-[400px]',
  fullHeight = false,
  onClose,
  children,
}) => {
  const [entered, setEntered] = useState(false);
  const backdropRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const dragRef = useRef<{
    active: boolean;
    startY: number;
    startTime: number;
    lastY: number;
  }>({ active: false, startY: 0, startTime: 0, lastY: 0 });

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => setEntered(true));
    return () => window.cancelAnimationFrame(raf);
  }, []);

  const dismiss = () => {
    setEntered(false);
    if (sheetRef.current) {
      sheetRef.current.style.transition = 'transform 0.24s cubic-bezier(0.32, 0.72, 0, 1)';
      sheetRef.current.style.transform = 'translate3d(0, 100%, 0)';
    }
    if (backdropRef.current) {
      backdropRef.current.style.transition = 'background-color 0.22s ease';
      backdropRef.current.style.backgroundColor = 'rgba(0, 0, 0, 0)';
    }
    window.setTimeout(onClose, 230);
  };

  const startDrag = (clientY: number, fromHandle: boolean) => {
    const scrollTop = scrollRef.current?.scrollTop ?? 0;
    if (!fromHandle && scrollTop > 2) return;
    dragRef.current = {
      active: true,
      startY: clientY,
      startTime: Date.now(),
      lastY: 0,
    };
    if (sheetRef.current) sheetRef.current.style.transition = 'none';
    if (backdropRef.current) backdropRef.current.style.transition = 'none';
  };

  const moveDrag = (clientY: number) => {
    const d = dragRef.current;
    if (!d.active) return;
    const rawDy = clientY - d.startY;
    // Slight rubber-band resistance if pulling up; 1:1 smooth follow when pulling down
    const dy = rawDy >= 0 ? rawDy : rawDy * 0.14;
    d.lastY = rawDy;
    if (sheetRef.current) {
      sheetRef.current.style.transform = `translate3d(0, ${dy.toFixed(1)}px, 0)`;
    }
    if (backdropRef.current) {
      const alpha = Math.max(0.03, 0.34 * (1 - Math.max(0, rawDy) / 360));
      backdropRef.current.style.backgroundColor = `rgba(0, 0, 0, ${alpha.toFixed(3)})`;
    }
  };

  const endDrag = () => {
    const d = dragRef.current;
    if (!d.active) return;
    d.active = false;
    const elapsed = Math.max(1, Date.now() - d.startTime);
    const velocity = d.lastY / elapsed;
    const shouldClose = d.lastY > 88 || (d.lastY > 36 && velocity > 0.42);

    if (shouldClose) {
      dismiss();
    } else {
      if (sheetRef.current) {
        sheetRef.current.style.transition = 'transform 0.32s cubic-bezier(0.34, 1.25, 0.64, 1)';
        sheetRef.current.style.transform = 'translate3d(0, 0, 0)';
      }
      if (backdropRef.current) {
        backdropRef.current.style.transition = 'background-color 0.22s ease';
        backdropRef.current.style.backgroundColor = 'rgba(0, 0, 0, 0.34)';
      }
    }
  };

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center md:p-4"
      style={{
        backgroundColor: entered ? 'rgba(0, 0, 0, 0.34)' : 'rgba(0, 0, 0, 0)',
        transition: 'background-color 0.24s ease',
      }}
      onClick={dismiss}
    >
      <div
        ref={sheetRef}
        data-spirit-modal="true"
        data-spirit-perch="card"
        className={`w-full ${desktopMaxWidth} ${
          fullHeight
            ? 'h-[calc(100dvh-max(env(safe-area-inset-top,0px),18px)-14px)] md:h-auto md:max-h-[86dvh]'
            : 'max-h-[82dvh]'
        } flex flex-col rounded-t-[28px] md:rounded-[28px] zhiwu-sheet overflow-hidden will-change-transform`}
        style={{
          transform: entered ? 'translate3d(0, 0, 0)' : 'translate3d(0, 100%, 0)',
          transition: 'transform 0.32s cubic-bezier(0.32, 0.72, 0, 1)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Grabber Bar + Header */}
        <div
          className="relative shrink-0 pt-2.5 pb-2.5 px-5 select-none touch-none cursor-grab active:cursor-grabbing"
          onTouchStart={(e) => startDrag(e.touches[0].clientY, true)}
          onTouchMove={(e) => moveDrag(e.touches[0].clientY)}
          onTouchEnd={endDrag}
        >
          <div
            className="mx-auto w-10 h-[4.5px] rounded-full mb-2.5"
            style={{ backgroundColor: 'rgba(120, 120, 128, 0.36)' }}
          />
          {title && (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2
                  className={`${
                    fullHeight ? 'text-[22px]' : 'text-[16.5px]'
                  } font-semibold tracking-tight text-paper-ink truncate`}
                >
                  {title}
                </h2>
                {subtitle && (
                  <div className="text-xs text-paper-muted truncate mt-0.5">{subtitle}</div>
                )}
              </div>
              <button
                type="button"
                onClick={dismiss}
                className="w-8 h-8 rounded-full zhiwu-pill-float flex items-center justify-center text-paper-muted hover:text-paper-ink active:scale-95 transition shrink-0"
                aria-label="关闭"
              >
                <X className="w-4 h-4" strokeWidth={2} />
              </button>
            </div>
          )}
        </div>

        {/* Scrollable Content */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto overscroll-y-contain px-4"
          style={{ paddingBottom: 'max(22px, env(safe-area-inset-bottom, 0px))' }}
          onTouchStart={(e) => startDrag(e.touches[0].clientY, false)}
          onTouchMove={(e) => moveDrag(e.touches[0].clientY)}
          onTouchEnd={endDrag}
        >
          {children}
        </div>
      </div>
    </div>
  );
};
