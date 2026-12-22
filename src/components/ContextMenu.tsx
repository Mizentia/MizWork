import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ArrowLeftRight,
  Check,
  ClipboardCopy,
  ClipboardPaste,
  Columns3,
  Copy,
  GripHorizontal,
  Link2,
  Maximize2,
  Pencil,
  Plus,
  Rows3,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  CARD_TEMPLATE_LIST,
  getCardTemplate,
  getStatusLabelForCard,
} from '../config/cardTemplates';
import { translateUiString } from '../i18n/bnDictionary';
import { CARD_TYPE_LABELS_I18N, PRIORITY_LABELS_I18N, STATUS_LABELS_I18N, useT } from '../i18n/translations';
import { useWorkflowStore } from '../store/useWorkflowStore';
import type {
  ContextMenuState,
  TaskPriority,
  TaskStatus,
} from '../types/workflow';

const STATUS_OPTIONS: { value: TaskStatus; dot: string }[] = [
  { value: 'todo', dot: 'bg-slate-400' },
  { value: 'in_progress', dot: 'bg-blue-500' },
  { value: 'review', dot: 'bg-amber-500' },
  { value: 'done', dot: 'bg-emerald-500' },
];

const PRIORITY_OPTIONS: { value: TaskPriority; label: string; dot: string }[] = [
  { value: 'low', label: 'Low', dot: 'bg-slate-400' },
  { value: 'medium', label: 'Med', dot: 'bg-sky-500' },
  { value: 'high', label: 'High', dot: 'bg-amber-500' },
  { value: 'urgent', label: 'Urgent', dot: 'bg-rose-500' },
];

const CARD_COLORS = [
  '#6366f1',
  '#8b5cf6',
  '#ec4899',
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#64748b',
];

const EDGE_COLORS = [
  { label: 'Default', value: '' },
  { label: 'Indigo', value: '#6366f1' },
  { label: 'Emerald', value: '#10b981' },
  { label: 'Amber', value: '#f59e0b' },
  { label: 'Rose', value: '#ef4444' },
  { label: 'Sky', value: '#0ea5e9' },
];

interface ContextMenuProps {
  menu: ContextMenuState | null;
  onClose: () => void;
  onFitView?: () => void;
  onAutoLayout?: (dir: 'LR' | 'TB') => void;
}

function installOutsideClickSwallower(): void {
  const events = ['mousedown', 'pointerup', 'mouseup', 'click'] as const;
  let timerId = 0;

  const cleanup = () => {
    if (timerId) {
      window.clearTimeout(timerId);
      timerId = 0;
    }
    events.forEach((evt) => window.removeEventListener(evt, swallow, { capture: true }));
  };

  const swallow = (ev: Event) => {
    if ('button' in ev && (ev as MouseEvent).button === 2) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.type === 'click') {
      cleanup();
    } else if (ev.type === 'mouseup') {
      if (timerId) window.clearTimeout(timerId);
      timerId = window.setTimeout(cleanup, 40);
    }
  };

  events.forEach((evt) => window.addEventListener(evt, swallow, { capture: true }));
  timerId = window.setTimeout(cleanup, 500);
}

