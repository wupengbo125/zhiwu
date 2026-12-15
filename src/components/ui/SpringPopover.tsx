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
 * 仿 iOS 26 Liquid Glass 悬浮气泡菜单（Portal 到 document.body）：
 * - 半透明磨砂毛玻璃材质（.zhiwu-liquid-glass）+ 极细清脆边缘
 * - 从点击触发点快速干脆弹出（高刚度轻质量弹簧，约 95ms 到顶，轻微 Q 弹约 4.5% 后迅速定住）
 * - 收起时干脆利落缩回原点，绝不拖泥带水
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
      top = Math.max(12, Math.min(vh - estimatedHeight - 16, anchor.bottom + 6));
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
          transition={{ duration: 0.11 }}
          className="fixed inset-0 z-[70] bg-transparent"
          onClick={onClose}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          onTouchCancel={(e) => e.stopPropagation()}
        >
          <motion.div
            key="popover-card"
            role="menu"
            initial={{
              opacity: 0,
              scale: 0.65,
            }}
            animate={{
              opacity: 1,
              scale: 1,
              transition: {
                opacity: { duration: 0.09, ease: 'easeOut' },
                // 高刚度轻质量弹簧：约 95ms 闪电弹出，轻微 Q 弹 ~4.5% 后迅速定住，绝不慢动作
                scale: { type: 'spring', stiffness: 720, damping: 28, mass: 0.55 },
              },
            }}
            exit={{
              opacity: 0,
              scale: 0.65,
              transition: {
                duration: 0.12,
                ease: [0.32, 0.72, 0, 1],
              },
            }}
            style={{
              position: 'fixed',
              left,
              top: openUpward ? undefined : top,
              bottom: openUpward ? bottom : undefined,
              width,
              transformOrigin: `${originX} ${originY}`,
            }}
            onClick={(e) => e.stopPropagation()}
            className="zhiwu-liquid-glass rounded-[28px] overflow-x-hidden overflow-y-auto max-h-[calc(100dvh-24px)]"
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};
