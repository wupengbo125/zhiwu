import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, type PanInfo } from 'framer-motion';
import {
  ChevronLeft,
  FilePlus,
  FlaskConical,
  FolderPlus,
  MoreHorizontal,
  Pin,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { PopoverAnchor } from './ui/SpringPopover';

interface LabPlaygroundProps {
  onClose: () => void;
}

interface PopoverPreset {
  id: number;
  name: string;
  desc: string;
  backdropClass: string;
  cardClass: string;
  cardStyle?: React.CSSProperties;
  initial: Record<string, number>;
  animate: Record<string, unknown>;
  exit: Record<string, unknown>;
}

const POPOVER_PRESETS: PopoverPreset[] = [
  {
    id: 1,
    name: '1 · 苹果原生轻弹',
    desc: '通透毛玻璃 · 极快展开 · 极轻微收尾（~2%）',
    backdropClass: 'bg-transparent',
    cardClass: 'zhiwu-liquid-glass rounded-[28px]',
    initial: { opacity: 0, scale: 0.55 },
    animate: {
      opacity: 1,
      scale: 1,
      transition: {
        opacity: { duration: 0.09, ease: 'easeOut' },
        scale: { type: 'spring', stiffness: 620, damping: 32, mass: 0.65 },
      },
    },
    exit: {
      opacity: 0,
      scale: 0.55,
      transition: { duration: 0.12, ease: [0.32, 0.72, 0, 1] },
    },
  },
  {
    id: 2,
    name: '2 · 灵动微 Q 弹',
    desc: '乳白磨砂 · 闪电弹出 · 清晰轻弹一下（~6%）',
    backdropClass: 'bg-transparent',
    cardClass: 'rounded-[26px]',
    cardStyle: {
      background: 'rgba(255, 255, 255, 0.84)',
      WebkitBackdropFilter: 'blur(24px) saturate(180%)',
      backdropFilter: 'blur(24px) saturate(180%)',
      border: '0.5px solid rgba(255, 255, 255, 0.9)',
      boxShadow:
        'inset 0 1px 0 rgba(255,255,255,0.95), 0 0 0 0.5px rgba(15,20,30,0.08), 0 16px 36px -10px rgba(15,20,30,0.14)',
    },
    initial: { opacity: 0, scale: 0.62 },
    animate: {
      opacity: 1,
      scale: 1,
      transition: {
        opacity: { duration: 0.08, ease: 'easeOut' },
        scale: { type: 'spring', stiffness: 680, damping: 24, mass: 0.58 },
      },
    },
    exit: {
      opacity: 0,
      scale: 0.62,
      transition: { duration: 0.12, ease: [0.32, 0.72, 0, 1] },
    },
  },
  {
    id: 3,
    name: '3 · 液态果冻（收敛版）',
    desc: '高透水润玻璃 · 横纵轻微错相微颤半下定住',
    backdropClass: 'bg-transparent',
    cardClass: 'rounded-[28px]',
    cardStyle: {
      background: 'rgba(255, 255, 255, 0.62)',
      WebkitBackdropFilter: 'blur(32px) saturate(210%)',
      backdropFilter: 'blur(32px) saturate(210%)',
      border: '0.5px solid rgba(255, 255, 255, 0.92)',
      boxShadow:
        'inset 0 1.5px 1px rgba(255,255,255,0.96), inset 0 0 0 0.5px rgba(255,255,255,0.65), 0 0 0 0.5px rgba(15,20,30,0.07), 0 18px 42px -10px rgba(15,20,30,0.15)',
    },
    initial: { opacity: 0, scaleX: 0.5, scaleY: 0.45 },
    animate: {
      opacity: 1,
      scaleX: 1,
      scaleY: 1,
      transition: {
        opacity: { duration: 0.09, ease: 'easeOut' },
        scaleX: { type: 'spring', stiffness: 580, damping: 24, mass: 0.62 },
        scaleY: { type: 'spring', stiffness: 490, damping: 22, mass: 0.72 },
      },
    },
    exit: {
      opacity: 0,
      scaleX: 0.5,
      scaleY: 0.45,
      transition: { duration: 0.13, ease: [0.32, 0.72, 0, 1] },
    },
  },
  {
    id: 4,
    name: '4 · 极简纯白精准',
    desc: '实底纯白卡片 · 极淡灰遮罩 · 零回弹利落展开',
    backdropClass: 'bg-black/[0.07]',
    cardClass:
      'rounded-[22px] bg-paper-surface ring-[0.5px] ring-black/12 dark:ring-white/15 shadow-[0_14px_34px_-8px_rgba(0,0,0,0.14)]',
    initial: { opacity: 0, scale: 0.82, y: -4 },
    animate: {
      opacity: 1,
      scale: 1,
      y: 0,
      transition: { duration: 0.16, ease: [0.2, 0.9, 0.2, 1] },
    },
    exit: {
      opacity: 0,
      scale: 0.88,
      y: -3,
      transition: { duration: 0.11, ease: [0.4, 0, 1, 1] },
    },
  },
  {
    id: 5,
    name: '5 · 雾面悬浮微坠',
    desc: '高模糊雾面大圆角（30px）· 轻坠呼吸感弹出',
    backdropClass: 'bg-black/[0.04]',
    cardClass: 'rounded-[30px]',
    cardStyle: {
      background: 'rgba(255, 255, 255, 0.68)',
      WebkitBackdropFilter: 'blur(36px) saturate(190%)',
      backdropFilter: 'blur(36px) saturate(190%)',
      border: '0.5px solid rgba(255, 255, 255, 0.88)',
      boxShadow:
        'inset 0 1px 1px rgba(255,255,255,0.95), 0 0 0 0.5px rgba(15,20,30,0.08), 0 20px 44px -12px rgba(15,20,30,0.16)',
    },
    initial: { opacity: 0, scale: 0.48, y: -10 },
    animate: {
      opacity: 1,
      scale: 1,
      y: 0,
      transition: {
        opacity: { duration: 0.1, ease: 'easeOut' },
        scale: { type: 'spring', stiffness: 560, damping: 26, mass: 0.66 },
        y: { type: 'spring', stiffness: 560, damping: 26, mass: 0.66 },
      },
    },
    exit: {
      opacity: 0,
      scale: 0.48,
      y: -8,
      transition: { duration: 0.13, ease: [0.32, 0.72, 0, 1] },
    },
  },
];

interface SheetPreset {
  id: number;
  name: string;
  desc: string;
  floating: boolean;
  backdropClass: string;
  panelClass: string;
  spring: { stiffness: number; damping: number; mass: number };
}

const SHEET_PRESETS: SheetPreset[] = [
  {
    id: 1,
    name: '1 · 经典贴底抽屉',
    desc: '紧贴底部 · 28px 顶圆角 · 稳重顺滑无回弹',
    floating: false,
    backdropClass: 'bg-black/32',
    panelClass: 'rounded-t-[28px] bg-paper-sheet border-t border-paper-border shadow-[0_-10px_34px_rgba(0,0,0,0.16)]',
    spring: { stiffness: 420, damping: 36, mass: 0.85 },
  },
  {
    id: 2,
    name: '2 · 悬浮岛屿卡片',
    desc: '四周留边 10px · 全圆角 30px · 轻快微弹落位',
    floating: true,
    backdropClass: 'bg-black/25',
    panelClass: 'rounded-[30px] bg-paper-surface border border-paper-border shadow-[0_18px_48px_rgba(0,0,0,0.18)]',
    spring: { stiffness: 520, damping: 28, mass: 0.72 },
  },
  {
    id: 3,
    name: '3 · 液态毛玻璃浮岛',
    desc: '四周悬浮 + 半透明磨砂玻璃 · 轻盈 Q 弹',
    floating: true,
    backdropClass: 'bg-black/14',
    panelClass: 'rounded-[32px] zhiwu-liquid-glass',
    spring: { stiffness: 500, damping: 26, mass: 0.74 },
  },
  {
    id: 4,
    name: '4 · 极速干脆抽屉',
    desc: '贴底极简 · 高刚度瞬间到位 · 零拖沓感',
    floating: false,
    backdropClass: 'bg-black/28',
    panelClass: 'rounded-t-[24px] bg-paper-surface border-t border-paper-border shadow-[0_-8px_28px_rgba(0,0,0,0.14)]',
    spring: { stiffness: 640, damping: 42, mass: 0.65 },
  },
  {
    id: 5,
    name: '5 · 柔焦磨砂大圆角',
    desc: '34px 超大圆角 · 背景微模糊 · 柔和果冻弹性',
    floating: false,
    backdropClass: 'bg-black/20 backdrop-blur-[6px]',
    panelClass: 'rounded-t-[34px] zhiwu-liquid-glass',
    spring: { stiffness: 440, damping: 24, mass: 0.8 },
  },
];

export const LabPlayground: React.FC<LabPlaygroundProps> = ({ onClose }) => {
  const [activePopover, setActivePopover] = useState<{
    preset: PopoverPreset;
    anchor: PopoverAnchor;
  } | null>(null);
  const [activeSheet, setActiveSheet] = useState<SheetPreset | null>(null);

  const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
  const popoverWidth = 216;

  let popLeft = 12;
  let popTop: number | undefined = 80;
  let popBottom: number | undefined = undefined;
  let popOriginX = '85%';
  let popOriginY = '0%';

  if (activePopover) {
    const a = activePopover.anchor;
    const estH = 240;
    const spaceBelow = vh - a.bottom - 16;
    const upward = spaceBelow < estH && a.top > spaceBelow;
    popLeft = Math.min(vw - popoverWidth - 12, Math.max(12, a.right - popoverWidth + 6));
    const cx = (a.left + a.right) / 2;
    const cy = (a.top + a.bottom) / 2;
    popOriginX = `${Math.round(Math.min(popoverWidth - 10, Math.max(10, cx - popLeft)))}px`;
    if (upward) {
      popTop = undefined;
      popBottom = Math.max(16, vh - a.top + 6);
      popOriginY = `calc(100% + ${Math.round(cy - (vh - popBottom))}px)`;
    } else {
      popTop = Math.min(vh - estH - 16, a.bottom + 6);
      popBottom = undefined;
      popOriginY = `${Math.round(cy - popTop)}px`;
    }
  }

  const handleSheetDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 75 || info.velocity.y > 380) {
      setActiveSheet(null);
    }
  };

  const node = (
    <div
      className="fixed inset-0 z-[80] bg-paper-sheet text-paper-ink flex flex-col overflow-hidden"
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
    >
      {/* Top Header */}
      <header className="px-4 h-14 flex items-center justify-between border-b border-paper-border bg-paper-surface shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1 px-2 py-1.5 -ml-2 rounded-full text-sm font-medium text-paper-ink hover:bg-paper-sub active:scale-95 transition"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>返回设置</span>
        </button>
        <div className="flex items-center gap-1.5 font-semibold text-[15px]">
          <FlaskConical className="w-4 h-4 text-paper-accent" />
          <span>实验室 · 弹窗盲测</span>
        </div>
        <div className="w-16" />
      </header>

      {/* Scrollable Test Ground */}
      <main className="flex-1 overflow-y-auto px-4 py-5 space-y-6 max-w-lg w-full mx-auto">
        <p className="text-xs text-paper-muted leading-relaxed px-1">
          下面准备了 <b>5 套三个点气泡弹窗</b> 和 <b>5 套底部上滑抽屉</b>。挨个点开感受质感、透明度和回弹手感，挑中哪号直接告诉我，我就应用到全局。
        </p>

        {/* Section 1: 5 Popover Styles */}
        <section className="space-y-2.5">
          <div className="text-xs font-semibold text-paper-muted px-1 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            <span>一、三个点弹出框（点右侧 ··· 测试）</span>
          </div>
          <div className="rounded-[22px] bg-paper-surface border border-paper-border overflow-hidden divide-y divide-paper-border">
            {POPOVER_PRESETS.map((preset) => (
              <div
                key={preset.id}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold text-paper-ink">{preset.name}</div>
                  <div className="text-[11.5px] text-paper-muted mt-0.5">{preset.desc}</div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setActivePopover({
                      preset,
                      anchor: {
                        top: rect.top,
                        bottom: rect.bottom,
                        left: rect.left,
                        right: rect.right,
                      },
                    });
                  }}
                  className="w-9 h-9 rounded-full bg-paper-sub hover:bg-paper-border flex items-center justify-center text-paper-ink active:scale-95 transition shrink-0"
                  aria-label={`测试弹出框方案 ${preset.id}`}
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Section 2: 5 BottomSheet Styles */}
        <section className="space-y-2.5 pb-10">
          <div className="text-xs font-semibold text-paper-muted px-1 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            <span>二、底部上滑弹出框（点整行测试，支持下拉关闭）</span>
          </div>
          <div className="rounded-[22px] bg-paper-surface border border-paper-border overflow-hidden divide-y divide-paper-border">
            {SHEET_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setActiveSheet(preset)}
                className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-paper-sub/70 active:bg-paper-sub transition"
              >
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold text-paper-ink">{preset.name}</div>
                  <div className="text-[11.5px] text-paper-muted mt-0.5">{preset.desc}</div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-paper-sub text-[11.5px] font-medium text-paper-ink shrink-0">
                  呼出
                </span>
              </button>
            ))}
          </div>
        </section>
      </main>

      {/* Live Popover Test Overlay */}
      <AnimatePresence>
        {activePopover && (
          <motion.div
            key={`lab-pop-bg-${activePopover.preset.id}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            className={`fixed inset-0 z-[90] ${activePopover.preset.backdropClass}`}
            onClick={() => setActivePopover(null)}
          >
            <motion.div
              key={`lab-pop-card-${activePopover.preset.id}`}
              initial={activePopover.preset.initial}
              animate={activePopover.preset.animate as never}
              exit={activePopover.preset.exit as never}
              style={{
                position: 'fixed',
                left: popLeft,
                top: popTop,
                bottom: popBottom,
                width: popoverWidth,
                transformOrigin: `${popOriginX} ${popOriginY}`,
                willChange: 'transform, opacity',
                ...activePopover.preset.cardStyle,
              }}
              onClick={(e) => e.stopPropagation()}
              className={`${activePopover.preset.cardClass} overflow-hidden`}
            >
              <div className="py-2 text-[14.5px] font-medium text-paper-ink select-none">
                <div className="px-4 py-1.5 text-[11px] font-semibold text-paper-muted">
                  {activePopover.preset.name}
                </div>
                <button
                  type="button"
                  onClick={() => setActivePopover(null)}
                  className="w-full flex items-center gap-3 px-4 h-[42px] hover:bg-black/[0.045] active:bg-black/[0.085] transition text-left"
                >
                  <FilePlus className="w-[17px] h-[17px] text-paper-muted" />
                  <span>新建笔记</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActivePopover(null)}
                  className="w-full flex items-center gap-3 px-4 h-[42px] hover:bg-black/[0.045] active:bg-black/[0.085] transition text-left"
                >
                  <FolderPlus className="w-[17px] h-[17px] text-paper-muted" />
                  <span>新建目录</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActivePopover(null)}
                  className="w-full flex items-center gap-3 px-4 h-[42px] hover:bg-black/[0.045] active:bg-black/[0.085] transition text-left"
                >
                  <Pin className="w-[17px] h-[17px] text-paper-muted" />
                  <span>置顶</span>
                </button>
                <div className="my-1 mx-4 h-px bg-paper-border" />
                <button
                  type="button"
                  onClick={() => setActivePopover(null)}
                  className="w-full flex items-center gap-3 px-4 h-[42px] text-red-500 hover:bg-red-500/10 active:bg-red-500/15 transition text-left"
                >
                  <Trash2 className="w-[17px] h-[17px]" />
                  <span>删除目录</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Live BottomSheet Test Overlay */}
      <AnimatePresence>
        {activeSheet && (
          <motion.div
            key={`lab-sheet-bg-${activeSheet.id}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className={`fixed inset-0 z-[90] flex items-end justify-center ${activeSheet.backdropClass} ${
              activeSheet.floating ? 'p-2.5 pb-[calc(10px+env(safe-area-inset-bottom,0px))]' : ''
            }`}
            onClick={() => setActiveSheet(null)}
          >
            <motion.div
              key={`lab-sheet-panel-${activeSheet.id}`}
              initial={{ y: '100%' }}
              animate={{
                y: 0,
                transition: { type: 'spring', ...activeSheet.spring },
              }}
              exit={{
                y: '100%',
                transition: { duration: 0.18, ease: [0.32, 0.72, 0, 1] },
              }}
              drag="y"
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0.08, bottom: 0.55 }}
              onDragEnd={handleSheetDragEnd}
              onClick={(e) => e.stopPropagation()}
              style={{
                paddingBottom: activeSheet.floating
                  ? '14px'
                  : 'max(18px, env(safe-area-inset-bottom, 0px))',
              }}
              className={`w-full max-w-md overflow-hidden ${activeSheet.panelClass}`}
            >
              <div className="pt-2.5 pb-1 flex justify-center">
                <div className="w-9 h-1 rounded-full bg-paper-muted/30" />
              </div>
              <div className="px-5 py-2 flex items-center justify-between">
                <div>
                  <div className="text-[15.5px] font-semibold text-paper-ink">
                    {activeSheet.name}
                  </div>
                  <div className="text-[11.5px] text-paper-muted mt-0.5">{activeSheet.desc}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSheet(null)}
                  className="w-8 h-8 rounded-full bg-paper-sub flex items-center justify-center text-paper-muted hover:text-paper-ink active:scale-95 transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="px-4 pt-2 pb-2 space-y-2">
                <div className="rounded-[18px] bg-paper-surface/80 border border-paper-border overflow-hidden divide-y divide-paper-border">
                  {['示例操作 A（可点击关闭）', '示例操作 B（也可下拉抽屉关闭）', '示例操作 C'].map(
                    (label) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => setActiveSheet(null)}
                        className="w-full px-4 h-[46px] text-left text-[14px] text-paper-ink hover:bg-black/[0.04] active:bg-black/[0.08] transition"
                      >
                        {label}
                      </button>
                    )
                  )}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
};
