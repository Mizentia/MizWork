import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  ExternalLink,
  Eye,
  GripHorizontal,
  GripVertical,
  Link2,
  Pencil,
  Pin,
  Plus,
  Target,
} from 'lucide-react';
import { getCardTemplate, NOTE_TONE_META } from '../config/cardTemplates';
import { STATUS_LABELS_I18N, useT } from '../i18n/translations';
import { releaseAnimationLock, setAnimationLock } from '../store/useAnimationStore';
import { useWorkflowStore } from '../store/useWorkflowStore';
import { getEffectivePermissions } from '../utils/shareLink';
import { ContextMenu } from './ContextMenu';
import type {
  ContextMenuState,
  TaskPriority,
  TaskStatus,
  WorkflowNode,
} from '../types/workflow';
import { getCardCompletion, getInitials, isOverdue, matchesCardFilters } from '../utils/projectValidation';

const DEFAULT_COLUMNS: { id: TaskStatus; title: string; dot: string }[] = [
  { id: 'todo', title: 'To Do', dot: 'bg-slate-400' },
  { id: 'in_progress', title: 'In Progress', dot: 'bg-blue-500' },
  { id: 'review', title: 'In Review', dot: 'bg-amber-500' },
  { id: 'done', title: 'Done', dot: 'bg-emerald-500' },
];

const COLUMN_META = new Map(DEFAULT_COLUMNS.map((c) => [c.id, c]));

const PRIORITY_BADGE: Record<TaskPriority, { pill: string; dot: string }> = {
  low: {
    pill: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    dot: 'bg-slate-400',
  },
  medium: {
    pill: 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
    dot: 'bg-sky-500',
  },
  high: {
    pill: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
    dot: 'bg-amber-500',
  },
  urgent: {
    pill: 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
    dot: 'bg-rose-500',
  },
};

type ActiveDrag =
  | {
      kind: 'card';
      nodeId: string;
      x: number;
      y: number;
      offsetX: number;
      offsetY: number;
      width: number;
    }
  | {
      kind: 'column';
      status: TaskStatus;
      x: number;
      y: number;
    };

