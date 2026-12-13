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
 * 仿 iOS 26 Liquid Glass 果冻质感悬浮气泡菜单（Portal 到 document.body）：
 * - 半透明磨砂毛玻璃材质（.zhiwu-liquid-glass）+ 柔和内高光 + 极细清脆边缘
 * - 从触发按钮中心点向四周径向扩散（origin 精确锚定按钮中心）
 * - scaleX / scaleY 解耦物理弹簧（横纵错相起伏），产生类似冻肉/果冻的弹性微颤，而非机械放大再缩小
 * - 点击外部时顺滑缩回触发点，自动判断上下空间防溢出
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
  let bottom: number | undefined = undefined;
  let left = Math.max(12, vw - width - 14);
  let openUpward = false;
  let originX = '85%';
  let originY = '0%';

  if (anchor) {
    const estimatedHeight = 290;
    const spaceBelow = vh - anchor.bottom - 16;
    openUpward = spaceBelow < estimatedHeight && anchor.top > spaceBelow;
    // 右对齐触发按钮，确保不超出屏幕左右边界
    left = Math.min(vw - width - 12, Math.max(12, anchor.right - width + 6));

    const anchorCenterX = (anchor.left + anchor.right) / 2;
    const anchorCenterY = (anchor.top + anchor.bottom) / 2;
    const clampedOriginX = Math.min(width - 10, Math.max(10, anchorCenterX - left));
    originX = `${Math.round(clampedOriginX)}px`;

    if (openUpward) {
      bottom = Math.max(16, vh - anchor.top + 6);
      const popoverBottomY = vh - bottom;
      const offsetY = Math.round(anchorCenterY - popoverBottomY);
      originY = `calc(100% + ${offsetY}px)`;
    } else {
      top = Math.min(vh - estimatedHeight - 16, anchor.bottom + 6);
      const offsetY = Math.round(anchorCenterY - top);
      originY = `${offsetY}px`;
    }
  }

  const content = (
    <AnimatePresence>
      {open && anchor && (
        <motion.div
          key="popover-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-[70] bg-transparent"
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
              scaleX: 0.06,
              scaleY: 0.06,
              borderRadius: 56,
            }}
            animate={{
              opacity: 1,
              scaleX: 1,
              scaleY: 1,
              borderRadius: 28,
              transition: {
                opacity: { duration: 0.12, ease: 'easeOut' },
                borderRadius: { type: 'spring', stiffness: 320, damping: 24 },
                // 横向稍快稍弹、纵向稍重微滞后，形成从一个点向四周扩散的冻肉/果冻弹性起伏
                scaleX: { type: 'spring', stiffness: 420, damping: 16.5, mass: 0.78 },
                scaleY: { type: 'spring', stiffness: 310, damping: 14.5, mass: 0.98 },
              },
            }}
            exit={{
              opacity: 0,
              scaleX: 0.06,
              scaleY: 0.06,
              borderRadius: 56,
              transition: {
                opacity: { duration: 0.16, ease: [0.4, 0, 1, 1] },
                scaleX: { duration: 0.19, ease: [0.42, 0, 0.2, 1] },
                scaleY: { duration: 0.23, ease: [0.42, 0, 0.2, 1] },
                borderRadius: { duration: 0.2, ease: 'easeIn' },
              },
            }}
            style={{
              position: 'fixed',
              left,
              top: openUpward ? undefined : top,
              bottom: openUpward ? bottom : undefined,
              width,
              transformOrigin: `${originX} ${originY}`,
              willChange: 'transform, opacity, border-radius',
            }}
            onClick={(e) => e.stopPropagation()}
            className="zhiwu-liquid-glass rounded-[28px] overflow-hidden"
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};
