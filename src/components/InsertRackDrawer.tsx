import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  GripVertical,
  Layers,
  Library,
  Plus,
  Power,
  Search,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import {
  filterCatalogEffects,
  getEnabledInsertCount,
  isChainAllBypassed,
  moveInsertStep,
  reorderEffectChain,
  shouldShowInsertCpuHint,
  toggleBypassAllEffects,
} from '../core/effectChainLogic';
import { serializeEffectGraphicParams } from '../core/effectGraphics';
import { createEffectInstance, EFFECT_CATALOG, EFFECT_CATEGORIES } from '../core/presets';
import { EffectCard, EffectMiniGraphic } from './EffectCard';
import { BusId, EffectCategory, EffectInstance, Language } from '../core/types';
import { useViewportOrientation } from '../hooks/useViewportOrientation';

export interface InsertRackTarget {
  kind: 'track' | 'bus' | 'master';
  id: string;
  busId?: BusId;
  label: string;
  accentColor?: string;
}

interface InsertRackDrawerProps {
  target: InsertRackTarget;
  effects: EffectInstance[];
  lang: Language;
  onUpdateEffects: (nextEffects: EffectInstance[]) => void;
  onOpenPlugin: (fxId: string) => void;
  onNotifyWithUndo?: (message: string) => void;
  onClose: () => void;
}

interface InsertRackChainRowProps {
  fx: EffectInstance;
  idx: number;
  totalCount: number;
  lang: Language;
  isDropTarget: boolean;
  isDraggingThis: boolean;
  registerRowRef: (idx: number, el: HTMLDivElement | null) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>, idx: number, fx: EffectInstance) => void;
  onDragStart: (e: React.DragEvent<HTMLDivElement>, idx: number) => void;
  onDragOver: (e: React.DragEvent<HTMLDivElement>, idx: number) => void;
  onDragLeave: (idx: number) => void;
  onDrop: (e: React.DragEvent<HTMLDivElement>, idx: number) => void;
  onDragEnd: () => void;
  onGripPointerDown: (e: React.PointerEvent<HTMLButtonElement>, idx: number) => void;
  onGripPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onGripPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onGripPointerCancel: () => void;
  onToggleBypass: (fxId: string) => void;
  onOpenPlugin: (fxId: string) => void;
  onMoveStep: (idx: number, delta: -1 | 1) => void;
  onRemoveEffect: (fx: EffectInstance) => void;
}