export function BoardView() {
  const boardScrollRef = useRef<HTMLDivElement>(null);
  const justDraggedRef = useRef(false);

  const projects = useWorkflowStore((s) => s.projects);
  const { language, n } = useT();
  const activeProjectId = useWorkflowStore((s) => s.activeProjectId);
  const searchQuery = useWorkflowStore((s) => s.searchQuery);
  const statusFilter = useWorkflowStore((s) => s.statusFilter);
  const priorityFilter = useWorkflowStore((s) => s.priorityFilter);
  const cardTypeFilter = useWorkflowStore((s) => s.cardTypeFilter);
  const clearFilters = useWorkflowStore((s) => s.clearFilters);
  const setStatusFilter = useWorkflowStore((s) => s.setStatusFilter);
  const selectedNodeId = useWorkflowStore((s) => s.selectedNodeId);
  const sharedSession = useWorkflowStore((s) => s.sharedSession);
  const viewOnlyMode = useWorkflowStore((s) => s.viewOnlyMode);
  const toggleViewOnlyMode = useWorkflowStore((s) => s.toggleViewOnlyMode);
  const expandAllCards = useWorkflowStore((s) => s.expandAllCards);
  const expandedCardIds = useWorkflowStore((s) => s.expandedCardIds);
  const toggleExpandAllCards = useWorkflowStore((s) => s.toggleExpandAllCards);
  const toggleCardExpanded = useWorkflowStore((s) => s.toggleCardExpanded);
  const toggleSubtask = useWorkflowStore((s) => s.toggleSubtask);
  const addToast = useWorkflowStore((s) => s.addToast);
  const panToNodeTick = useWorkflowStore((s) => s.panToNodeTick);
  const setSelectedNodeId = useWorkflowStore((s) => s.setSelectedNodeId);
  const hoverSelectNode = useWorkflowStore((s) => s.hoverSelectNode);
  const scheduleHoverDeselect = useWorkflowStore((s) => s.scheduleHoverDeselect);
  const updateCardData = useWorkflowStore((s) => s.updateCardData);
  const openCreateCardModal = useWorkflowStore((s) => s.openCreateCardModal);
  const reorderBoardColumns = useWorkflowStore((s) => s.reorderBoardColumns);
  const moveBoardCard = useWorkflowStore((s) => s.moveBoardCard);
  const setBoardScrollLeft = useWorkflowStore((s) => s.setBoardScrollLeft);

  const scrollSaveTimerRef = useRef<number | null>(null);
  const pendingScrollRef = useRef<{ projectId: string; scrollLeft: number } | null>(null);
  const activePointerCleanupRef = useRef<(() => void) | null>(null);
  const lastPanTickRef = useRef(panToNodeTick);
  const touchCardPressRef = useRef(false);
  const touchPressTimerRef = useRef<number | null>(null);

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);
  const [cardDropTarget, setCardDropTarget] = useState<{
    status: TaskStatus;
    index: number;
  } | null>(null);
  const [colDropTarget, setColDropTarget] = useState<{
    status: TaskStatus;
    side: 'before' | 'after';
  } | null>(null);
  const [recentlyMovedId, setRecentlyMovedId] = useState<string | null>(null);
  const [recentlyMovedCol, setRecentlyMovedCol] = useState<TaskStatus | null>(null);
  const [isPanning, setIsPanning] = useState(false);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId),
    [projects, activeProjectId]
  );

  const perms = getEffectivePermissions(sharedSession, viewOnlyMode);
  const isShared = Boolean(sharedSession);
  const canInspect = perms.allowInspectDetails || perms.allowEditCards;
  const canInteractive = perms.allowEditCards || perms.allowInteractiveCheck;
  const canReorder = perms.allowDragAndDrop;
  const canMoveStatusArrows = perms.allowEditCards || perms.allowInteractiveCheck || perms.allowDragAndDrop;
  const canExpandCards = !sharedSession || Boolean(perms.allowExpandedCards);

  const flushScroll = useCallback(() => {
    if (scrollSaveTimerRef.current !== null) {
      window.clearTimeout(scrollSaveTimerRef.current);
      scrollSaveTimerRef.current = null;
    }
    const pending = pendingScrollRef.current;
    if (pending) {
      pendingScrollRef.current = null;
      useWorkflowStore.getState().setBoardScrollLeft(pending.projectId, pending.scrollLeft);
    }
  }, []);

  useEffect(() => {
    setAnimationLock('board-drag', Boolean(activeDrag));
  }, [activeDrag]);

  useEffect(() => {
    setAnimationLock('board-pan', isPanning);
  }, [isPanning]);

  useEffect(() => {
    setAnimationLock('board-menu', Boolean(contextMenu));
  }, [contextMenu]);

  useEffect(() => {
    window.addEventListener('beforeunload', flushScroll);
    window.addEventListener('pagehide', flushScroll);
    return () => {
      releaseAnimationLock('board-drag');
      releaseAnimationLock('board-pan');
      releaseAnimationLock('board-menu');
      activePointerCleanupRef.current?.();
      if (touchPressTimerRef.current !== null) {
        window.clearTimeout(touchPressTimerRef.current);
        touchPressTimerRef.current = null;
      }
      flushScroll();
      window.removeEventListener('beforeunload', flushScroll);
      window.removeEventListener('pagehide', flushScroll);
    };
  }, [flushScroll]);

  useEffect(() => {
    if (panToNodeTick <= lastPanTickRef.current) return;
    lastPanTickRef.current = panToNodeTick;
    const currentSelectedId = useWorkflowStore.getState().selectedNodeId;
    const container = boardScrollRef.current;
    if (!currentSelectedId || !container) return;
    const cardEl = Array.from(
      container.querySelectorAll<HTMLElement>('[data-board-card]')
    ).find((el) => el.dataset.boardCard === currentSelectedId);
    cardEl?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [panToNodeTick]);

  useEffect(() => {
    const el = boardScrollRef.current;
    if (!el || !activeProjectId) return;
    flushScroll();
    const saved = useWorkflowStore.getState().boardScrollLeftByProject[activeProjectId] ?? 0;
    const raf = requestAnimationFrame(() => {
      el.scrollLeft = saved;
    });
    return () => {
      flushScroll();
      cancelAnimationFrame(raf);
    };
  }, [activeProjectId, flushScroll]);

  const handleBoardScroll = useCallback(() => {
    const el = boardScrollRef.current;
    if (!el || !activeProjectId) return;
    const projId = activeProjectId;
    pendingScrollRef.current = { projectId: projId, scrollLeft: el.scrollLeft };
    if (scrollSaveTimerRef.current !== null) {
      window.clearTimeout(scrollSaveTimerRef.current);
    }
    scrollSaveTimerRef.current = window.setTimeout(() => {
      scrollSaveTimerRef.current = null;
      const pending = pendingScrollRef.current;
      if (pending && pending.projectId === projId) {
        pendingScrollRef.current = null;
        setBoardScrollLeft(pending.projectId, pending.scrollLeft);
      }
    }, 80);
  }, [activeProjectId, setBoardScrollLeft]);

  const orderedColumns = useMemo(() => {
    const saved = activeProject?.boardColumnOrder ?? [];
    const valid = saved.filter((s) => COLUMN_META.has(s));
    const unique = Array.from(new Set(valid));
    const fullOrder: TaskStatus[] = [
      ...unique,
      ...DEFAULT_COLUMNS.map((c) => c.id).filter((id) => !unique.includes(id)),
    ];
    return fullOrder.map((id) => COLUMN_META.get(id)!);
  }, [activeProject?.boardColumnOrder]);

  const hasActiveFilter =
    searchQuery.trim().length > 0 ||
    statusFilter !== 'all' ||
    priorityFilter !== 'all' ||
    cardTypeFilter !== 'all';

  const filteredNodes = useMemo(() => {
    if (!activeProject) return [];
    return activeProject.nodes.filter((n) =>
      matchesCardFilters(n, searchQuery, statusFilter, priorityFilter, cardTypeFilter)
    );
  }, [activeProject, searchQuery, statusFilter, priorityFilter, cardTypeFilter]);

  const visibleColumns = useMemo(
    () =>
      statusFilter === 'all'
        ? orderedColumns
        : orderedColumns.filter((c) => c.id === statusFilter),
    [orderedColumns, statusFilter]
  );

  const dragStateRef = useRef<{
    activeDrag: ActiveDrag | null;
    cardDropTarget: { status: TaskStatus; index: number } | null;
    colDropTarget: { status: TaskStatus; side: 'before' | 'after' } | null;
  }>({ activeDrag: null, cardDropTarget: null, colDropTarget: null });

  dragStateRef.current = { activeDrag, cardDropTarget, colDropTarget };

  const computeCardDrop = useCallback(
    (clientX: number, clientY: number, draggedNodeId: string) => {
      const container = boardScrollRef.current;
      if (!container) return null;

      const colEls = Array.from(
        container.querySelectorAll<HTMLElement>('[data-board-col]')
      );
      if (colEls.length === 0) return null;

      let targetColEl = colEls.find((el) => {
        const r = el.getBoundingClientRect();
        return clientX >= r.left && clientX <= r.right;
      });

      if (!targetColEl) {
        let bestDist = Infinity;
        for (const el of colEls) {
          const r = el.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          const d = Math.abs(clientX - cx);
          if (d < bestDist) {
            bestDist = d;
            targetColEl = el;
          }
        }
      }

      if (!targetColEl) return null;
      const status = targetColEl.dataset.boardCol as TaskStatus;
      const cardEls = Array.from(
        targetColEl.querySelectorAll<HTMLElement>('[data-board-card]')
      ).filter((el) => el.dataset.boardCard !== draggedNodeId);

      let index = cardEls.length;
      for (let i = 0; i < cardEls.length; i += 1) {
        const rect = cardEls[i].getBoundingClientRect();
        if (clientY < rect.top + rect.height / 2) {
          index = i;
          break;
        }
      }

      return { status, index };
    },
    []
  );

  const computeColumnDrop = useCallback((clientX: number, sourceStatus: TaskStatus) => {
    const container = boardScrollRef.current;
    if (!container) return null;

    const colEls = Array.from(container.querySelectorAll<HTMLElement>('[data-board-col]'));
    for (const el of colEls) {
      const r = el.getBoundingClientRect();
      if (clientX >= r.left && clientX <= r.right) {
        const status = el.dataset.boardCol as TaskStatus;
        if (status === sourceStatus) return null;
        const side: 'before' | 'after' = clientX < r.left + r.width / 2 ? 'before' : 'after';
        return { status, side };
      }
    }
    return null;
  }, []);

  // Auto-scroll horizontally & vertically while dragging cards or columns near edges
  useEffect(() => {
    if (!activeDrag) return;
    let rafId = 0;

    const tick = () => {
      const drag = dragStateRef.current.activeDrag;
      const container = boardScrollRef.current;
      if (drag && container) {
        const rect = container.getBoundingClientRect();
        const edge = 56;
        if (drag.x < rect.left + edge) {
          container.scrollLeft -= 10;
        } else if (drag.x > rect.right - edge) {
          container.scrollLeft += 10;
        }

        if (drag.kind === 'card') {
          const drop = dragStateRef.current.cardDropTarget;
          if (drop) {
            const listEl = container.querySelector<HTMLElement>(
              `[data-board-col="${drop.status}"] [data-col-cards]`
            );
            if (listEl) {
              const lr = listEl.getBoundingClientRect();
              if (drag.y < lr.top + 42) {
                listEl.scrollTop -= 8;
              } else if (drag.y > lr.bottom - 42) {
                listEl.scrollTop += 8;
              }
            }
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [activeDrag]);

  const startCardPointerDown = (
    e: ReactPointerEvent<HTMLElement>,
    nodeId: string,
    fromGrip: boolean
  ) => {
    if (!canReorder) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (!fromGrip && target.closest('button, input, label, a')) return;
    if (fromGrip) e.stopPropagation();

    setContextMenu(null);

    const cardEl = (fromGrip
      ? target.closest('[data-board-card]')
      : e.currentTarget) as HTMLElement | null;
    if (!cardEl) return;

    const rect = cardEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const offsetX = startX - rect.left;
    const offsetY = startY - rect.top;
    const isTouch = e.pointerType !== 'mouse';
    if (isTouch) {
      if (touchPressTimerRef.current !== null) {
        window.clearTimeout(touchPressTimerRef.current);
        touchPressTimerRef.current = null;
      }
      touchCardPressRef.current = true;
    } else {
      touchCardPressRef.current = false;
    }

    let started = false;
    let cancelled = false;
    let longPressTimer: number | null = null;

    const activate = (cx: number, cy: number) => {
      if (started || cancelled) return;
      started = true;
      justDraggedRef.current = true;
      if (isTouch && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(10);
        } catch {
          // Ignore unsupported vibrate
        }
      }
      const nextDrag: ActiveDrag = {
        kind: 'card',
        nodeId,
        x: cx,
        y: cy,
        offsetX,
        offsetY,
        width: rect.width,
      };
      setActiveDrag(nextDrag);
      setCardDropTarget(computeCardDrop(cx, cy, nodeId));
    };

    if (isTouch && !fromGrip) {
      longPressTimer = window.setTimeout(() => {
        activate(startX, startY);
      }, 240);
    }

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      const dist = Math.hypot(dx, dy);

      if (!started) {
        if (isTouch && !fromGrip) {
          if (dist > 8) {
            // Finger moved before long-press -> let native touch scroll work!
            cancelled = true;
            cleanup();
          }
          return;
        }
        const threshold = fromGrip ? 4 : 6;
        if (dist >= threshold) {
          activate(ev.clientX, ev.clientY);
        }
      }

      if (started) {
        ev.preventDefault();
        setActiveDrag((prev) =>
          prev && prev.kind === 'card' ? { ...prev, x: ev.clientX, y: ev.clientY } : prev
        );
        setCardDropTarget(computeCardDrop(ev.clientX, ev.clientY, nodeId));
      }
    };

    const cleanup = () => {
      if (longPressTimer !== null) {
        window.clearTimeout(longPressTimer);
        longPressTimer = null;
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (activePointerCleanupRef.current === cleanup) {
        activePointerCleanupRef.current = null;
      }
      if (isTouch) {
        if (touchPressTimerRef.current !== null) {
          window.clearTimeout(touchPressTimerRef.current);
        }
        touchPressTimerRef.current = window.setTimeout(() => {
          touchPressTimerRef.current = null;
          touchCardPressRef.current = false;
        }, 380);
      }
    };

    const onUp = () => {
      cleanup();
      if (started) {
        const drop = dragStateRef.current.cardDropTarget;
        if (drop && activeProject) {
          // Translate visible drop index into real column index if filters are active
          let realIndex = drop.index;
          if (hasActiveFilter) {
            const visibleTargetCards = filteredNodes.filter(
              (n) => n.data.status === drop.status && n.id !== nodeId
            );
            const allTargetCards = activeProject.nodes.filter(
              (n) => n.data.status === drop.status && n.id !== nodeId
            );
            if (drop.index >= visibleTargetCards.length) {
              realIndex = allTargetCards.length;
            } else {
              const anchorId = visibleTargetCards[drop.index].id;
              const anchorRealIdx = allTargetCards.findIndex((n) => n.id === anchorId);
              realIndex = anchorRealIdx >= 0 ? anchorRealIdx : allTargetCards.length;
            }
          }
          moveBoardCard(nodeId, drop.status, realIndex);
          setRecentlyMovedId(nodeId);
          window.setTimeout(() => {
            setRecentlyMovedId((cur) => (cur === nodeId ? null : cur));
          }, 500);
        }
        setActiveDrag(null);
        setCardDropTarget(null);
        setTimeout(() => {
          justDraggedRef.current = false;
        }, 350);
      }
    };

    activePointerCleanupRef.current?.();
    activePointerCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startColumnPointerDown = (
    e: ReactPointerEvent<HTMLElement>,
    status: TaskStatus,
    fromGrip: boolean
  ) => {
    if (!canReorder) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (statusFilter !== 'all') return;
    const target = e.target as HTMLElement;
    if (!fromGrip && target.closest('button, input, label, a')) return;
    if (fromGrip) e.stopPropagation();

    setContextMenu(null);

    const startX = e.clientX;
    const startY = e.clientY;
    const isTouch = e.pointerType !== 'mouse';
    if (isTouch) {
      if (touchPressTimerRef.current !== null) {
        window.clearTimeout(touchPressTimerRef.current);
        touchPressTimerRef.current = null;
      }
      touchCardPressRef.current = true;
    } else {
      touchCardPressRef.current = false;
    }

    let started = false;
    let cancelled = false;
    let longPressTimer: number | null = null;

    const activate = (cx: number, cy: number) => {
      if (started || cancelled) return;
      started = true;
      setActiveDrag({ kind: 'column', status, x: cx, y: cy });
      setColDropTarget(computeColumnDrop(cx, status));
    };

    if (isTouch && !fromGrip) {
      longPressTimer = window.setTimeout(() => activate(startX, startY), 240);
    }

    const onMove = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
      if (!started) {
        if (isTouch && !fromGrip) {
          if (dist > 8) {
            cancelled = true;
            cleanup();
          }
          return;
        }
        if (dist >= (fromGrip ? 4 : 6)) {
          activate(ev.clientX, ev.clientY);
        }
      }
      if (started) {
        ev.preventDefault();
        setActiveDrag((prev) =>
          prev && prev.kind === 'column' ? { ...prev, x: ev.clientX, y: ev.clientY } : prev
        );
        setColDropTarget(computeColumnDrop(ev.clientX, status));
      }
    };

    const cleanup = () => {
      if (longPressTimer !== null) {
        window.clearTimeout(longPressTimer);
        longPressTimer = null;
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (activePointerCleanupRef.current === cleanup) {
        activePointerCleanupRef.current = null;
      }
      if (isTouch) {
        if (touchPressTimerRef.current !== null) {
          window.clearTimeout(touchPressTimerRef.current);
        }
        touchPressTimerRef.current = window.setTimeout(() => {
          touchPressTimerRef.current = null;
          touchCardPressRef.current = false;
        }, 380);
      }
    };

    const onUp = () => {
      cleanup();
      if (started) {
        const drop = dragStateRef.current.colDropTarget;
        if (drop) {
          const orderIds = orderedColumns.map((c) => c.id);
          const fromIdx = orderIds.indexOf(status);
          const targetIdx = orderIds.indexOf(drop.status);
          if (fromIdx !== -1 && targetIdx !== -1) {
            let insertIdx = drop.side === 'before' ? targetIdx : targetIdx + 1;
            if (fromIdx < insertIdx) insertIdx -= 1;
            const destStatus = orderIds[Math.max(0, Math.min(insertIdx, orderIds.length - 1))];
            if (destStatus && destStatus !== status) {
              reorderBoardColumns(status, destStatus);
              setRecentlyMovedCol(status);
              window.setTimeout(() => {
                setRecentlyMovedCol((cur) => (cur === status ? null : cur));
              }, 500);
            }
          }
        }
        setActiveDrag(null);
        setColDropTarget(null);
      }
    };

    activePointerCleanupRef.current?.();
    activePointerCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Drag empty board background left/right with Mouse to pan horizontally without scrollbar
  const handleBoardPanPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (
      target.closest('[data-board-card]') ||
      target.closest('[data-col-header]') ||
      target.closest('button, input, select, textarea')
    ) {
      return;
    }

    const el = boardScrollRef.current;
    if (!el) return;

    const startX = e.clientX;
    const startScrollLeft = el.scrollLeft;
    let panning = false;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      if (!panning && Math.abs(dx) > 4) {
        panning = true;
        setIsPanning(true);
      }
      if (panning) {
        el.scrollLeft = startScrollLeft - dx;
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (activePointerCleanupRef.current === cleanup) {
        activePointerCleanupRef.current = null;
      }
    };

    const onUp = () => {
      cleanup();
      setIsPanning(false);
    };

    activePointerCleanupRef.current?.();
    activePointerCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleBoardWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    const el = boardScrollRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;

    const target = e.target as HTMLElement;
    const cardList = target.closest<HTMLElement>('[data-col-cards]');
    const canListScrollVertically =
      cardList && cardList.scrollHeight > cardList.clientHeight + 2;

    if (e.shiftKey || (!canListScrollVertically && Math.abs(e.deltaY) > Math.abs(e.deltaX))) {
      el.scrollLeft += e.deltaY;
    }
  };

  const handleQuickAddColumn = (status: TaskStatus) => {
    openCreateCardModal({ status });
  };

  if (!activeProject) {
    return (
      <div className="flex h-full flex-1 items-center justify-center p-6 text-slate-500">
        Select or create a project to view its board.
      </div>
    );
  }

  const draggedCardNode =
    activeDrag?.kind === 'card'
      ? activeProject.nodes.find((n) => n.id === activeDrag.nodeId) ?? null
      : null;

  const draggedColMeta =
    activeDrag?.kind === 'column' ? COLUMN_META.get(activeDrag.status) ?? null : null;

  return (
    <div
      data-board-interacting={activeDrag || isPanning ? 'true' : undefined}
      className="flex h-full flex-1 flex-col overflow-hidden bg-slate-50 dark:bg-slate-950"
    >
      {(hasActiveFilter || canExpandCards) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-white/80 px-3 py-2 text-xs text-slate-700 sm:px-6 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            {hasActiveFilter ? (
              <>
                <span>
                  {language === 'bn' ? 'দেখানো হচ্ছে' : 'Showing'}{' '}
                  <strong>{n(filteredNodes.length)}</strong> {language === 'bn' ? 'এর মধ্যে' : 'of'}{' '}
                  {n(activeProject.nodes.length)} {language === 'bn' ? 'টি কার্ড' : 'cards'}
                </span>
                {statusFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setStatusFilter('all')}
                    className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    {language === 'bn' ? 'সব কলাম দেখুন' : 'Show all columns'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={clearFilters}
                  className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  {language === 'bn' ? 'ফিল্টার মুছুন' : 'Clear filters'}
                </button>
              </>
            ) : (
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {language === 'bn'
                  ? `মোট ${n(activeProject.nodes.length)}টি কার্ড`
                  : `${activeProject.nodes.length} cards on board`}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {!isShared && (
              <button
                type="button"
                onClick={() => {
                  const nextViewOnly = !viewOnlyMode;
                  toggleViewOnlyMode();
                  addToast({
                    message: nextViewOnly
                      ? language === 'bn'
                        ? 'ভিউ মোড চালু হয়েছে — কার্ড লক করা আছে (এডিট করতে P চাপুন)'
                        : 'View-Only Mode enabled — cards locked against accidental moves (P)'
                      : language === 'bn'
                      ? 'এডিট মোড চালু হয়েছে (ভিউ মোডে যেতে P চাপুন)'
                      : 'Edit Mode enabled (press P for View-Only Mode)',
                    type: 'info',
                  });
                }}
                title={
                  viewOnlyMode
                    ? language === 'bn'
                      ? 'ভিউ মোড চালু আছে — এডিট মোডে ফিরতে ক্লিক করুন বা (P) চাপুন'
                      : 'View-Only Mode ON — click or press (P) to return to Edit Mode'
                    : language === 'bn'
                    ? 'ভিউ মোডে যান — কার্ড নড়বে না, সহজে স্ক্রল করা যাবে (P)'
                    : 'Switch to View-Only Mode — prevents accidental card moves (P)'
                }
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-semibold transition ${
                  viewOnlyMode
                    ? 'border-sky-300 bg-sky-50 text-sky-700 hover:bg-sky-100 dark:border-sky-700/80 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-900/70'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-indigo-300 hover:bg-indigo-50/70 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-indigo-500/70 dark:hover:text-indigo-300'
                }`}
              >
                {viewOnlyMode ? (
                  <>
                    <Pencil className="h-3.5 w-3.5" />
                    <span>{language === 'bn' ? 'এডিট মোড' : 'Edit Mode'}</span>
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" />
                    <span>{language === 'bn' ? 'ভিউ মোড' : 'View Mode'}</span>
                  </>
                )}
              </button>
            )}

            {canExpandCards && (
              <button
                type="button"
                onClick={toggleExpandAllCards}
                title={
                  expandAllCards
                    ? language === 'bn'
                      ? 'সব কার্ড ডিফল্ট সাইজে ফিরিয়ে আনুন'
                      : 'Return all cards to default compact size'
                    : language === 'bn'
                    ? 'সব কার্ড এক্সপ্যান্ড করে সম্পূর্ণ তথ্য দেখুন'
                    : 'Expand all cards to full height showing all details'
                }
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-semibold transition ${
                  expandAllCards
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-700/80 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/70'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-indigo-300 hover:bg-indigo-50/70 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-indigo-500/70 dark:hover:text-indigo-300'
                }`}
              >
                {expandAllCards ? (
                  <>
                    <ChevronsDownUp className="h-3.5 w-3.5" />
                    <span>{language === 'bn' ? 'ডিফল্ট সাইজ' : 'Default Size'}</span>
                  </>
                ) : (
                  <>
                    <ChevronsUpDown className="h-3.5 w-3.5" />
                    <span>{language === 'bn' ? 'সব কার্ড বিস্তারিত' : 'Expand All Cards'}</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}

      <div
        ref={boardScrollRef}
        onScroll={handleBoardScroll}
        onPointerDown={handleBoardPanPointerDown}
        onWheel={handleBoardWheel}
        className={`flex flex-1 overflow-x-auto touch-pan-x p-3 sm:p-6 ${
          isPanning ? 'cursor-grabbing select-none' : 'cursor-grab'
        } ${activeDrag ? 'select-none' : ''}`}
      >
        <div className="flex min-w-max gap-3 sm:gap-5">
          {visibleColumns.map((col, colIndex) => {
            const prevStatus = colIndex > 0 ? visibleColumns[colIndex - 1].id : null;
            const nextStatus =
              colIndex < visibleColumns.length - 1 ? visibleColumns[colIndex + 1].id : null;
            const cards: WorkflowNode[] = filteredNodes.filter((n) => n.data.status === col.id);

            const isCardDropCol =
              activeDrag?.kind === 'card' && cardDropTarget?.status === col.id;
            const isDraggedCol =
              activeDrag?.kind === 'column' && activeDrag.status === col.id;
            const colDropSide =
              activeDrag?.kind === 'column' && colDropTarget?.status === col.id
                ? colDropTarget.side
                : null;

            const remainingCards =
              activeDrag?.kind === 'card'
                ? cards.filter((c) => c.id !== activeDrag.nodeId)
                : cards;

            return (
              <div
                key={col.id}
                data-board-col={col.id}
                className={`relative flex w-[min(85vw,300px)] shrink-0 cursor-default flex-col rounded-2xl border p-3 transition-all duration-200 sm:w-[310px] ${
                  isCardDropCol
                    ? 'border-indigo-400 bg-indigo-50/70 shadow-md shadow-indigo-500/10 dark:border-indigo-500/80 dark:bg-indigo-950/35 dark:shadow-indigo-950/40'
                    : isDraggedCol
                    ? 'scale-[0.985] border-dashed border-indigo-400/80 bg-indigo-50/30 opacity-45 dark:border-indigo-500/60 dark:bg-indigo-950/20'
                    : recentlyMovedCol === col.id
                    ? 'animate-card-settle border-indigo-400 bg-slate-100/80 dark:border-indigo-500/70 dark:bg-slate-900/70'
                    : 'border-slate-200/80 bg-slate-100/70 dark:border-slate-800/80 dark:bg-slate-900/50'
                }`}
              >
                {/* Column Left / Right Reorder Drop Beam */}
                {colDropSide === 'before' && (
                  <div className="animate-col-beam pointer-events-none absolute inset-y-2 -left-2.5 z-20 flex flex-col items-center">
                    <span className="h-2.5 w-2.5 rounded-full bg-indigo-500 ring-4 ring-indigo-500/20 dark:bg-indigo-400" />
                    <div className="w-1 flex-1 rounded-full bg-gradient-to-b from-indigo-500 via-violet-500 to-indigo-500 shadow-sm shadow-indigo-500/40" />
                    <span className="h-2.5 w-2.5 rounded-full bg-indigo-500 ring-4 ring-indigo-500/20 dark:bg-indigo-400" />
                  </div>
                )}
                {colDropSide === 'after' && (
                  <div className="animate-col-beam pointer-events-none absolute inset-y-2 -right-2.5 z-20 flex flex-col items-center">
                    <span className="h-2.5 w-2.5 rounded-full bg-indigo-500 ring-4 ring-indigo-500/20 dark:bg-indigo-400" />
                    <div className="w-1 flex-1 rounded-full bg-gradient-to-b from-indigo-500 via-violet-500 to-indigo-500 shadow-sm shadow-indigo-500/40" />
                    <span className="h-2.5 w-2.5 rounded-full bg-indigo-500 ring-4 ring-indigo-500/20 dark:bg-indigo-400" />
                  </div>
                )}

                {/* Column Header (Drag left/right to reorder categories) */}
                <div
                  data-col-header={col.id}
                  onPointerDown={(e) => startColumnPointerDown(e, col.id, false)}
                  title={
                    canReorder && statusFilter === 'all'
                      ? 'Drag column left or right to reorder'
                      : undefined
                  }
                  className={`mb-3 flex items-center justify-between rounded-xl px-1.5 py-1 ${
                    canReorder && statusFilter === 'all' ? 'cursor-grab active:cursor-grabbing' : ''
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {canReorder && statusFilter === 'all' && (
                      <span
                        onPointerDown={(e) => startColumnPointerDown(e, col.id, true)}
                        className="touch-none rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        title="Drag to reorder column"
                      >
                        <GripHorizontal className="h-3.5 w-3.5" />
                      </span>
                    )}
                    <span className={`h-2.5 w-2.5 rounded-full ${col.dot}`} />
                    <h3 className="font-display text-sm font-bold text-slate-800 dark:text-slate-100">
                      {STATUS_LABELS_I18N[language][col.id]}
                    </h3>
                    <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {n(cards.length)}
                    </span>
                  </div>
                  {perms.allowEditCards && (
                    <button
                      type="button"
                      data-col-add="true"
                      onClick={() => handleQuickAddColumn(col.id)}
                      title={`Add card to ${col.title}`}
                      className="rounded-lg p-1 text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {/* Cards List */}
                <div
                  data-col-cards="true"
                  className="flex flex-1 flex-col gap-2.5 overflow-y-auto pr-0.5"
                >
                  {cards.map((node) => {
                    const completion = getCardCompletion(node.data);
                    const tpl = getCardTemplate(node.data.cardType);
                    const TypeIcon = tpl.Icon;
                    const accentColor = node.data.color || tpl.defaultColor;
                    const total = completion.totalCount;
                    const done = completion.doneCount;
                    const isSelected = selectedNodeId === node.id;
                    const prio = PRIORITY_BADGE[node.data.priority] ?? PRIORITY_BADGE.medium;
                    const overdue = tpl.usesDueDate && isOverdue(node.data.dueDate, node.data.status);
                    const tags = node.data.tags ?? [];
                    const subtasks = node.data.subtasks ?? [];
                    const keyFindings = node.data.keyFindings ?? [];
                    const organizedItems = node.data.organizedItems ?? [];
                    const decisionOptions = node.data.decisionOptions ?? [];
                    const links = node.data.links ?? [];
                    const findingsCount = keyFindings.length;
                    const organizedCount = organizedItems.length;
                    const linksCount = links.length;
                    const noteMeta = NOTE_TONE_META[node.data.noteTone ?? 'info'];
                    const isNote = node.data.cardType === 'note';
                    const isResearch = node.data.cardType === 'research';
                    const isOrganize = node.data.cardType === 'organize';
                    const isDecision = node.data.cardType === 'decision';
                    const isCardExpanded =
                      canExpandCards &&
                      (typeof expandedCardIds[node.id] === 'boolean'
                        ? expandedCardIds[node.id]
                        : expandAllCards);
                    const hasExpandableDetails =
                      subtasks.length > 0 ||
                      tags.length > 3 ||
                      findingsCount > 0 ||
                      organizedCount > 0 ||
                      decisionOptions.length > 0 ||
                      linksCount > 0 ||
                      Boolean(node.data.researchQuestion?.trim()) ||
                      (node.data.description?.trim().length ?? 0) > (isNote ? 110 : 65);
                    const isBeingDragged =
                      activeDrag?.kind === 'card' && activeDrag.nodeId === node.id;

                    const remIdx = remainingCards.findIndex((c) => c.id === node.id);
                    const showInsertBefore =
                      isCardDropCol &&
                      !isBeingDragged &&
                      remIdx !== -1 &&
                      cardDropTarget?.index === remIdx;

                    return (
                      <div key={node.id} className="space-y-2">
                        {showInsertBefore && (
                          <div className="animate-drop-slot py-0.5">
                            <div className="flex items-center gap-1 rounded-xl border border-dashed border-indigo-400/75 bg-indigo-50/80 px-2 py-1.5 shadow-xs dark:border-indigo-400/60 dark:bg-indigo-950/45">
                              <span className="h-2 w-2 shrink-0 rounded-full bg-indigo-500 ring-3 ring-indigo-500/25 dark:bg-indigo-400" />
                              <div className="h-0.5 flex-1 rounded-full bg-gradient-to-r from-indigo-500 via-violet-500 to-indigo-500 dark:from-indigo-400 dark:via-violet-400 dark:to-indigo-400" />
                              <span className="text-[9px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">
                                Drop here
                              </span>
                              <div className="h-0.5 flex-1 rounded-full bg-gradient-to-r from-indigo-500 via-violet-500 to-indigo-500 dark:from-indigo-400 dark:via-violet-400 dark:to-indigo-400" />
                              <span className="h-2 w-2 shrink-0 rounded-full bg-indigo-500 ring-3 ring-indigo-500/25 dark:bg-indigo-400" />
                            </div>
                          </div>
                        )}

                        <div
                          data-board-card={node.id}
                          onPointerDown={(e) => startCardPointerDown(e, node.id, false)}
                          onMouseEnter={() => {
                            if (
                              !canInspect ||
                              activeDrag ||
                              touchCardPressRef.current ||
                              (typeof window !== 'undefined' &&
                                window.matchMedia?.('(hover: none)').matches)
                            ) {
                              return;
                            }
                            hoverSelectNode(node.id);
                          }}
                          onMouseLeave={() => {
                            if (
                              !canInspect ||
                              activeDrag ||
                              touchCardPressRef.current ||
                              (typeof window !== 'undefined' &&
                                window.matchMedia?.('(hover: none)').matches)
                            ) {
                              return;
                            }
                            scheduleHoverDeselect();
                          }}
                          onClick={() => {
                            if (justDraggedRef.current || !canInspect) return;
                            setContextMenu(null);
                            setSelectedNodeId(node.id, true);
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            if (
                              !perms.allowEditCards ||
                              dragStateRef.current.activeDrag ||
                              justDraggedRef.current ||
                              touchCardPressRef.current
                            ) {
                              return;
                            }
                            setContextMenu({
                              kind: 'node',
                              x: e.clientX,
                              y: e.clientY,
                              nodeId: node.id,
                            });
                          }}
                          style={
                            isResearch || isNote
                              ? { borderLeftWidth: '4px', borderLeftColor: accentColor }
                              : undefined
                          }
                          className={`group select-none [-webkit-touch-callout:none] rounded-xl border p-3.5 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${
                            canReorder
                              ? 'cursor-grab active:cursor-grabbing'
                              : canInspect
                              ? 'cursor-pointer'
                              : 'cursor-default'
                          } ${
                            isNote ? noteMeta.surface : 'bg-white dark:bg-slate-900'
                          } ${
                            isBeingDragged
                              ? 'scale-[0.97] border-dashed border-indigo-400/80 bg-indigo-50/30 opacity-40 dark:border-indigo-500/50 dark:bg-indigo-950/25'
                              : recentlyMovedId === node.id
                              ? 'animate-card-settle border-indigo-500 ring-2 ring-indigo-500/25'
                              : isSelected
                              ? 'border-indigo-500 ring-2 ring-indigo-500/20'
                              : isDecision && !completion.isComplete
                              ? 'border-2 border-dashed border-amber-300/90 dark:border-amber-700/70'
                              : isNote
                              ? noteMeta.border
                              : 'border-slate-200/90 dark:border-slate-800'
                          }`}
                        >
                          <div className="mb-2 flex items-center gap-1.5">
                            {canReorder && (
                              <span
                                data-card-grip={node.id}
                                onPointerDown={(e) => startCardPointerDown(e, node.id, true)}
                                title="Drag to reorder card"
                                className="touch-none rounded p-0.5 text-slate-300 transition hover:bg-slate-100 hover:text-slate-600 group-hover:text-slate-400 dark:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-300"
                              >
                                <GripVertical className="h-3.5 w-3.5" />
                              </span>
                            )}
                            <TypeIcon className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} />
                            <span className="truncate text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              {node.data.cardType === 'milestone' && node.data.phaseLabel
                                ? node.data.phaseLabel
                                : tpl.shortLabel}
                            </span>
                            {isNote && node.data.pinned && (
                              <Pin className="h-3 w-3 shrink-0 text-amber-500" />
                            )}
                            {tpl.usesPriority ? (
                              <span
                                className={`ml-auto inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold capitalize ${prio.pill}`}
                              >
                                <span className={`h-1.5 w-1.5 rounded-full ${prio.dot}`} />
                                {node.data.priority}
                              </span>
                            ) : isResearch && node.data.confidence ? (
                              <span className="ml-auto rounded bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold capitalize text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                                {node.data.confidence} conf
                              </span>
                            ) : node.data.cardType === 'organize' && node.data.hubCategory ? (
                              <span className="ml-auto truncate rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                                {node.data.hubCategory}
                              </span>
                            ) : isNote ? (
                              <span className={`ml-auto rounded px-1.5 py-0.5 text-[10px] font-semibold ${noteMeta.badge}`}>
                                {noteMeta.label}
                              </span>
                            ) : null}
                          </div>

                          <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                            {node.data.title || 'Untitled Card'}
                          </h4>

                          {node.data.description && (
                            <p
                              className={`mt-1 text-xs text-slate-500 dark:text-slate-400 ${
                                isCardExpanded
                                  ? 'whitespace-pre-wrap break-words leading-relaxed text-slate-600 dark:text-slate-300'
                                  : isNote
                                  ? 'line-clamp-3'
                                  : 'line-clamp-2'
                              }`}
                            >
                              {node.data.description}
                            </p>
                          )}

                          {/* Expanded Full Card Details (Board View) */}
                          {isCardExpanded && isResearch && node.data.researchQuestion && (
                            <div className="mt-2 rounded-xl border border-violet-200/70 bg-violet-50/70 px-2.5 py-1.5 text-[11px] italic leading-snug text-violet-900 dark:border-violet-800/60 dark:bg-violet-950/35 dark:text-violet-200">
                              “{node.data.researchQuestion}”
                            </div>
                          )}

                          {/* Category-specific concise badge row */}
                          {(node.data.cardType === 'milestone' && node.data.milestoneMetric) ||
                          (isDecision && node.data.decisionOutcome) ||
                          (node.data.cardType === 'task' && node.data.estimate) ? (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {node.data.cardType === 'milestone' && node.data.milestoneMetric && (
                                <span className="inline-flex max-w-full items-start gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                                  <Target className="mt-0.5 h-3 w-3 shrink-0" />
                                  <span className={isCardExpanded ? 'whitespace-pre-wrap break-words' : 'truncate'}>
                                    {node.data.milestoneMetric}
                                  </span>
                                </span>
                              )}
                              {isDecision && node.data.decisionOutcome && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                                  <Check className="h-3 w-3 shrink-0" />
                                  {node.data.decisionOutcome}
                                </span>
                              )}
                              {node.data.cardType === 'task' && node.data.estimate && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                  <Clock className="h-2.5 w-2.5" />
                                  {node.data.estimate}
                                </span>
                              )}
                            </div>
                          ) : null}

                          {isCardExpanded && isResearch && keyFindings.length > 0 && (
                            <div className="mt-2.5 space-y-1">
                              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                {language === 'bn' ? 'মূল ফাইন্ডিংস' : 'Key Findings'}
                              </span>
                              {keyFindings.map((finding, idx) => (
                                <div
                                  key={`${idx}-${finding}`}
                                  className="flex items-start gap-1.5 text-[11px] leading-snug text-slate-600 dark:text-slate-300"
                                >
                                  <span
                                    className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                                    style={{ backgroundColor: accentColor }}
                                  />
                                  <span className="whitespace-pre-wrap break-words">{finding}</span>
                                </div>
                              ))}
                            </div>
                          )}

                          {isCardExpanded && isOrganize && organizedItems.length > 0 && (
                            <div className="mt-2.5 space-y-1">
                              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                {language === 'bn' ? 'গোছানো আইটেম' : 'Organized Items'} ({n(organizedItems.length)})
                              </span>
                              {organizedItems.map((item) => (
                                <div
                                  key={item.id}
                                  className="flex items-start justify-between gap-2 rounded-lg bg-slate-50 px-2 py-1 text-[11px] dark:bg-slate-800/70"
                                >
                                  <div className="min-w-0 flex-1">
                                    <span className="block break-words font-semibold text-slate-700 dark:text-slate-200">
                                      {item.label}
                                    </span>
                                    {item.detail && (
                                      <span className="block whitespace-pre-wrap break-words text-[10px] text-slate-400">
                                        {item.detail}
                                      </span>
                                    )}
                                  </div>
                                  {item.group && (
                                    <span className="shrink-0 rounded bg-teal-50 px-1.5 py-0.5 text-[9px] font-bold text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                                      {item.group}
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                          {isCardExpanded && isDecision && decisionOptions.length > 0 && (
                            <div className="mt-2.5 flex flex-wrap gap-1">
                              {decisionOptions.map((opt) => {
                                const chosen = node.data.decisionOutcome === opt;
                                return (
                                  <button
                                    key={opt}
                                    type="button"
                                    disabled={!canInteractive}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (canInteractive) {
                                        updateCardData(node.id, { decisionOutcome: chosen ? '' : opt });
                                      }
                                    }}
                                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10.5px] font-semibold transition ${
                                      chosen
                                        ? 'border-amber-500 bg-amber-500 text-white shadow-xs'
                                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-amber-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                    }`}
                                  >
                                    {chosen && <Check className="h-2.5 w-2.5 shrink-0" />}
                                    <span className="break-words text-left">{opt}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {isCardExpanded && subtasks.length > 0 && (
                            <div className="mt-2.5">
                              <div className="mb-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                                <div
                                  className="h-full rounded-full transition-[width,background-color] duration-300"
                                  style={{
                                    width: `${completion.percent}%`,
                                    backgroundColor: completion.isComplete ? '#10b981' : accentColor,
                                  }}
                                />
                              </div>
                              <div className="space-y-1">
                                {subtasks.map((st) => (
                                  <label
                                    key={st.id}
                                    onClick={(e) => e.stopPropagation()}
                                    className={`flex items-start gap-1.5 rounded-lg bg-slate-50/90 px-2 py-1 text-[11px] dark:bg-slate-800/60 ${
                                      canInteractive
                                        ? 'cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800'
                                        : 'cursor-default opacity-90'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={st.done}
                                      disabled={!canInteractive}
                                      onChange={() => {
                                        if (canInteractive) toggleSubtask(node.id, st.id);
                                      }}
                                      style={{ accentColor: completion.isComplete ? '#10b981' : accentColor }}
                                      className="mt-0.5 h-3 w-3 shrink-0 rounded disabled:cursor-default"
                                    />
                                    <span
                                      className={`break-words leading-snug ${
                                        st.done
                                          ? 'text-slate-400 line-through'
                                          : 'text-slate-700 dark:text-slate-200'
                                      }`}
                                    >
                                      {st.title}
                                    </span>
                                  </label>
                                ))}
                              </div>
                            </div>
                          )}

                          {isCardExpanded && links.length > 0 && (
                            <div className="mt-2.5 flex flex-wrap gap-1">
                              {links.map((lk) => (
                                <a
                                  key={lk.id}
                                  href={lk.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex max-w-full items-center gap-1 rounded-lg bg-indigo-50/80 px-2 py-0.5 text-[10.5px] font-semibold text-indigo-600 transition hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300"
                                >
                                  <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                                  <span className="break-all">{lk.label || lk.url}</span>
                                </a>
                              ))}
                            </div>
                          )}

                          {tags.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1">
                              {(isCardExpanded ? tags : tags.slice(0, 3)).map((tag) => (
                                <span
                                  key={tag}
                                  className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                                >
                                  #{tag}
                                </span>
                              ))}
                              {!isCardExpanded && tags.length > 3 && (
                                canExpandCards ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleCardExpanded(node.id);
                                    }}
                                    className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300"
                                  >
                                    +{n(tags.length - 3)}
                                  </button>
                                ) : (
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                    +{n(tags.length - 3)}
                                  </span>
                                )
                              )}
                            </div>
                          )}

                          {canExpandCards && (hasExpandableDetails || isCardExpanded) && (
                            <div className="mt-2 flex justify-end">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleCardExpanded(node.id);
                                }}
                                className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-semibold transition ${
                                  isCardExpanded
                                    ? 'bg-indigo-50 text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300'
                                    : 'bg-slate-100/80 text-slate-500 hover:bg-indigo-50 hover:text-indigo-600 dark:bg-slate-800/80 dark:text-slate-400 dark:hover:text-indigo-300'
                                }`}
                              >
                                {isCardExpanded ? (
                                  <>
                                    <ChevronUp className="h-3 w-3" />
                                    <span>{language === 'bn' ? 'সংক্ষিপ্ত করুন' : 'Default size'}</span>
                                  </>
                                ) : (
                                  <>
                                    <ChevronDown className="h-3 w-3" />
                                    <span>{language === 'bn' ? 'বিস্তারিত দেখুন' : 'Show all'}</span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}

                          <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                            <div className="flex items-center gap-2">
                              {total > 0 && (
                                <span
                                  className={`inline-flex items-center gap-1 font-medium ${
                                    completion.isComplete
                                      ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                                      : ''
                                  }`}
                                >
                                  <CheckCircle2
                                    className={`h-3.5 w-3.5 ${
                                      completion.isComplete ? 'text-emerald-500' : 'text-slate-400'
                                    }`}
                                  />
                                  {done}/{total} ({completion.percent}%)
                                </span>
                              )}
                              {isResearch && findingsCount > 0 && (
                                <span className="font-medium text-violet-600 dark:text-violet-400">
                                  {findingsCount} finding{findingsCount > 1 ? 's' : ''}
                                </span>
                              )}
                              {node.data.cardType === 'organize' && organizedCount > 0 && (
                                <span className="font-medium text-teal-600 dark:text-teal-400">
                                  {organizedCount} item{organizedCount > 1 ? 's' : ''}
                                </span>
                              )}
                              {linksCount > 0 && (
                                <span className="inline-flex items-center gap-0.5 font-medium text-indigo-600 dark:text-indigo-400">
                                  <Link2 className="h-3 w-3" />
                                  {linksCount}
                                </span>
                              )}
                              {tpl.usesDueDate && node.data.dueDate && (
                                <span
                                  className={`inline-flex items-center gap-1 ${
                                    overdue ? 'font-semibold text-rose-500 dark:text-rose-400' : ''
                                  }`}
                                >
                                  <Calendar className="h-3 w-3" />
                                  {node.data.dueDate}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5">
                              {canMoveStatusArrows && (
                                <div className="flex items-center gap-0.5">
                                  {prevStatus && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (canInteractive) {
                                          updateCardData(node.id, { status: prevStatus });
                                        }
                                      }}
                                      title="Move to previous column"
                                      aria-label="Move card to previous column"
                                      className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                                    >
                                      <ChevronLeft className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  {nextStatus && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (canInteractive) {
                                          updateCardData(node.id, { status: nextStatus });
                                        }
                                      }}
                                      title="Move to next column"
                                      aria-label="Move card to next column"
                                      className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                                    >
                                      <ChevronRight className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              )}

                              {node.data.assignee && (
                                <span
                                  className="flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-white"
                                  style={{ backgroundColor: accentColor }}
                                  title={node.data.assignee}
                                >
                                  {getInitials(node.data.assignee)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {/* End-of-Column Insertion Bar */}
                  {isCardDropCol && cardDropTarget && cardDropTarget.index >= remainingCards.length && (
                    <div className="animate-drop-slot py-0.5">
                      <div className="flex items-center gap-1 rounded-xl border border-dashed border-indigo-400/75 bg-indigo-50/80 px-2 py-1.5 shadow-xs dark:border-indigo-400/60 dark:bg-indigo-950/45">
                        <span className="h-2 w-2 shrink-0 rounded-full bg-indigo-500 ring-3 ring-indigo-500/25 dark:bg-indigo-400" />
                        <div className="h-0.5 flex-1 rounded-full bg-gradient-to-r from-indigo-500 via-violet-500 to-indigo-500 dark:from-indigo-400 dark:via-violet-400 dark:to-indigo-400" />
                        <span className="text-[9px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">
                          {language === 'bn' ? 'এখানে ছাড়ুন' : 'Drop here'}
                        </span>
                        <div className="h-0.5 flex-1 rounded-full bg-gradient-to-r from-indigo-500 via-violet-500 to-indigo-500 dark:from-indigo-400 dark:via-violet-400 dark:to-indigo-400" />
                        <span className="h-2 w-2 shrink-0 rounded-full bg-indigo-500 ring-3 ring-indigo-500/25 dark:bg-indigo-400" />
                      </div>
                    </div>
                  )}

                  {perms.allowEditCards && (
                    <button
                      type="button"
                      onClick={() => handleQuickAddColumn(col.id)}
                      className="mt-1 flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 py-2 text-xs font-semibold text-slate-500 transition hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700 dark:text-slate-400 dark:hover:border-indigo-500 dark:hover:text-indigo-400"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {language === 'bn' ? 'কার্ড যোগ করুন' : 'Add Card'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Floating Drag Ghost for Card */}
      {activeDrag?.kind === 'card' && draggedCardNode && (
        <div
          style={{
            left: activeDrag.x - activeDrag.offsetX,
            top: activeDrag.y - activeDrag.offsetY,
            width: activeDrag.width,
          }}
          className="animate-card-lift pointer-events-none fixed z-50 overflow-hidden rounded-xl border-2 border-indigo-500 bg-white shadow-2xl shadow-indigo-500/25 sm:bg-white/95 sm:backdrop-blur-md dark:border-indigo-400 dark:bg-slate-900 sm:dark:bg-slate-900/95 dark:shadow-indigo-950/70"
        >
          <div
            className="h-1 w-full"
            style={{ backgroundColor: draggedCardNode.data.color || '#6366f1' }}
          />
          <div className="p-3.5">
            <div className="mb-1.5 flex items-center gap-2">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: draggedCardNode.data.color || '#6366f1' }}
              />
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {getCardTemplate(draggedCardNode.data.cardType).shortLabel}
              </span>
              <span className="ml-auto rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold capitalize text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-300">
                {draggedCardNode.data.priority}
              </span>
            </div>
            <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              {draggedCardNode.data.title || 'Untitled Card'}
            </h4>
            {draggedCardNode.data.description && (
              <p className="mt-1 line-clamp-1 text-xs text-slate-500 dark:text-slate-400">
                {draggedCardNode.data.description}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Floating Drag Ghost for Column */}
      {activeDrag?.kind === 'column' && draggedColMeta && (
        <div
          style={{ left: activeDrag.x - 90, top: activeDrag.y - 20 }}
          className="animate-card-lift pointer-events-none fixed z-50 flex items-center gap-2 rounded-xl border-2 border-indigo-500 bg-white px-4 py-2 text-xs font-bold text-slate-800 shadow-2xl shadow-indigo-500/25 sm:bg-white/95 sm:backdrop-blur-md dark:border-indigo-400 dark:bg-slate-900 sm:dark:bg-slate-900/95 dark:text-white dark:shadow-indigo-950/70"
        >
          <span className={`h-2.5 w-2.5 rounded-full ${draggedColMeta.dot}`} />
          <span>{draggedColMeta.title}</span>
        </div>
      )}

      <ContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} />
    </div>
  );
}