export function ContextMenu({ menu, onClose, onFitView, onAutoLayout }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);
  const coordsRef = useRef<{ left: number; top: number }>({ left: 0, top: 0 });
  const [coords, setCoords] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const projects = useWorkflowStore((s) => s.projects);
  const { language } = useT();
  const isBn = language === 'bn';
  const tr = (text: string) => translateUiString(text, language);
  const activeProjectId = useWorkflowStore((s) => s.activeProjectId);
  const clipboardCard = useWorkflowStore((s) => s.clipboardCard);
  const openCreateCardModal = useWorkflowStore((s) => s.openCreateCardModal);
  const updateCardData = useWorkflowStore((s) => s.updateCardData);
  const copyCard = useWorkflowStore((s) => s.copyCard);
  const pasteCard = useWorkflowStore((s) => s.pasteCard);
  const duplicateCard = useWorkflowStore((s) => s.duplicateCard);
  const deleteCard = useWorkflowStore((s) => s.deleteCard);
  const setSelectedNodeId = useWorkflowStore((s) => s.setSelectedNodeId);
  const setSelectedEdgeId = useWorkflowStore((s) => s.setSelectedEdgeId);
  const requestTitleFocus = useWorkflowStore((s) => s.requestTitleFocus);
  const updateEdge = useWorkflowStore((s) => s.updateEdge);
  const reverseEdge = useWorkflowStore((s) => s.reverseEdge);
  const deleteEdge = useWorkflowStore((s) => s.deleteEdge);
  const selectAllNodes = useWorkflowStore((s) => s.selectAllNodes);
  const fixAllOverlaps = useWorkflowStore((s) => s.fixAllOverlaps);
  const undo = useWorkflowStore((s) => s.undo);
  const addToast = useWorkflowStore((s) => s.addToast);

  coordsRef.current = coords;

  useLayoutEffect(() => {
    setIsDragging(false);
    isDraggingRef.current = false;
    if (!menu) return;
    const el = menuRef.current;
    if (!el) {
      coordsRef.current = { left: menu.x, top: menu.y };
      setCoords({ left: menu.x, top: menu.y });
      return;
    }
    const rect = el.getBoundingClientRect();
    const maxX = Math.max(8, window.innerWidth - rect.width - 8);
    const maxY = Math.max(8, window.innerHeight - rect.height - 8);
    const next = {
      left: Math.min(Math.max(8, menu.x), maxX),
      top: Math.min(Math.max(8, menu.y), maxY),
    };
    coordsRef.current = next;
    setCoords(next);
  }, [menu]);

  useEffect(() => {
    if (!menu) return;

    const handleOutsidePointerDown = (e: PointerEvent) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) {
        return;
      }
      // Let right-clicks pass through so right-clicking another card/edge/pane replaces this popup
      if (e.button === 2 || (e.button === 0 && e.ctrlKey)) {
        return;
      }
      // First outside left-click/tap ONLY closes the popup without selecting/opening any card
      e.preventDefault();
      e.stopPropagation();
      installOutsideClickSwallower();
      onClose();
    };

    const handleOutsideContextMenu = (e: MouseEvent) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      // If no canvas/board target prevented default to replace the popup, close it
      if (!e.defaultPrevented) {
        onClose();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };

    const handleScroll = (e: Event) => {
      if (isDraggingRef.current) return;
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      onClose();
    };

    window.addEventListener('pointerdown', handleOutsidePointerDown, { capture: true });
    window.addEventListener('contextmenu', handleOutsideContextMenu);
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    window.addEventListener('scroll', handleScroll, true);

    return () => {
      window.removeEventListener('pointerdown', handleOutsidePointerDown, { capture: true });
      window.removeEventListener('contextmenu', handleOutsideContextMenu);
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [menu, onClose]);

  const startMenuDrag = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const el = menuRef.current;
    const width = el?.offsetWidth ?? 272;
    const height = el?.offsetHeight ?? 320;
    const offsetX = e.clientX - coordsRef.current.left;
    const offsetY = e.clientY - coordsRef.current.top;

    isDraggingRef.current = true;
    setIsDragging(true);

    const onMove = (ev: PointerEvent) => {
      ev.preventDefault();
      const maxX = Math.max(8, window.innerWidth - width - 8);
      const maxY = Math.max(8, window.innerHeight - height - 8);
      const next = {
        left: Math.min(Math.max(8, ev.clientX - offsetX), maxX),
        top: Math.min(Math.max(8, ev.clientY - offsetY), maxY),
      };
      coordsRef.current = next;
      setCoords(next);
    };

    const onUp = () => {
      isDraggingRef.current = false;
      setIsDragging(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  if (!menu) return null;

  const activeProject = projects.find((p) => p.id === activeProjectId);
  if (!activeProject) return null;

  return (
    <div
      ref={menuRef}
      data-dismissible-popup="true"
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: coords.left, top: coords.top }}
      className={`fixed z-[60] w-[min(272px,calc(100vw-16px))] max-h-[80dvh] overflow-y-auto rounded-2xl border bg-white/95 p-2 text-xs shadow-2xl backdrop-blur-xl transition-shadow dark:bg-slate-900/95 ${
        isDragging
          ? 'border-indigo-400 ring-2 ring-indigo-500/35 shadow-indigo-500/20 dark:border-indigo-500 dark:ring-indigo-400/40'
          : 'border-slate-200/90 dark:border-slate-800'
      }`}
    >
      {menu.kind === 'node' && (() => {
        const node = activeProject.nodes.find((n) => n.id === menu.nodeId);
        if (!node) return null;
        const { data } = node;
        const tpl = getCardTemplate(data.cardType);

        return (
          <div className="space-y-2.5">
            {/* Draggable Card Header */}
            <div
              onPointerDown={startMenuDrag}
              title="Drag to move popup"
              className="flex cursor-grab touch-none select-none items-center gap-2 border-b border-slate-100 px-1.5 pb-2 active:cursor-grabbing dark:border-slate-800"
            >
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: data.color || tpl.defaultColor }}
              />
              <span className="font-display flex-1 truncate font-bold text-slate-900 dark:text-white">
                {data.title || 'Untitled Card'}
              </span>
              <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </div>

            {/* Quick Status */}
            <div>
              <span className="mb-1 block px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {tr('Status')}
              </span>
              <div className="grid grid-cols-2 gap-1">
                {STATUS_OPTIONS.map((opt) => {
                  const active = data.status === opt.value;
                  const label = isBn
                    ? STATUS_LABELS_I18N.bn[opt.value]
                    : getStatusLabelForCard(data.cardType, opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        updateCardData(node.id, { status: opt.value });
                        onClose();
                      }}
                      className={`flex items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-[10.5px] font-semibold transition ${
                        active
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${active ? 'bg-white' : opt.dot}`} />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quick Priority (only for priority-based categories) */}
            {tpl.usesPriority && (
              <div>
                <span className="mb-1 block px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {tr('Priority')}
                </span>
                <div className="grid grid-cols-4 gap-1">
                  {PRIORITY_OPTIONS.map((opt) => {
                    const active = data.priority === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          updateCardData(node.id, { priority: opt.value });
                          onClose();
                        }}
                        className={`flex items-center justify-center gap-1 rounded-lg px-1 py-1.5 text-[10px] font-semibold transition ${
                          active
                            ? 'bg-indigo-600 text-white shadow-xs dark:bg-indigo-500'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                        }`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${opt.dot}`} />
                        <span>{isBn ? PRIORITY_LABELS_I18N.bn[opt.value] : opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Quick Card Category */}
            <div>
              <span className="mb-1 block px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {tr('Card Category')}
              </span>
              <div className="grid grid-cols-3 gap-1">
                {CARD_TEMPLATE_LIST.map(({ type, defaultColor, Icon }) => {
                  const active = data.cardType === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => {
                        updateCardData(node.id, { cardType: type });
                        onClose();
                      }}
                      className={`flex flex-col items-center gap-0.5 rounded-lg py-1.5 text-[10px] font-semibold transition ${
                        active
                          ? 'bg-indigo-50 text-indigo-600 ring-1 ring-indigo-500/40 dark:bg-indigo-950/70 dark:text-indigo-300'
                          : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" style={{ color: defaultColor }} />
                      <span>{CARD_TYPE_LABELS_I18N[language][type]}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Color Swatches */}
            <div>
              <span className="mb-1.5 block px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {tr('Accent Color')}
              </span>
              <div className="flex items-center justify-between px-1">
                {CARD_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Set card color ${c}`}
                    onClick={() => {
                      updateCardData(node.id, { color: c });
                      onClose();
                    }}
                    className="flex h-5 w-5 items-center justify-center rounded-full transition hover:scale-115"
                    style={{ backgroundColor: c }}
                  >
                    {data.color === c && <Check className="h-3 w-3 text-white" />}
                  </button>
                ))}
              </div>
            </div>

            <div className="h-px bg-slate-100 dark:bg-slate-800" />

            {/* Card Actions */}
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setSelectedNodeId(node.id);
                  requestTitleFocus();
                  onClose();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Pencil className="h-3.5 w-3.5 text-indigo-500" />
                <span className="flex-1">{isBn ? 'শিরোনাম ও বিস্তারিত এডিট' : 'Edit Title & Details'}</span>
                <kbd className="text-[10px] text-slate-400">Enter</kbd>
              </button>

              <button
                type="button"
                onClick={() => {
                  openCreateCardModal({ connectFromNodeId: node.id });
                  onClose();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5 text-emerald-500" />
                <span className="flex-1">{isBn ? 'সংযুক্ত পরবর্তী ধাপ যোগ' : 'Add Connected Next Step'}</span>
                <kbd className="text-[10px] text-slate-400">⇧↵</kbd>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (copyCard(node.id)) {
                    addToast({ message: `Copied "${data.title || 'Card'}"`, type: 'info' });
                  }
                  onClose();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <ClipboardCopy className="h-3.5 w-3.5 text-sky-500" />
                <span className="flex-1">{tr('Copy Card')}</span>
                <kbd className="text-[10px] text-slate-400">⌘C</kbd>
              </button>

              <button
                type="button"
                onClick={() => {
                  duplicateCard(node.id);
                  addToast({ message: 'Card duplicated', type: 'success' });
                  onClose();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Copy className="h-3.5 w-3.5 text-violet-500" />
                <span className="flex-1">{tr('Duplicate')}</span>
                <kbd className="text-[10px] text-slate-400">⌘D</kbd>
              </button>

              <div className="my-1 h-px bg-slate-100 dark:bg-slate-800" />

              <button
                type="button"
                onClick={() => {
                  const title = data.title || 'Card';
                  deleteCard(node.id);
                  onClose();
                  addToast({
                    message: `Deleted "${title}"`,
                    type: 'info',
                    actionLabel: 'Undo',
                    onAction: () => {
                      undo();
                    },
                  });
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left font-semibold text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span className="flex-1">{tr('Delete Card')}</span>
                <kbd className="text-[10px] opacity-70">Del</kbd>
              </button>
            </div>
          </div>
        );
      })()}

      {menu.kind === 'pane' && (
        <div className="space-y-1.5">
          <div
            onPointerDown={startMenuDrag}
            title="Drag to move popup"
            className="flex cursor-grab touch-none select-none items-center justify-between border-b border-slate-100 px-1.5 pb-1.5 active:cursor-grabbing dark:border-slate-800"
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {isBn ? 'এখানে নতুন কার্ড তৈরি করুন' : 'Create Card Here'}
            </span>
            <GripHorizontal className="h-3.5 w-3.5 text-slate-400" />
          </div>

          <div className="grid grid-cols-2 gap-1">
            {CARD_TEMPLATE_LIST.map(({ type, defaultColor, Icon }) => (
              <button
                key={type}
                type="button"
                onClick={() => {
                  openCreateCardModal({
                    cardType: type,
                    position: {
                      x: menu.flowPosition.x - 132,
                      y: menu.flowPosition.y - 55,
                    },
                  });
                  onClose();
                }}
                className="flex items-center gap-2 rounded-xl bg-slate-50 px-2.5 py-2 text-left font-semibold text-slate-700 transition hover:bg-indigo-50 hover:text-indigo-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300"
              >
                <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: defaultColor }} />
                <span>{CARD_TYPE_LABELS_I18N[language][type]}</span>
              </button>
            ))}
          </div>

          <div className="my-1 h-px bg-slate-100 dark:bg-slate-800" />

          <button
            type="button"
            disabled={!clipboardCard}
            onClick={() => {
              const id = pasteCard({
                x: menu.flowPosition.x - 132,
                y: menu.flowPosition.y - 55,
              });
              if (id) {
                addToast({ message: 'Pasted card onto canvas', type: 'success' });
              }
              onClose();
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left font-medium text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ClipboardPaste className="h-3.5 w-3.5 text-indigo-500" />
            <span className="flex-1 truncate">
              {clipboardCard
                ? isBn
                  ? `"${clipboardCard.data.title || 'কার্ড'}" পেস্ট করুন`
                  : `Paste "${clipboardCard.data.title || 'Card'}"`
                : isBn
                ? 'কার্ড পেস্ট করুন (খালি)'
                : 'Paste Card (Empty)'}
            </span>
            <kbd className="text-[10px] text-slate-400">⌘V</kbd>
          </button>

          {onAutoLayout && (
            <>
              <button
                type="button"
                onClick={() => {
                  onAutoLayout('LR');
                  onClose();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Columns3 className="h-3.5 w-3.5 text-sky-500" />
                <span>{isBn ? 'অটো লেআউট (বাম → ডান)' : 'Auto Layout (Left → Right)'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onAutoLayout('TB');
                  onClose();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Rows3 className="h-3.5 w-3.5 text-sky-500" />
                <span>{isBn ? 'অটো লেআউট (উপর → নিচ)' : 'Auto Layout (Top → Bottom)'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              const count = fixAllOverlaps();
              addToast({
                message:
                  count > 0
                    ? `Separated ${count} overlapping card(s)`
                    : 'No overlapping cards found',
                type: count > 0 ? 'success' : 'info',
              });
              onClose();
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            <span>{isBn ? 'কার্ড ওভারল্যাপ ঠিক করুন' : 'Fix Card Overlaps'}</span>
          </button>

          <div className="my-1 h-px bg-slate-100 dark:bg-slate-800" />

          <button
            type="button"
            onClick={() => {
              selectAllNodes();
              onClose();
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-500" />
            <span className="flex-1">{tr('Select All Cards')}</span>
            <kbd className="text-[10px] text-slate-400">⌘A</kbd>
          </button>

          {onFitView && (
            <button
              type="button"
              onClick={() => {
                onFitView();
                onClose();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Maximize2 className="h-3.5 w-3.5 text-slate-500" />
              <span className="flex-1">{isBn ? 'ডায়াগ্রাম স্ক্রিনে ফিট করুন' : 'Fit Diagram to Screen'}</span>
              <kbd className="text-[10px] text-slate-400">0</kbd>
            </button>
          )}
        </div>
      )}

      {menu.kind === 'edge' && (() => {
        const edge = activeProject.edges.find((e) => e.id === menu.edgeId);
        if (!edge) return null;
        const src = activeProject.nodes.find((n) => n.id === edge.source);
        const tgt = activeProject.nodes.find((n) => n.id === edge.target);
        const currentColor = typeof edge.style?.stroke === 'string' ? edge.style.stroke : '';
        const isDashed = Boolean(edge.style?.strokeDasharray);

        return (
          <div className="space-y-2">
            <div
              onPointerDown={startMenuDrag}
              title="Drag to move popup"
              className="flex cursor-grab touch-none select-none items-center gap-1.5 border-b border-slate-100 px-1.5 pb-2 active:cursor-grabbing dark:border-slate-800"
            >
              <Link2 className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
              <span className="flex-1 truncate font-bold text-slate-800 dark:text-white">
                {src?.data.title ?? (isBn ? 'উৎস' : 'Source')} → {tgt?.data.title ?? (isBn ? 'লক্ষ্য' : 'Target')}
              </span>
              <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </div>

            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setSelectedEdgeId(edge.id);
                  onClose();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Pencil className="h-3.5 w-3.5 text-indigo-500" />
                <span>{isBn ? 'লেবেল ও স্টাইল এডিট' : 'Edit Label & Style'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  updateEdge(edge.id, { animated: !edge.animated });
                  onClose();
                }}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <span>{isBn ? 'অ্যানিমেটেড ফ্লো' : 'Animated Flow'}</span>
                {edge.animated && <Check className="h-3.5 w-3.5 text-indigo-500" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  updateEdge(edge.id, { dashed: !isDashed });
                  onClose();
                }}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <span>{isBn ? 'ড্যাশড সংযোগ লাইন' : 'Dashed Connector'}</span>
                {isDashed && <Check className="h-3.5 w-3.5 text-indigo-500" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (reverseEdge(edge.id)) {
                    addToast({ message: 'Connection direction reversed', type: 'info' });
                  }
                  onClose();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <ArrowLeftRight className="h-3.5 w-3.5 text-sky-500" />
                <span>{tr('Reverse Direction')}</span>
              </button>
            </div>

            <div className="px-1 pt-0.5">
              <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {tr('Line Color')}
              </span>
              <div className="flex items-center gap-2">
                {EDGE_COLORS.map((swatch) => (
                  <button
                    key={swatch.label}
                    type="button"
                    title={swatch.label}
                    aria-label={`Set line color ${swatch.label}`}
                    onClick={() => {
                      updateEdge(edge.id, { color: swatch.value });
                      onClose();
                    }}
                    className={`flex h-5 w-5 items-center justify-center rounded-full border transition hover:scale-115 ${
                      swatch.value ? 'border-transparent' : 'border-slate-300 bg-slate-400'
                    }`}
                    style={swatch.value ? { backgroundColor: swatch.value } : undefined}
                  >
                    {currentColor === swatch.value && <Check className="h-3 w-3 text-white" />}
                  </button>
                ))}
              </div>
            </div>

            <div className="my-1 h-px bg-slate-100 dark:bg-slate-800" />

            <button
              type="button"
              onClick={() => {
                deleteEdge(edge.id);
                onClose();
                addToast({
                  message: 'Connection deleted',
                  type: 'info',
                  actionLabel: 'Undo',
                  onAction: () => {
                    undo();
                  },
                });
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left font-semibold text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{tr('Delete Connection')}</span>
            </button>
          </div>
        );
      })()}
    </div>
  );
}