const InsertRackChainRow: React.FC<InsertRackChainRowProps> = React.memo(
  ({
    fx,
    idx,
    totalCount,
    lang,
    isDropTarget,
    isDraggingThis,
    registerRowRef,
    onKeyDown,
    onDragStart,
    onDragOver,
    onDragLeave,
    onDrop,
    onDragEnd,
    onGripPointerDown,
    onGripPointerMove,
    onGripPointerUp,
    onGripPointerCancel,
    onToggleBypass,
    onOpenPlugin,
    onMoveStep,
    onRemoveEffect,
  }) => {
    const spec = EFFECT_CATALOG.find((item) => item.type === fx.type);
    const localizedName = lang === 'ar' ? spec?.nameAr ?? fx.name : spec?.name ?? fx.name;
    const category = spec?.category ?? 'eq';

    return (
      <div
        ref={(el) => registerRowRef(idx, el)}
        tabIndex={0}
        draggable
        data-testid={`insert-rack-item-${idx}`}
        data-fx-id={fx.id}
        data-fx-type={fx.type}
        onKeyDown={(e) => onKeyDown(e, idx, fx)}
        onDragStart={(e) => onDragStart(e, idx)}
        onDragOver={(e) => onDragOver(e, idx)}
        onDragLeave={() => onDragLeave(idx)}
        onDrop={(e) => onDrop(e, idx)}
        onDragEnd={onDragEnd}
        className={`min-h-[48px] px-1.5 sm:px-2 py-1.5 rounded-xl border flex items-center gap-1 sm:gap-1.5 transition-colors motion-reduce:transition-none select-none ${
          fx.enabled
            ? 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-strong)]'
            : 'bg-[var(--studio-well-bg)] border-[var(--studio-border)]/70 text-[var(--studio-text-muted)] opacity-75'
        } ${isDropTarget ? 'ring-2 ring-[var(--studio-teal)]' : ''} ${
          isDraggingThis ? 'ring-2 ring-[var(--studio-accent-ring)] scale-[1.01] motion-reduce:transform-none' : ''
        }`}
      >
        {/* Drag Grip (Desktop Mouse + Touch Long-Press) */}
        <button
          type="button"
          aria-label={
            lang === 'ar'
              ? `اسحب لإعادة ترتيب ${localizedName}`
              : `Drag to reorder ${localizedName}`
          }
          onPointerDown={(e) => onGripPointerDown(e, idx)}
          onPointerMove={onGripPointerMove}
          onPointerUp={onGripPointerUp}
          onPointerCancel={onGripPointerCancel}
          className="w-6 sm:w-7 min-h-[44px] rounded flex items-center justify-center text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)] cursor-grab active:cursor-grabbing touch-none shrink-0"
          title={lang === 'ar' ? 'اسحب (أو اضغط مطولاً باللمس) للترتيب' : 'Drag or hold-drag to reorder'}
        >
          <GripVertical className="w-3.5 h-3.5" />
        </button>

        {/* Slot Index */}
        <span
          dir="ltr"
          className="w-4 sm:w-5 text-center text-[10px] font-mono text-[var(--studio-text-muted)] tabular-nums shrink-0"
        >
          {idx + 1}
        </span>

        {/* Per-Insert Bypass Toggle */}
        <button
          type="button"
          data-testid={`insert-rack-bypass-${idx}`}
          aria-label={
            lang === 'ar'
              ? `${fx.enabled ? 'تعطيل' : 'تفعيل'} ${localizedName}`
              : `${fx.enabled ? 'Bypass' : 'Enable'} ${localizedName}`
          }
          aria-pressed={!fx.enabled}
          onClick={() => onToggleBypass(fx.id)}
          className={`w-8 sm:w-9 min-h-[44px] rounded-lg border flex items-center justify-center shrink-0 transition-colors motion-reduce:transition-none ${
            fx.enabled
              ? 'bg-[var(--studio-teal-tint)] border-[var(--studio-teal-border)] text-[var(--studio-teal-text)]'
              : 'bg-[var(--studio-bg)] border-[var(--studio-border)] text-[var(--studio-text-muted)]'
          }`}
        >
          <Power className="w-3.5 h-3.5" />
        </button>

        {/* Live Parameter-Driven Mini Graphic */}
        {/* short screens: the name gets this room instead */}
        <div className="shrink-0 [@media(max-height:520px)]:hidden">
          <EffectMiniGraphic
            type={fx.type}
            category={category}
            params={fx.params}
            enabled={fx.enabled}
            variant="row"
          />
        </div>

        {/* Clickable Plugin Name -> Opens EffectPluginWindow */}
        <button
          type="button"
          data-testid={`insert-rack-open-${idx}`}
          onClick={() => onOpenPlugin(fx.id)}
          className="flex-1 min-w-0 min-h-[44px] text-start px-1.5 py-1 rounded hover:bg-[var(--studio-hover)] transition-colors motion-reduce:transition-none flex flex-col justify-center"
          title={lang === 'ar' ? `فتح واجهة ${localizedName}` : `Open ${localizedName} window`}
        >
          <div dir="auto" className="text-xs font-bold leading-snug whitespace-normal break-words">
            {localizedName}
          </div>
          <div className="text-[10px] font-mono text-[var(--studio-text-muted)] leading-tight whitespace-normal break-words">
            {fx.enabled
              ? lang === 'ar'
                ? 'مفعّل · للتحرير'
                : 'Active · Edit'
              : lang === 'ar'
              ? 'متجاوز (Bypassed)'
              : 'Bypassed'}
          </div>
        </button>

        {/* Accessible Move Up / Down + Delete */}
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            data-testid={`insert-rack-up-${idx}`}
            disabled={idx === 0}
            aria-label={
              lang === 'ar' ? `تحريك ${localizedName} للأعلى` : `Move ${localizedName} up`
            }
            onClick={() => onMoveStep(idx, -1)}
            className="w-7 sm:w-8 min-h-[44px] rounded bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] disabled:opacity-30 flex items-center justify-center"
          >
            <ArrowUp className="w-3 h-3" />
          </button>
          <button
            type="button"
            data-testid={`insert-rack-down-${idx}`}
            disabled={idx === totalCount - 1}
            aria-label={
              lang === 'ar' ? `تحريك ${localizedName} للأسفل` : `Move ${localizedName} down`
            }
            onClick={() => onMoveStep(idx, 1)}
            className="w-7 sm:w-8 min-h-[44px] rounded bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] disabled:opacity-30 flex items-center justify-center"
          >
            <ArrowDown className="w-3 h-3" />
          </button>
          <button
            type="button"
            data-testid={`insert-rack-remove-${idx}`}
            aria-label={lang === 'ar' ? `حذف ${localizedName}` : `Remove ${localizedName}`}
            onClick={() => onRemoveEffect(fx)}
            className="w-8 sm:w-9 min-h-[44px] rounded bg-[var(--studio-bg)] border border-[var(--studio-border)] text-[var(--studio-text-muted)] hover:text-[var(--studio-rec-text)] hover:border-[var(--studio-rec)]/50 flex items-center justify-center"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  },
  (prev, next) =>
    prev.fx.id === next.fx.id &&
    prev.fx.type === next.fx.type &&
    prev.fx.name === next.fx.name &&
    prev.fx.enabled === next.fx.enabled &&
    prev.idx === next.idx &&
    prev.totalCount === next.totalCount &&
    prev.lang === next.lang &&
    prev.isDropTarget === next.isDropTarget &&
    prev.isDraggingThis === next.isDraggingThis &&
    serializeEffectGraphicParams(prev.fx.params) === serializeEffectGraphicParams(next.fx.params)
);

export const InsertRackDrawer: React.FC<InsertRackDrawerProps> = ({
  target,
  effects,
  lang,
  onUpdateEffects,
  onOpenPlugin,
  onNotifyWithUndo,
  onClose,
}) => {
  const viewport = useViewportOrientation();
  const isPortraitPhone = viewport.isPortraitMobile;

  const [mobileTab, setMobileTab] = useState<'chain' | 'library'>(() =>
    effects.length === 0 ? 'library' : 'chain'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'all' | EffectCategory>('all');
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const [touchDragIdx, setTouchDragIdx] = useState<number | null>(null);
  const [touchOverIdx, setTouchOverIdx] = useState<number | null>(null);
  const [addedNotice, setAddedNotice] = useState<string>('');

  const dialogPanelRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const rememberedBypassRef = useRef<Map<string, Set<string>>>(new Map());
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const touchHoldTimerRef = useRef<number | null>(null);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const libraryScrollAtRef = useRef<number>(0);

  const effectsRef = useRef(effects);
  effectsRef.current = effects;
  const dragIdxRef = useRef(dragIdx);
  dragIdxRef.current = dragIdx;
  const overIdxRef = useRef(overIdx);
  overIdxRef.current = overIdx;
  const touchDragIdxRef = useRef(touchDragIdx);
  touchDragIdxRef.current = touchDragIdx;
  const touchOverIdxRef = useRef(touchOverIdx);
  touchOverIdxRef.current = touchOverIdx;

  const targetKey = `${target.kind}:${target.id}`;
  const enabledCount = useMemo(() => getEnabledInsertCount(effects), [effects]);
  const allBypassed = useMemo(() => isChainAllBypassed(effects), [effects]);
  const showCpuHint = useMemo(() => shouldShowInsertCpuHint(effects), [effects]);

  const filteredCatalog = useMemo(
    () => filterCatalogEffects(EFFECT_CATALOG, searchQuery, selectedCategory),
    [searchQuery, selectedCategory]
  );

  // Focus trap + Escape close + focus restoration
  useEffect(() => {
    previouslyFocusedRef.current = document.activeElement as HTMLElement | null;

    const getFocusable = (): HTMLElement[] => {
      const root = dialogPanelRef.current;
      if (!root) return [];
      const candidates = root.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      return Array.from(candidates).filter((el) => {
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden' && el.offsetParent !== null;
      });
    };

    const rafId = requestAnimationFrame(() => {
      const focusables = getFocusable();
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        dialogPanelRef.current?.focus();
      }
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'Tab') {
        const focusables = getFocusable();
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (!dialogPanelRef.current?.contains(active)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
          return;
        }
        if (e.shiftKey) {
          if (active === first || active === dialogPanelRef.current) {
            e.preventDefault();
            last.focus();
          }
        } else if (active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown, true);
      previouslyFocusedRef.current?.focus?.();
    };
  }, [onClose]);

  useEffect(() => {
    return () => {
      if (touchHoldTimerRef.current !== null) {
        window.clearTimeout(touchHoldTimerRef.current);
      }
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const handleToggleBypassAll = () => {
    const prevRemembered = rememberedBypassRef.current.get(targetKey) ?? null;
    const { nextEffects, nextRememberedIds } = toggleBypassAllEffects(effects, prevRemembered);
    rememberedBypassRef.current.set(targetKey, nextRememberedIds);
    onUpdateEffects(nextEffects);
  };

  const handleAddButtonClick = () => {
    if (isPortraitPhone) {
      setMobileTab('library');
      requestAnimationFrame(() => searchInputRef.current?.focus());
    } else {
      searchInputRef.current?.focus();
    }
  };

  const handleAddEffect = useCallback(
    (spec: (typeof EFFECT_CATALOG)[number]) => {
      const current = effectsRef.current;
      const inst = createEffectInstance(spec.type);
      const nextChain = [...current, inst];
      onUpdateEffects(nextChain);
      const label = lang === 'ar' ? spec.nameAr : spec.name;
      const noticeMsg =
        lang === 'ar'
          ? `تمت إضافة "${label}" إلى ${target.label} · السلسلة (${nextChain.length})`
          : `Added "${label}" to ${target.label} · Chain (${nextChain.length})`;
      setAddedNotice(noticeMsg);
      onNotifyWithUndo?.(noticeMsg);
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      noticeTimerRef.current = window.setTimeout(() => setAddedNotice(''), 2600);
    },
    [lang, onNotifyWithUndo, onUpdateEffects, target.label]
  );

  const handleRemoveEffect = useCallback(
    (fx: EffectInstance) => {
      const current = effectsRef.current;
      onUpdateEffects(current.filter((item) => item.id !== fx.id));
      const spec = EFFECT_CATALOG.find((item) => item.type === fx.type);
      const label = lang === 'ar' ? spec?.nameAr ?? fx.name : spec?.name ?? fx.name;
      onNotifyWithUndo?.(
        lang === 'ar'
          ? `تمت إزالة "${label}" من ${target.label}`
          : `Removed "${label}" from ${target.label}`
      );
    },
    [lang, onNotifyWithUndo, onUpdateEffects, target.label]
  );

  const clearTouchHold = useCallback(() => {
    if (touchHoldTimerRef.current !== null) {
      window.clearTimeout(touchHoldTimerRef.current);
      touchHoldTimerRef.current = null;
    }
    touchStartPosRef.current = null;
  }, []);

  const resolveHoverRowIndex = useCallback((clientY: number): number | null => {
    const len = effectsRef.current.length;
    for (let i = 0; i < len; i++) {
      const el = rowRefs.current[i];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (clientY >= rect.top && clientY <= rect.bottom) {
        return i;
      }
    }
    if (len > 0) {
      const firstRect = rowRefs.current[0]?.getBoundingClientRect();
      const lastRect = rowRefs.current[len - 1]?.getBoundingClientRect();
      if (firstRect && clientY < firstRect.top) return 0;
      if (lastRect && clientY > lastRect.bottom) return len - 1;
    }
    return null;
  }, []);

  const registerRowRef = useCallback((idx: number, el: HTMLDivElement | null) => {
    rowRefs.current[idx] = el;
  }, []);

  const handleRowKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>, idx: number, fx: EffectInstance) => {
      const current = effectsRef.current;
      if (e.altKey && e.key === 'ArrowUp') {
        e.preventDefault();
        if (idx > 0) {
          onUpdateEffects(moveInsertStep(current, idx, -1));
          requestAnimationFrame(() => rowRefs.current[idx - 1]?.focus());
        }
        return;
      }
      if (e.altKey && e.key === 'ArrowDown') {
        e.preventDefault();
        if (idx < current.length - 1) {
          onUpdateEffects(moveInsertStep(current, idx, 1));
          requestAnimationFrame(() => rowRefs.current[idx + 1]?.focus());
        }
        return;
      }
      if (!e.altKey && e.key === 'ArrowUp') {
        e.preventDefault();
        rowRefs.current[Math.max(0, idx - 1)]?.focus();
        return;
      }
      if (!e.altKey && e.key === 'ArrowDown') {
        e.preventDefault();
        rowRefs.current[Math.min(current.length - 1, idx + 1)]?.focus();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const activeTag = document.activeElement?.tagName;
        if (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA') {
          e.preventDefault();
          handleRemoveEffect(fx);
        }
      }
    },
    [handleRemoveEffect, onUpdateEffects]
  );

  const handleRowDragStart = useCallback((e: React.DragEvent<HTMLDivElement>, idx: number) => {
    setDragIdx(idx);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/rack-fx-idx', String(idx));
  }, []);

  const handleRowDragOver = useCallback((e: React.DragEvent<HTMLDivElement>, idx: number) => {
    e.preventDefault();
    setOverIdx(idx);
  }, []);

  const handleRowDragLeave = useCallback((idx: number) => {
    if (overIdxRef.current === idx) setOverIdx(null);
  }, []);

  const handleRowDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>, idx: number) => {
      e.preventDefault();
      const raw = e.dataTransfer.getData('text/rack-fx-idx');
      const from = dragIdxRef.current ?? (raw !== '' ? Number(raw) : -1);
      if (from >= 0 && from !== idx) {
        onUpdateEffects(reorderEffectChain(effectsRef.current, from, idx));
      }
      setDragIdx(null);
      setOverIdx(null);
    },
    [onUpdateEffects]
  );

  const handleRowDragEnd = useCallback(() => {
    setDragIdx(null);
    setOverIdx(null);
  }, []);

  const handleGripPointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>, idx: number) => {
      if (e.pointerType === 'mouse') return;
      e.stopPropagation();
      touchStartPosRef.current = { x: e.clientX, y: e.clientY };
      const targetEl = e.currentTarget;
      touchHoldTimerRef.current = window.setTimeout(() => {
        setTouchDragIdx(idx);
        setTouchOverIdx(idx);
        try {
          targetEl.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }, 220);
    },
    []
  );

  const handleGripPointerMove = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (touchDragIdxRef.current === null) {
        if (touchStartPosRef.current) {
          const dist = Math.hypot(
            e.clientX - touchStartPosRef.current.x,
            e.clientY - touchStartPosRef.current.y
          );
          if (dist > 10) clearTouchHold();
        }
        return;
      }
      e.preventDefault();
      const hover = resolveHoverRowIndex(e.clientY);
      if (hover !== null) setTouchOverIdx(hover);
    },
    [clearTouchHold, resolveHoverRowIndex]
  );

  const handleGripPointerUp = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      clearTouchHold();
      const tDrag = touchDragIdxRef.current;
      const tOver = touchOverIdxRef.current;
      if (tDrag !== null) {
        if (tOver !== null && tOver !== tDrag) {
          onUpdateEffects(reorderEffectChain(effectsRef.current, tDrag, tOver));
        }
        setTouchDragIdx(null);
        setTouchOverIdx(null);
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // ignore
        }
      }
    },
    [clearTouchHold, onUpdateEffects]
  );

  const handleGripPointerCancel = useCallback(() => {
    clearTouchHold();
    setTouchDragIdx(null);
    setTouchOverIdx(null);
  }, [clearTouchHold]);

  const handleToggleRowBypass = useCallback(
    (fxId: string) => {
      onUpdateEffects(
        effectsRef.current.map((item) =>
          item.id === fxId ? { ...item, enabled: !item.enabled } : item
        )
      );
    },
    [onUpdateEffects]
  );

  const handleMoveRowStep = useCallback(
    (idx: number, delta: -1 | 1) => {
      onUpdateEffects(moveInsertStep(effectsRef.current, idx, delta));
    },
    [onUpdateEffects]
  );

  const targetKindLabel =
    target.kind === 'master'
      ? lang === 'ar'
        ? 'الماستر'
        : 'Master Bus'
      : target.kind === 'bus'
      ? lang === 'ar'
        ? 'ناقل'
        : 'Group Bus'
      : lang === 'ar'
      ? 'قناة'
      : 'Channel';

  const renderChainBody = () => (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Non-blocking CPU Hint (> 10 inserts) */}
      {showCpuHint && (
        <div
          role="status"
          data-testid="insert-rack-cpu-hint"
          className="mx-3.5 mt-2.5 px-2.5 py-1.5 rounded-lg border border-[var(--studio-meter-warn)]/45 bg-[var(--studio-meter-warn)]/12 text-[var(--studio-amber-text)] text-[11px] flex items-center gap-2 shrink-0"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span className="whitespace-normal break-words">
            {lang === 'ar'
              ? `تنبيه خفيف: عدد المؤثرات (${effects.length}) مرتفع وقد يزيد استهلاك المعالج.`
              : `CPU hint: ${effects.length} inserts on this channel may increase DSP load.`}
          </span>
        </div>
      )}

      {/* Active Ordered Insert Chain List */}
      <div
        data-testid="insert-rack-list"
        className="flex-1 min-h-0 overflow-y-auto studio-scroll px-2.5 sm:px-3.5 py-3 space-y-1.5"
      >
        {effects.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--studio-border)] bg-[var(--studio-well-bg)]/50 p-6 text-center space-y-2">
            <Sliders className="w-6 h-6 mx-auto text-[var(--studio-text-muted)]" />
            <div className="text-xs font-semibold text-[var(--studio-text-secondary)]">
              {lang === 'ar' ? 'لا توجد مؤثرات في هذه القناة بعد' : 'No insert effects on this channel'}
            </div>
            <div className="text-[11px] text-[var(--studio-text-muted)]">
              {isPortraitPhone
                ? lang === 'ar'
                  ? 'افتح تبويب المكتبة لإضافة مؤثرات صوتية فوراً.'
                  : 'Open the Library tab to insert studio effects.'
                : lang === 'ar'
                ? 'اختر أي مؤثر من مكتبة المؤثرات لإضافته وتشغيله فورياً.'
                : 'Click any plugin in the Effects Library pane to add it to the chain.'}
            </div>
            {isPortraitPhone && (
              <button
                type="button"
                onClick={() => setMobileTab('library')}
                className="mt-1 min-h-[44px] px-3 rounded-lg studio-btn-primary text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'فتح المكتبة' : 'Browse Effects'}</span>
              </button>
            )}
          </div>
        ) : (
          effects.map((fx, idx) => {
            const activeDragIdx = dragIdx ?? touchDragIdx;
            const activeOverIdx = overIdx ?? touchOverIdx;
            const isDropTarget =
              activeOverIdx === idx && activeDragIdx !== null && activeDragIdx !== idx;
            const isDraggingThis = activeDragIdx === idx;
            return (
              <InsertRackChainRow
                key={fx.id}
                fx={fx}
                idx={idx}
                totalCount={effects.length}
                lang={lang}
                isDropTarget={isDropTarget}
                isDraggingThis={isDraggingThis}
                registerRowRef={registerRowRef}
                onKeyDown={handleRowKeyDown}
                onDragStart={handleRowDragStart}
                onDragOver={handleRowDragOver}
                onDragLeave={handleRowDragLeave}
                onDrop={handleRowDrop}
                onDragEnd={handleRowDragEnd}
                onGripPointerDown={handleGripPointerDown}
                onGripPointerMove={handleGripPointerMove}
                onGripPointerUp={handleGripPointerUp}
                onGripPointerCancel={handleGripPointerCancel}
                onToggleBypass={handleToggleRowBypass}
                onOpenPlugin={onOpenPlugin}
                onMoveStep={handleMoveRowStep}
                onRemoveEffect={handleRemoveEffect}
              />
            );
          })
        )}
      </div>
    </div>
  );

  const renderLibraryBody = () => (
    <div
      data-testid="insert-rack-picker"
      className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[var(--studio-well-bg)]/45"
    >
      {/* Library Search & Categories Header */}
      <div className="shrink-0 px-3.5 py-2.5 border-b border-[var(--studio-border)] space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--studio-text-strong)]">
            <Library className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
            <span>{lang === 'ar' ? `مكتبة المؤثرات (${EFFECT_CATALOG.length})` : `Effects Library (${EFFECT_CATALOG.length})`}</span>
          </div>
          {addedNotice && (
            <span
              role="status"
              data-testid="insert-rack-added-notice"
              className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[var(--studio-teal-tint)] border border-[var(--studio-teal-border)] text-[var(--studio-teal-text)] whitespace-normal break-words"
            >
              {addedNotice}
            </span>
          )}
        </div>

        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-[var(--studio-text-muted)] absolute start-2.5 pointer-events-none" />
          <input
            ref={searchInputRef}
            type="search"
            data-testid="insert-rack-search"
            aria-label={lang === 'ar' ? 'ابحث عن مؤثر' : 'Search insert effects'}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              lang === 'ar' ? `ابحث في ${EFFECT_CATALOG.length} مؤثراً صوتياً...` : `Search ${EFFECT_CATALOG.length} studio plugins...`
            }
            className="w-full h-9 ps-8 pe-3 rounded-lg bg-[var(--studio-bg)] border border-[var(--studio-border)] text-xs text-[var(--studio-text-strong)] placeholder:text-[var(--studio-text-muted)] focus:outline-none focus:border-[var(--studio-teal)]"
          />
        </div>

        <div
          role="tablist"
          aria-label={lang === 'ar' ? 'تصنيفات المؤثرات' : 'Effect Categories'}
          className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5 flex-wrap"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedCategory === 'all'}
            data-testid="insert-rack-cat-all"
            onClick={() => setSelectedCategory('all')}
            className={`h-7 px-2.5 rounded-md text-[11px] font-bold shrink-0 transition-colors ${
              selectedCategory === 'all'
                ? 'studio-nav-active'
                : 'bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
            }`}
          >
            {lang === 'ar' ? `الكل (${EFFECT_CATALOG.length})` : `All (${EFFECT_CATALOG.length})`}
          </button>
          {EFFECT_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={selectedCategory === cat.id}
              data-testid={`insert-rack-cat-${cat.id}`}
              onClick={() => setSelectedCategory(cat.id)}
              className={`h-7 px-2.5 rounded-md text-[11px] font-bold shrink-0 transition-colors ${
                selectedCategory === cat.id
                  ? 'studio-nav-active'
                  : 'bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
              }`}
            >
              {lang === 'ar' ? cat.labelAr : cat.label}
            </button>
          ))}
        </div>
      </div>

      {/* Vertically Scrolling Catalog */}
      <div
        onScroll={() => {
          libraryScrollAtRef.current = Date.now();
        }}
        className="flex-1 min-h-0 overflow-y-auto studio-scroll px-3.5 py-2.5"
      >
        {filteredCatalog.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--studio-text-muted)]">
            {lang === 'ar' ? 'لم يتم العثور على مؤثرات مطابقة' : 'No matching plugins found'}
          </div>
        ) : (
          <div
            data-testid="insert-rack-library-grid"
            className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2"
          >
            {filteredCatalog.map((spec) => (
              <EffectCard
                key={spec.type}
                spec={spec}
                lang={lang}
                size="compact"
                isScrollingRef={libraryScrollAtRef}
                onSelect={handleAddEffect}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );

  const renderChannelHeader = (showAddAndBypass = true) => (
    <div className="px-3.5 py-2.5 [@media(max-height:520px)]:px-2 [@media(max-height:520px)]:py-1 border-b border-[var(--studio-border)] flex items-center justify-between gap-2 flex-wrap shrink-0 bg-[var(--studio-surface)]/80">
      <div className="min-w-0 flex items-center gap-2.5 flex-1">
        <div
          className="w-2.5 h-8 rounded-full shrink-0"
          style={{ backgroundColor: target.accentColor ?? 'var(--studio-violet)' }}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--studio-violet-tint)] text-[var(--studio-violet-light)] border border-[var(--studio-accent-border)] shrink-0">
              {targetKindLabel}
            </span>
            <h2
              dir="auto"
              className="text-sm font-bold text-[var(--studio-text-strong)] whitespace-normal break-words leading-snug"
            >
              {target.label}
            </h2>
          </div>
          <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-[var(--studio-text-muted)] mt-0.5">
            <span
              dir="ltr"
              className="tabular-nums font-mono whitespace-nowrap"
              data-testid="insert-rack-count"
            >
              {enabledCount}/{effects.length} {lang === 'ar' ? 'مفعل' : 'active'}
            </span>
          </div>
        </div>
      </div>

      {showAddAndBypass && (
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="insert-rack-bypass-all"
            disabled={effects.length === 0}
            aria-pressed={allBypassed}
            onClick={handleToggleBypassAll}
            className={`min-h-[44px] px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-40 ${
              allBypassed
                ? 'bg-[var(--studio-rec)]/20 border-[var(--studio-rec)]/60 text-[var(--studio-rec-text)]'
                : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            <span className="hidden sm:inline [@media(max-height:520px)]:!hidden">{lang === 'ar' ? 'تجاوز الكل' : 'Bypass all'}</span>
          </button>

          <button
            type="button"
            data-testid="insert-rack-toggle-add"
            onClick={handleAddButtonClick}
            aria-label={lang === 'ar' ? 'إضافة مؤثر' : 'Add effect'}
            className="min-h-[44px] min-w-[44px] px-2.5 rounded-lg studio-btn-primary text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden md:inline [@media(max-height:520px)]:!hidden">{lang === 'ar' ? 'إضافة مؤثر' : 'Add effect'}</span>
          </button>

          <button
            type="button"
            data-testid="insert-rack-close"
            aria-label={lang === 'ar' ? 'إغلاق حامل المؤثرات' : 'Close Insert Rack'}
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={
        lang === 'ar' ? `حامل مؤثرات ${target.label}` : `Insert FX Rack · ${target.label}`
      }
      data-testid="insert-rack-drawer"
      data-target-key={targetKey}
      onClick={onClose}
      className={`fixed inset-0 z-50 bg-black/70 flex ${
        isPortraitPhone ? 'items-stretch justify-stretch p-0' : 'items-center justify-center p-2 sm:p-4'
      }`}
    >
      <div
        ref={dialogPanelRef}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`${
          isPortraitPhone
            ? 'w-full h-[100dvh] rounded-none border-0 safe-area-shell'
            : 'w-[92vw] max-w-[1160px] h-[92dvh] rounded-2xl border'
        } studio-glass-panel border-[var(--studio-border)] flex flex-col overflow-hidden text-[var(--studio-text)] shadow-2xl outline-none`}
      >
        {isPortraitPhone ? (
          /* PORTRAIT PHONE FULL-SCREEN TABBED LAYOUT */
          <div
            dir={lang === 'ar' ? 'rtl' : 'ltr'}
            className="flex-1 min-h-0 flex flex-col overflow-hidden"
          >
            {renderChannelHeader(true)}

            {/* Chain / Library Tabs */}
            <div
              role="tablist"
              aria-label={lang === 'ar' ? 'تبويبات حامل المؤثرات' : 'Insert Rack Views'}
              className="px-3.5 py-2 border-b border-[var(--studio-border)] bg-[var(--studio-well-bg)]/60 grid grid-cols-2 gap-2 shrink-0"
            >
              <button
                type="button"
                role="tab"
                data-testid="insert-rack-tab-chain"
                aria-selected={mobileTab === 'chain'}
                onClick={() => setMobileTab('chain')}
                className={`min-h-[44px] px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-colors ${
                  mobileTab === 'chain'
                    ? 'studio-nav-active border-transparent'
                    : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>
                  {lang === 'ar' ? `السلسلة (${effects.length})` : `Chain (${effects.length})`}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                data-testid="insert-rack-tab-library"
                aria-selected={mobileTab === 'library'}
                onClick={() => setMobileTab('library')}
                className={`min-h-[44px] px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-colors ${
                  mobileTab === 'library'
                    ? 'studio-nav-active border-transparent'
                    : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                }`}
              >
                <Library className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? `المكتبة (${EFFECT_CATALOG.length})` : `Library (${EFFECT_CATALOG.length})`}</span>
              </button>
            </div>

            {mobileTab === 'chain' ? renderChainBody() : renderLibraryBody()}
          </div>
        ) : (
          /* DESKTOP & LANDSCAPE FULL TWO-PANE LAYOUT: FIXED PHYSICAL LEFT = CHAIN, RIGHT = LIBRARY IN BOTH AR & EN */
          <div
            dir="ltr"
            data-testid="insert-rack-two-pane"
            className="flex-1 min-h-0 grid grid-cols-2 overflow-hidden"
          >
            {/* LEFT PANE: CHANNEL CHAIN (Always physical left) */}
            <section
              dir={lang === 'ar' ? 'rtl' : 'ltr'}
              data-testid="insert-rack-chain-pane"
              aria-label={lang === 'ar' ? 'سلسلة مؤثرات القناة' : 'Channel Effects Chain'}
              className="min-w-0 min-h-0 flex flex-col overflow-hidden border-r border-[var(--studio-border)]"
            >
              {renderChannelHeader(true)}
              {renderChainBody()}
            </section>

            {/* RIGHT PANE: EFFECTS LIBRARY (Always physical right) */}
            <section
              dir={lang === 'ar' ? 'rtl' : 'ltr'}
              data-testid="insert-rack-library-pane"
              aria-label={lang === 'ar' ? 'مكتبة المؤثرات' : 'Effects Library'}
              className="min-w-0 min-h-0 flex flex-col overflow-hidden"
            >
              {renderLibraryBody()}
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
