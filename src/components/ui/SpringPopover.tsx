import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';

export interface PopoverAnchor {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

interface SpringPopoverProps {
  open: boolean;
  anchor: PopoverAnchor | null;
  width?: number;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * 仿 iOS 原生 / Gemini 悬浮气泡菜单（Portal 到 document.body + Framer Motion 物理弹簧）：
 * - 直接从触发按钮（···）位置 Q 弹绽放（带欠阻尼微过冲）
 * - 点击外部收起时先轻微回弹再归零消失（scale: 1 -> 1.04 -> 0.2），灵动不生硬
 * - 自动判断上下空间，靠近底部时自动向上翻转展开
 */
export const SpringPopover: React.FC<SpringPopoverProps> = ({
  open,
  anchor,
  width = 216,
  onClose,
  children,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 844;

  let top = 80;
  let left = Math.max(12, vw - width - 14);
  let openUpward = false;

  if (anchor) {
    const estimatedHeight = 290;
    const spaceBelow = vh - anchor.bottom - 16;
    openUpward = spaceBelow < estimatedHeight && anchor.top > spaceBelow;
    // 右对齐触发按钮，确保不超出屏幕左右边界
    left = Math.min(vw - width - 12, Math.max(12, anchor.right - width + 6));
    top = openUpward
      ? Math.max(16, anchor.top - 8)
      : Math.min(vh - estimatedHeight - 16, anchor.bottom + 8);
  }

  const originX = anchor ? `${Math.min(width - 14, Math.max(14, anchor.right - left - 14))}px` : '85%';
  const originY = openUpward ? '100%' : '0%';

  const content = (
    <AnimatePresence>
      {open && anchor && (
        <motion.div
          key="popover-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-[70] bg-black/[0.06]"
          onClick={onClose}
          onTouchStart={(e) => {
            if (e.target === e.currentTarget) {
              e.stopPropagation();
            }
          }}
        >
          <motion.div
            key="popover-card"
            role="menu"
            initial={{
              opacity: 0,
              scale: 0.32,
              y: openUpward ? 10 : -10,
            }}
            animate={{
              opacity: 1,
              scale: 1,
              y: 0,
              transition: {
                type: 'spring',
                stiffness: 480,
                damping: 22,
                mass: 0.72,
              },
            }}
            exit={{
              opacity: [1, 0.92, 0],
              scale: [1, 1.045, 0.22],
              y: [0, openUpward ? -2 : 2, openUpward ? 10 : -10],
              transition: {
                duration: 0.22,
                times: [0, 0.28, 1],
                ease: [0.32, 0.72, 0, 1],
              },
            }}
            style={{
              position: 'fixed',
              left,
              top: openUpward ? undefined : top,
              bottom: openUpward ? vh - anchor.top + 8 : undefined,
              width,
              transformOrigin: `${originX} ${originY}`,
            }}
            onClick={(e) => e.stopPropagation()}
            className="rounded-[24px] zhiwu-sheet border border-paper-border/80 shadow-[0_18px_48px_rgba(0,0,0,0.16),0_2px_10px_rgba(0,0,0,0.06)] overflow-hidden will-change-transform"
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};
