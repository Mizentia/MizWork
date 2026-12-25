import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  ConnectionMode,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  useReactFlow,
  type EdgeMouseHandler,
  type HandleType,
  type IsValidConnection,
  type NodeChange,
  type NodeMouseHandler,
  type OnConnectStart,
  type OnMove,
  type OnMoveEnd,
  type OnMoveStart,
  type OnNodeDrag,
  type OnReconnect,
  type Viewport,
} from '@xyflow/react';
import {
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  CheckCheck,
  ChevronsDownUp,
  ChevronsUpDown,
  Columns3,
  Eye,
  Magnet,
  Map as MapIcon,
  Maximize2,
  Pencil,
  Plus,
  Rows3,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { CARD_TEMPLATE_LIST, cloneCardData } from '../config/cardTemplates';
import { CARD_TYPE_LABELS_I18N, useT } from '../i18n/translations';
import {
  acquireAnimationLock,
  notifyUserActivity,
  releaseAnimationLock,
  setAnimationLock,
} from '../store/useAnimationStore';
import { flushPersistedWorkflowStorage, useWorkflowStore } from '../store/useWorkflowStore';
import { getEffectivePermissions } from '../utils/shareLink';
import { WorkflowCardNode } from './WorkflowCardNode';
import {
  EDGE_RECONNECT_RADIUS,
  SmartEdgeRoutesContext,
  SmartWorkflowEdge,
} from './SmartWorkflowEdge';
import { ContextMenu } from './ContextMenu';
import type {
  CanvasViewport,
  CardType,
  ContextMenuState,
  LayoutDirection,
  ProjectHistorySnapshot,
  WorkflowEdge,
  WorkflowNode,
} from '../types/workflow';
import {
  clampPositionToBounds,
  computeNodeMovementBounds,
  findOverlappingNodeIds,
  getNodeHeight,
  getNodeWidth,
} from '../utils/collision';
import {
  computeSmartEdgeRoutes,
  routeDraggedEdges,
  type RoutedEdgeResult,
} from '../utils/smartEdgeRouter';
import {
  computeWorkflowProgress,
  getOppositeHandle,
  isValidDirectionalConnection,
  matchesCardFilters,
  type HandleSide,
} from '../utils/projectValidation';
import { WorkflowProgressContext } from '../utils/workflowProgressContext';

const EMPTY_STRING_SET = new Set<string>();
const EMPTY_ROUTE_MAP = new Map<string, RoutedEdgeResult>();

function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const item of a) {
    if (!b.has(item)) return false;
  }
  return true;
}

export function DiagramCanvas() {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef<{
    projectId: string;
    snapshot: ProjectHistorySnapshot;
    positions: Map<string, { x: number; y: number }>;
  } | null>(null);

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [draggingNodeIds, setDraggingNodeIds] = useState<Set<string>>(EMPTY_STRING_SET);
  const [draggingOverlapIds, setDraggingOverlapIds] = useState<Set<string>>(EMPTY_STRING_SET);
  const [draggingBoundedIds, setDraggingBoundedIds] = useState<Set<string>>(EMPTY_STRING_SET);
  const [settlingIds, setSettlingIds] = useState<Set<string>>(() => new Set());
  const [crampedIds, setCrampedIds] = useState<Set<string>>(() => new Set());
  const [reconnectingEdgeId, setReconnectingEdgeId] = useState<string | null>(null);
  const [expectedTargetHandle, setExpectedTargetHandle] = useState<HandleSide | null>(null);
  const wasBoundedOnDragRef = useRef(false);
  const lastPaneClickRef = useRef<{ time: number; x: number; y: number } | null>(null);

  const { screenToFlowPosition, fitView, setCenter, setViewport, getZoom } = useReactFlow();

  const projects = useWorkflowStore((s) => s.projects);
  const activeProjectId = useWorkflowStore((s) => s.activeProjectId);
  const sharedSession = useWorkflowStore((s) => s.sharedSession);
  const viewOnlyMode = useWorkflowStore((s) => s.viewOnlyMode);
  const toggleViewOnlyMode = useWorkflowStore((s) => s.toggleViewOnlyMode);
  const inspectorOpen = useWorkflowStore((s) => s.inspectorOpen);
  const storeDragBoundedIds = useWorkflowStore((s) => s.dragBoundedIds);
  const storeDragBlockedIds = useWorkflowStore((s) => s.dragBlockedIds);
  const clearDragFeedback = useWorkflowStore((s) => s.clearDragFeedback);
  const panToNodeTick = useWorkflowStore((s) => s.panToNodeTick);
  const onNodesChange = useWorkflowStore((s) => s.onNodesChange);
  const onEdgesChange = useWorkflowStore((s) => s.onEdgesChange);
  const onConnect = useWorkflowStore((s) => s.onConnect);
  const onReconnect = useWorkflowStore((s) => s.onReconnect);
  const setProjectViewport = useWorkflowStore((s) => s.setProjectViewport);
  const addCard = useWorkflowStore((s) => s.addCard);
  const lastCreatedCardType = useWorkflowStore((s) => s.lastCreatedCardType);
  const openCreateCardModal = useWorkflowStore((s) => s.openCreateCardModal);
  const setSelectedNodeId = useWorkflowStore((s) => s.setSelectedNodeId);
  const setSelectedEdgeId = useWorkflowStore((s) => s.setSelectedEdgeId);
  const lockCurrentSelection = useWorkflowStore((s) => s.lockCurrentSelection);
  const addNodeToSelection = useWorkflowStore((s) => s.addNodeToSelection);
  const toggleNodeInSelection = useWorkflowStore((s) => s.toggleNodeInSelection);
  const hoverSelectNode = useWorkflowStore((s) => s.hoverSelectNode);
  const hoverSelectEdge = useWorkflowStore((s) => s.hoverSelectEdge);
  const scheduleHoverDeselect = useWorkflowStore((s) => s.scheduleHoverDeselect);
  const cancelHoverDeselect = useWorkflowStore((s) => s.cancelHoverDeselect);
  const requestTitleFocus = useWorkflowStore((s) => s.requestTitleFocus);
  const autoLayout = useWorkflowStore((s) => s.autoLayout);
  const layoutDirection = useWorkflowStore((s) => s.layoutDirection);
  const snapToGrid = useWorkflowStore((s) => s.snapToGrid);
  const showMiniMap = useWorkflowStore((s) => s.showMiniMap);
  const expandAllCards = useWorkflowStore((s) => s.expandAllCards);
  const expandedCardIds = useWorkflowStore((s) => s.expandedCardIds);
  const { language, t, n } = useT();
  const preventOverlap = useWorkflowStore((s) => s.preventOverlap);
  const toggleSnapToGrid = useWorkflowStore((s) => s.toggleSnapToGrid);
  const toggleShowMiniMap = useWorkflowStore((s) => s.toggleShowMiniMap);
  const togglePreventOverlap = useWorkflowStore((s) => s.togglePreventOverlap);
  const toggleExpandAllCards = useWorkflowStore((s) => s.toggleExpandAllCards);
  const separateOverlapsForDisplay = useWorkflowStore((s) => s.separateOverlapsForDisplay);
  const alignSelectedNodes = useWorkflowStore((s) => s.alignSelectedNodes);
  const distributeSelectedNodes = useWorkflowStore((s) => s.distributeSelectedNodes);
  const updateSelectedNodesStatus = useWorkflowStore((s) => s.updateSelectedNodesStatus);
  const deleteSelectedNodes = useWorkflowStore((s) => s.deleteSelectedNodes);
  const resolveNodeDragOverlaps = useWorkflowStore((s) => s.resolveNodeDragOverlaps);
  const resolveNodeResizeOverlaps = useWorkflowStore((s) => s.resolveNodeResizeOverlaps);
  const recordHistorySnapshot = useWorkflowStore((s) => s.recordHistorySnapshot);
  const darkMode = useWorkflowStore((s) => s.darkMode);
  const searchQuery = useWorkflowStore((s) => s.searchQuery);
  const statusFilter = useWorkflowStore((s) => s.statusFilter);
  const priorityFilter = useWorkflowStore((s) => s.priorityFilter);
  const cardTypeFilter = useWorkflowStore((s) => s.cardTypeFilter);
  const clearFilters = useWorkflowStore((s) => s.clearFilters);
  const addToast = useWorkflowStore((s) => s.addToast);
  const undo = useWorkflowStore((s) => s.undo);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId),
    [projects, activeProjectId]
  );

  const perms = getEffectivePermissions(sharedSession, viewOnlyMode);
  const isShared = Boolean(sharedSession);
  const isLocalViewOnly = !isShared && viewOnlyMode;
  const canInspect = perms.allowInspectDetails || perms.allowEditCards;
  const canExpandCards = !isShared || Boolean(perms.allowExpandedCards);

  const nodeTypes = useMemo(() => ({ workflowCard: WorkflowCardNode }), []);
  const edgeTypes = useMemo(
    () => ({
      smoothstep: SmartWorkflowEdge,
      step: SmartWorkflowEdge,
      default: SmartWorkflowEdge,
      straight: SmartWorkflowEdge,
    }),
    []
  );

  const isFirstMountRef = useRef(true);
  const initialViewportRef = useRef<CanvasViewport>(
    (activeProjectId && useWorkflowStore.getState().projectViewports[activeProjectId]) || {
      x: 0,
      y: 0,
      zoom: 1,
    }
  );
  const pendingViewportRef = useRef<{ projectId: string; viewport: Viewport } | null>(null);
  const lastPanTickRef = useRef(panToNodeTick);
  const settleTimerRef = useRef<number | null>(null);
  const crampedTimerRef = useRef<number | null>(null);
  const prevMeasuredHeightsRef = useRef<Map<string, number>>(new Map());
  const resizeResolveTimerRef = useRef<number | null>(null);
  const isDraggingNodeRef = useRef(false);
  const isPanningRef = useRef(false);
  const isConnectingRef = useRef(false);
  const isReconnectingRef = useRef(false);
  const lastBaseRoutesRef = useRef<Map<string, RoutedEdgeResult>>(EMPTY_ROUTE_MAP);
  const lastRoutedProjectIdRef = useRef<string | null>(null);
  const lastProgressRef = useRef<ReturnType<typeof computeWorkflowProgress> | null>(null);
  const lastProgressProjectIdRef = useRef<string | null>(null);
  const suppressClickRef = useRef<{ nodeId: string; until: number } | null>(null);
  const touchActiveRef = useRef(false);
  const touchEndTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const ctrlHeldRef = useRef(false);
  const touchTapRef = useRef<{
    id: number;
    nodeId: string;
    startX: number;
    startY: number;
    moved: boolean;
    longPressed?: boolean;
  } | null>(null);
  const lastTouchTapRef = useRef<{ nodeId: string; until: number } | null>(null);

  const syncCanvasInteractingAttr = useCallback(() => {
    const el = wrapperRef.current;
    if (!el) return;
    if (
      isDraggingNodeRef.current ||
      isPanningRef.current ||
      isConnectingRef.current ||
      isReconnectingRef.current
    ) {
      el.setAttribute('data-canvas-interacting', 'true');
    } else {
      el.removeAttribute('data-canvas-interacting');
    }
  }, []);

  const routeGeometryKey = useMemo(() => {
    if (!activeProject) return '';
    const nKey = activeProject.nodes
      .map(
        (n) =>
          `${n.id}:${Math.round(n.position.x)},${Math.round(n.position.y)},${Math.round(
            getNodeWidth(n)
          )},${Math.round(getNodeHeight(n))}`
      )
      .join(';');
    const eKey = activeProject.edges
      .map(
        (e) =>
          `${e.id}:${e.source}>${e.target}:${e.sourceHandle || ''}>${e.targetHandle || ''}:${
            e.type || ''
          }:${typeof e.label === 'string' ? e.label : ''}`
      )
      .join(';');
    return `${activeProject.id}|${reconnectingEdgeId || ''}|${nKey}|${eKey}`;
  }, [activeProject, reconnectingEdgeId]);

  const activeProjectRef = useRef(activeProject);
  activeProjectRef.current = activeProject;
  const reconnectingEdgeIdRef = useRef(reconnectingEdgeId);
  reconnectingEdgeIdRef.current = reconnectingEdgeId;

  const baseSmartEdgeRoutes = useMemo(() => {
    const project = activeProjectRef.current;
    if (!project || !routeGeometryKey) return EMPTY_ROUTE_MAP;
    if (draggingNodeIds.size > 0 && lastRoutedProjectIdRef.current === project.id) {
      return lastBaseRoutesRef.current;
    }
    const reconId = reconnectingEdgeIdRef.current;
    const edgesToRoute = reconId
      ? project.edges.filter((e) => e.id !== reconId)
      : project.edges;
    const routes = computeSmartEdgeRoutes(project.nodes, edgesToRoute);
    lastBaseRoutesRef.current = routes;
    lastRoutedProjectIdRef.current = project.id;
    return routes;
  }, [routeGeometryKey, draggingNodeIds.size]);

  const smartEdgeRoutes = useMemo(() => {
    if (!activeProject || draggingNodeIds.size === 0) {
      return baseSmartEdgeRoutes;
    }
    const merged = new Map(baseSmartEdgeRoutes);
    const touchedHandleKeys = new Set<string>();
    for (const edge of activeProject.edges) {
      if (draggingNodeIds.has(edge.source) || draggingNodeIds.has(edge.target)) {
        touchedHandleKeys.add(`${edge.source}|${edge.sourceHandle || 'right'}`);
        touchedHandleKeys.add(`${edge.target}|${edge.targetHandle || 'left'}`);
      }
    }

    // Keep sibling branches sharing a fork/merge handle cleanly attached while a peer moves
    for (const edge of activeProject.edges) {
      if (draggingNodeIds.has(edge.source) || draggingNodeIds.has(edge.target)) continue;
      const outK = `${edge.source}|${edge.sourceHandle || 'right'}`;
      const inK = `${edge.target}|${edge.targetHandle || 'left'}`;
      if (!touchedHandleKeys.has(outK) && !touchedHandleKeys.has(inK)) continue;
      const cached = merged.get(edge.id);
      if (cached && (cached.trimmedAtStart || cached.trimmedAtEnd) && cached.fullPieces.length > 0) {
        merged.set(edge.id, {
          ...cached,
          path: cached.fullPath,
          trimmedWaypoints: cached.waypoints,
          pieces: cached.fullPieces,
          curve: cached.fullCurve,
          trimmedAtStart: false,
          trimmedAtEnd: false,
        });
      }
    }

    const liveRoutes = routeDraggedEdges(
      activeProject.nodes,
      activeProject.edges,
      draggingNodeIds
    );
    for (const [edgeId, routed] of liveRoutes.entries()) {
      merged.set(edgeId, routed);
    }
    return merged;
  }, [baseSmartEdgeRoutes, activeProject, draggingNodeIds]);

  const workflowProgress = useMemo(() => {
    if (!activeProject) {
      return computeWorkflowProgress([], []);
    }
    if (
      draggingNodeIds.size > 0 &&
      lastProgressRef.current &&
      lastProgressProjectIdRef.current === activeProject.id
    ) {
      return lastProgressRef.current;
    }
    const progress = computeWorkflowProgress(activeProject.nodes, activeProject.edges);
    lastProgressRef.current = progress;
    lastProgressProjectIdRef.current = activeProject.id;
    return progress;
  }, [activeProject?.id, activeProject?.nodes, activeProject?.edges, draggingNodeIds.size]);

  const flushPendingViewport = useCallback(() => {
    const pending = pendingViewportRef.current;
    if (pending) {
      pendingViewportRef.current = null;
      useWorkflowStore.getState().setProjectViewport(pending.projectId, pending.viewport);
    }
    flushPersistedWorkflowStorage();
  }, []);

  // Flush any buffered viewport before page unload or unmount
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingViewport();
      }
    };
    window.addEventListener('beforeunload', flushPendingViewport);
    window.addEventListener('pagehide', flushPendingViewport);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      flushPendingViewport();
      window.removeEventListener('beforeunload', flushPendingViewport);
      window.removeEventListener('pagehide', flushPendingViewport);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [flushPendingViewport]);

  // Restore saved viewport on mount/project switch; only fitView when project has no saved viewport yet
  useEffect(() => {
    if (!activeProjectId) return;
    flushPendingViewport();
    isDraggingNodeRef.current = false;
    isPanningRef.current = false;
    isConnectingRef.current = false;
    isReconnectingRef.current = false;
    releaseAnimationLock('canvas-drag');
    releaseAnimationLock('canvas-pan');
    releaseAnimationLock('canvas-connect');
    releaseAnimationLock('canvas-reconnect');
    syncCanvasInteractingAttr();
    setDraggingNodeIds(EMPTY_STRING_SET);
    clearDragFeedback();
    setContextMenu(null);
    setReconnectingEdgeId(null);

    const saved = useWorkflowStore.getState().projectViewports[activeProjectId];
    const isInitialMount = isFirstMountRef.current;
    isFirstMountRef.current = false;

    if (saved) {
      if (isInitialMount) {
        // defaultViewport already initialized the canvas on mount; re-apply once panZoom is ready
        const raf = requestAnimationFrame(() => {
          setViewport(saved, { duration: 0 });
        });
        return () => {
          flushPendingViewport();
          cancelAnimationFrame(raf);
        };
      }
      const timer = setTimeout(() => {
        setViewport(saved, { duration: 0 });
      }, 0);
      return () => {
        flushPendingViewport();
        clearTimeout(timer);
      };
    }

    const timer = setTimeout(() => {
      fitView({ padding: 0.2, duration: isInitialMount ? 0 : 300 });
    }, 45);

    return () => {
      flushPendingViewport();
      clearTimeout(timer);
    };
  }, [activeProjectId, fitView, setViewport, flushPendingViewport]);

  const handleMoveStart: OnMoveStart = useCallback(() => {
    if (!isPanningRef.current) {
      isPanningRef.current = true;
      syncCanvasInteractingAttr();
      acquireAnimationLock('canvas-pan');
    }
  }, [syncCanvasInteractingAttr]);

  const handleMove: OnMove = useCallback(
    (_event, viewport) => {
      if (!isPanningRef.current) {
        notifyUserActivity();
      }
      if (!activeProjectId) return;
      pendingViewportRef.current = { projectId: activeProjectId, viewport };
    },
    [activeProjectId]
  );

  const handleMoveEnd: OnMoveEnd = useCallback(
    (_event, viewport) => {
      if (isPanningRef.current) {
        isPanningRef.current = false;
        syncCanvasInteractingAttr();
        releaseAnimationLock('canvas-pan');
      }
      pendingViewportRef.current = null;
      if (activeProjectId) {
        setProjectViewport(activeProjectId, viewport);
      }
    },
    [activeProjectId, setProjectViewport, syncCanvasInteractingAttr]
  );

  // Listen for keyboard "0" Fit View event (with optional delay after layout changes)
  useEffect(() => {
    let timerId: number | null = null;
    const handleFitEvent = (e: Event) => {
      if (timerId !== null) window.clearTimeout(timerId);
      const delay = (e as CustomEvent<{ delay?: number }>).detail?.delay ?? 0;
      if (delay > 0) {
        timerId = window.setTimeout(() => {
          timerId = null;
          fitView({ padding: 0.2, duration: 350 });
        }, delay);
      } else {
        fitView({ padding: 0.2, duration: 350 });
      }
    };
    window.addEventListener('flowgrid:fit-view', handleFitEvent);
    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      window.removeEventListener('flowgrid:fit-view', handleFitEvent);
    };
  }, [fitView]);

  // Smoothly pan camera when jumping to a card or connection line via keyboard or Command Palette
  useEffect(() => {
    if (panToNodeTick <= lastPanTickRef.current) return;
    lastPanTickRef.current = panToNodeTick;
    const state = useWorkflowStore.getState();
    const proj = state.projects.find((p) => p.id === state.activeProjectId);
    if (!proj) return;

    const zoom = Math.max(getZoom(), 0.85);
    if (state.selectedNodeId) {
      const node = proj.nodes.find((n) => n.id === state.selectedNodeId);
      if (!node) return;
      const w = getNodeWidth(node);
      const h = getNodeHeight(node);
      setCenter(node.position.x + w / 2, node.position.y + h / 2, {
        zoom,
        duration: 280,
      });
      return;
    }

    if (state.selectedEdgeId) {
      const edge = proj.edges.find((e) => e.id === state.selectedEdgeId);
      if (!edge) return;
      const routed = lastBaseRoutesRef.current.get(edge.id);
      if (routed) {
        setCenter(routed.labelX, routed.labelY, { zoom, duration: 280 });
        return;
      }
      const src = proj.nodes.find((n) => n.id === edge.source);
      const tgt = proj.nodes.find((n) => n.id === edge.target);
      if (!src || !tgt) return;
      const cx =
        (src.position.x + getNodeWidth(src) / 2 + tgt.position.x + getNodeWidth(tgt) / 2) / 2;
      const cy =
        (src.position.y + getNodeHeight(src) / 2 + tgt.position.y + getNodeHeight(tgt) / 2) / 2;
      setCenter(cx, cy, { zoom, duration: 280 });
    }
  }, [panToNodeTick, getZoom, setCenter]);

  useEffect(() => {
    setAnimationLock('canvas-menu', Boolean(contextMenu));
  }, [contextMenu]);

  useEffect(() => {
    return () => {
      cancelHoverDeselect();
      releaseAnimationLock('canvas-drag');
      releaseAnimationLock('canvas-pan');
      releaseAnimationLock('canvas-connect');
      releaseAnimationLock('canvas-reconnect');
      releaseAnimationLock('canvas-menu');
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
      if (touchEndTimerRef.current !== null) {
        window.clearTimeout(touchEndTimerRef.current);
        touchEndTimerRef.current = null;
      }
    };
  }, []);

  const hasActiveFilter =
    searchQuery.trim().length > 0 ||
    statusFilter !== 'all' ||
    priorityFilter !== 'all' ||
    cardTypeFilter !== 'all';

  const selectedNodes = useMemo(
    () => activeProject?.nodes.filter((n) => n.selected) ?? [],
    [activeProject]
  );

  const effectiveOverlapIds = useMemo(() => {
    if (draggingOverlapIds.size === 0 && storeDragBlockedIds.length === 0) {
      return draggingOverlapIds;
    }
    if (storeDragBlockedIds.length === 0) return draggingOverlapIds;
    if (draggingOverlapIds.size === 0) return new Set(storeDragBlockedIds);
    const merged = new Set(draggingOverlapIds);
    storeDragBlockedIds.forEach((id) => merged.add(id));
    return merged;
  }, [draggingOverlapIds, storeDragBlockedIds]);

  const effectiveBoundedIds = useMemo(() => {
    if (draggingBoundedIds.size === 0 && storeDragBoundedIds.length === 0) {
      return draggingBoundedIds;
    }
    if (storeDragBoundedIds.length === 0) return draggingBoundedIds;
    if (draggingBoundedIds.size === 0) return new Set(storeDragBoundedIds);
    const merged = new Set(draggingBoundedIds);
    storeDragBoundedIds.forEach((id) => merged.add(id));
    return merged;
  }, [draggingBoundedIds, storeDragBoundedIds]);

  const { filteredNodes, filteredEdges, matchCount } = useMemo(() => {
    if (!activeProject) {
      return {
        filteredNodes: [] as WorkflowNode[],
        filteredEdges: [] as WorkflowEdge[],
        matchCount: 0,
      };
    }

    if (!hasActiveFilter && effectiveOverlapIds.size === 0 && settlingIds.size === 0) {
      const allEdgesNormalized = activeProject.edges.every(
        (edge) => Boolean(edge.sourceHandle) && Boolean(edge.targetHandle)
      );
      return {
        filteredNodes: activeProject.nodes,
        filteredEdges: allEdgesNormalized
          ? activeProject.edges
          : activeProject.edges.map((edge) =>
              edge.sourceHandle && edge.targetHandle
                ? edge
                : {
                    ...edge,
                    sourceHandle: edge.sourceHandle || 'right',
                    targetHandle: edge.targetHandle || 'left',
                  }
            ),
        matchCount: activeProject.nodes.length,
      };
    }

    const matchedIds = new Set<string>();
    const nextNodes: WorkflowNode[] = activeProject.nodes.map((node) => {
      const matches = matchesCardFilters(
        node,
        searchQuery,
        statusFilter,
        priorityFilter,
        cardTypeFilter
      );
      if (matches) matchedIds.add(node.id);
      const isOverlapping = effectiveOverlapIds.has(node.id);
      const isCramped = crampedIds.has(node.id);
      const isSettling = settlingIds.has(node.id);
      return {
        ...node,
        className: isOverlapping
          ? 'workflow-card-overlapping'
          : isCramped
          ? 'workflow-card-cramped-shake'
          : isSettling
          ? 'workflow-card-settling'
          : undefined,
        style: matches
          ? { opacity: 1, transition: 'opacity 150ms ease' }
          : { opacity: 0.22, transition: 'opacity 150ms ease' },
      };
    });

    const nextEdges: WorkflowEdge[] = activeProject.edges.map((edge) => {
      const visible =
        !hasActiveFilter || (matchedIds.has(edge.source) && matchedIds.has(edge.target));
      return {
        ...edge,
        sourceHandle: edge.sourceHandle || 'right',
        targetHandle: edge.targetHandle || 'left',
        style: {
          ...(edge.style ?? {}),
          opacity: visible ? 1 : 0.18,
          transition: 'opacity 150ms ease',
        },
      };
    });

    return {
      filteredNodes: nextNodes,
      filteredEdges: nextEdges,
      matchCount: matchedIds.size,
    };
  }, [
    activeProject,
    searchQuery,
    statusFilter,
    priorityFilter,
    cardTypeFilter,
    hasActiveFilter,
    effectiveOverlapIds,
    crampedIds,
    settlingIds,
  ]);

  const onDragStart = (event: DragEvent<HTMLButtonElement>, cardType: CardType) => {
    event.dataTransfer.setData('application/flowgrid-card', cardType);
    event.dataTransfer.effectAllowed = 'move';
  };

  const onDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      if (!perms.allowEditCards) return;
      const cardType = event.dataTransfer.getData('application/flowgrid-card') as CardType;
      if (!cardType) return;

      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      addCard({
        cardType,
        position: { x: position.x - 132, y: position.y - 60 },
      });
    },
    [screenToFlowPosition, addCard, perms.allowEditCards]
  );

  useEffect(() => {
    prevMeasuredHeightsRef.current.clear();
  }, [activeProjectId]);

  // When cards expand (globally or individually), cleanly separate any vertical overlaps after DOM measurement
  const expandedCountKey = useMemo(() => {
    const individualOn = Object.values(expandedCardIds).filter(Boolean).length;
    return `${expandAllCards ? 1 : 0}:${individualOn}`;
  }, [expandAllCards, expandedCardIds]);

  useEffect(() => {
    const hasAnyExpanded =
      expandAllCards || Object.values(expandedCardIds).some(Boolean);
    if (!hasAnyExpanded || !canExpandCards || !preventOverlap) return;
    const timer = window.setTimeout(() => {
      if (!isDraggingNodeRef.current) {
        separateOverlapsForDisplay();
      }
    }, 140);
    return () => window.clearTimeout(timer);
  }, [
    expandedCountKey,
    activeProjectId,
    expandAllCards,
    expandedCardIds,
    canExpandCards,
    preventOverlap,
    separateOverlapsForDisplay,
  ]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Control' || e.key === 'Meta') {
        ctrlHeldRef.current = true;
        if (canInspect) {
          lockCurrentSelection();
        }
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Control' || e.key === 'Meta') {
        ctrlHeldRef.current = false;
      }
    };
    const handleBlur = () => {
      ctrlHeldRef.current = false;
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, [canInspect, lockCurrentSelection]);

  const handleNodesChange = useCallback(
    (changes: NodeChange<WorkflowNode>[]) => {
      const sup = suppressClickRef.current;
      let effectiveChanges = changes;
      if (sup && Date.now() < sup.until) {
        const filtered = changes.filter(
          (c) => !(c.type === 'select' && c.selected && c.id === sup.nodeId)
        );
        if (filtered.length === 0) return;
        effectiveChanges = filtered;
      }

      // Detect cards that grew taller due to live editing so they auto-shift into free space
      const grownNodeIds: string[] = [];
      for (const ch of effectiveChanges) {
        if (ch.type === 'dimensions' && ch.dimensions && typeof ch.dimensions.height === 'number') {
          const nextH = ch.dimensions.height;
          if (nextH > 0) {
            const prevH = prevMeasuredHeightsRef.current.get(ch.id);
            if (prevH !== undefined && nextH > prevH + 4) {
              grownNodeIds.push(ch.id);
            }
            prevMeasuredHeightsRef.current.set(ch.id, nextH);
          }
        }
      }

      onNodesChange(effectiveChanges);

      if (
        grownNodeIds.length > 0 &&
        preventOverlap &&
        perms.allowEditCards &&
        !isDraggingNodeRef.current
      ) {
        if (resizeResolveTimerRef.current !== null) {
          window.clearTimeout(resizeResolveTimerRef.current);
        }
        const targetId = grownNodeIds[grownNodeIds.length - 1];
        resizeResolveTimerRef.current = window.setTimeout(() => {
          resizeResolveTimerRef.current = null;
          const res = resolveNodeResizeOverlaps(targetId);
          if (res.outcome === 'none' || res.movedNodeIds.length === 0) return;

          if (res.outcome === 'pushed_neighbors') {
            setCrampedIds(new Set([targetId]));
            if (crampedTimerRef.current !== null) {
              window.clearTimeout(crampedTimerRef.current);
            }
            crampedTimerRef.current = window.setTimeout(() => {
              setCrampedIds(EMPTY_STRING_SET);
              crampedTimerRef.current = null;
            }, 520);
            addToast({
              message: 'Tight space — nudged nearby cards to make room',
              type: 'info',
            });
          }

          setSettlingIds(new Set(res.movedNodeIds));
          if (settleTimerRef.current !== null) {
            window.clearTimeout(settleTimerRef.current);
          }
          settleTimerRef.current = window.setTimeout(() => {
            setSettlingIds(EMPTY_STRING_SET);
            settleTimerRef.current = null;
          }, 480);
        }, 40);
      }
    },
    [onNodesChange, preventOverlap, perms.allowEditCards, resolveNodeResizeOverlaps, addToast]
  );

  const handleNodeMouseEnter: NodeMouseHandler<WorkflowNode> = useCallback(
    (event, node) => {
      if (
        !canInspect ||
        touchActiveRef.current ||
        event.buttons !== 0 ||
        isDraggingNodeRef.current ||
        isPanningRef.current ||
        isConnectingRef.current ||
        isReconnectingRef.current
      ) {
        return;
      }
      if (typeof window !== 'undefined' && window.matchMedia?.('(hover: none)').matches) {
        return;
      }
      cancelHoverDeselect();
      if (event.ctrlKey || event.metaKey || ctrlHeldRef.current) {
        addNodeToSelection(node.id);
        return;
      }
      hoverSelectNode(node.id);
    },
    [canInspect, hoverSelectNode, addNodeToSelection, cancelHoverDeselect]
  );

  const handleNodeMouseLeave: NodeMouseHandler<WorkflowNode> = useCallback(() => {
    if (!canInspect || touchActiveRef.current || ctrlHeldRef.current) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(hover: none)').matches) {
      return;
    }
    scheduleHoverDeselect();
  }, [canInspect, scheduleHoverDeselect]);

  const handleNodeClick: NodeMouseHandler<WorkflowNode> = useCallback(
    (event, node) => {
      const sup = suppressClickRef.current;
      if (sup && sup.nodeId === node.id && Date.now() < sup.until) {
        return;
      }
      const lastTap = lastTouchTapRef.current;
      if (lastTap && lastTap.nodeId === node.id && Date.now() < lastTap.until) {
        lastTouchTapRef.current = null;
        return;
      }
      setContextMenu(null);
      if (!canInspect) return;
      if (event.ctrlKey || event.metaKey || ctrlHeldRef.current) {
        toggleNodeInSelection(node.id);
        return;
      }
      if (event.shiftKey) return;
      setSelectedNodeId(node.id, true);
    },
    [setSelectedNodeId, toggleNodeInSelection, canInspect]
  );

  const handleNodeDoubleClick: NodeMouseHandler<WorkflowNode> = useCallback(
    (_event, node) => {
      setContextMenu(null);
      if (!canInspect) return;
      setSelectedNodeId(node.id, true);
      if (perms.allowEditCards) {
        requestTitleFocus();
      }
    },
    [setSelectedNodeId, requestTitleFocus, canInspect, perms.allowEditCards]
  );

  const handleEdgeMouseEnter: EdgeMouseHandler<WorkflowEdge> = useCallback(
    (event, edge) => {
      if (
        !canInspect ||
        touchActiveRef.current ||
        event.buttons !== 0 ||
        isDraggingNodeRef.current ||
        isPanningRef.current ||
        isConnectingRef.current ||
        isReconnectingRef.current
      ) {
        return;
      }
      if (typeof window !== 'undefined' && window.matchMedia?.('(hover: none)').matches) {
        return;
      }
      cancelHoverDeselect();
      hoverSelectEdge(edge.id);
    },
    [canInspect, hoverSelectEdge, cancelHoverDeselect]
  );

  const handleEdgeMouseLeave: EdgeMouseHandler<WorkflowEdge> = useCallback(() => {
    if (!canInspect || touchActiveRef.current) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(hover: none)').matches) {
      return;
    }
    scheduleHoverDeselect();
  }, [canInspect, scheduleHoverDeselect]);

  const handleEdgeClick: EdgeMouseHandler<WorkflowEdge> = useCallback(
    (_event, edge) => {
      setContextMenu(null);
      if (!canInspect) return;
      setSelectedEdgeId(edge.id, true);
    },
    [setSelectedEdgeId, canInspect]
  );

  const handleConnectStart: OnConnectStart = useCallback(
    (_event, params) => {
      isConnectingRef.current = true;
      syncCanvasInteractingAttr();
      acquireAnimationLock('canvas-connect');
      setContextMenu(null);
      setExpectedTargetHandle(getOppositeHandle(params.handleId));
    },
    [syncCanvasInteractingAttr]
  );

  const handleConnectEnd = useCallback(() => {
    isConnectingRef.current = false;
    syncCanvasInteractingAttr();
    releaseAnimationLock('canvas-connect');
    setExpectedTargetHandle(null);
  }, [syncCanvasInteractingAttr]);

  const handleReconnectStart = useCallback(
    (_event: ReactMouseEvent, edge: WorkflowEdge, handleType: HandleType) => {
      isReconnectingRef.current = true;
      syncCanvasInteractingAttr();
      acquireAnimationLock('canvas-reconnect');
      setContextMenu(null);
      setReconnectingEdgeId(edge.id);
      const fixedSide =
        handleType === 'target' ? edge.targetHandle || 'left' : edge.sourceHandle || 'right';
      setExpectedTargetHandle(getOppositeHandle(fixedSide));
    },
    [syncCanvasInteractingAttr]
  );

  const handleReconnect: OnReconnect<WorkflowEdge> = useCallback(
    (oldEdge, newConnection) => {
      const updated = onReconnect(oldEdge, newConnection);
      if (updated) {
        addToast({ message: 'Connection updated', type: 'success' });
      }
    },
    [onReconnect, addToast]
  );

  const handleReconnectEnd = useCallback(() => {
    isReconnectingRef.current = false;
    syncCanvasInteractingAttr();
    releaseAnimationLock('canvas-reconnect');
    setReconnectingEdgeId(null);
    setExpectedTargetHandle(null);
  }, [syncCanvasInteractingAttr]);

  const isValidConnection: IsValidConnection<WorkflowEdge> = useCallback(
    (connection) =>
      isValidDirectionalConnection(
        connection.source,
        connection.target,
        connection.sourceHandle,
        connection.targetHandle
      ),
    []
  );

  const handleNodeContextMenu: NodeMouseHandler<WorkflowNode> = useCallback(
    (event, node) => {
      event.preventDefault();
      if (!perms.allowEditCards || touchActiveRef.current) {
        return;
      }
      setContextMenu({
        kind: 'node',
        x: event.clientX,
        y: event.clientY,
        nodeId: node.id,
      });
    },
    [perms.allowEditCards]
  );

  const handleEdgeContextMenu: EdgeMouseHandler<WorkflowEdge> = useCallback(
    (event, edge) => {
      event.preventDefault();
      if (!perms.allowEditCards) return;
      setContextMenu({
        kind: 'edge',
        x: event.clientX,
        y: event.clientY,
        edgeId: edge.id,
      });
    },
    [perms.allowEditCards]
  );

  const handlePaneContextMenu = useCallback(
    (event: ReactMouseEvent | MouseEvent) => {
      event.preventDefault();
      if (!perms.allowEditCards) return;
      const flowPosition = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });
      setContextMenu({
        kind: 'pane',
        x: event.clientX,
        y: event.clientY,
        flowPosition,
      });
    },
    [screenToFlowPosition, perms.allowEditCards]
  );

  const handlePointerDownCapture = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    notifyUserActivity();
    if (e.pointerType === 'mouse') {
      if (touchEndTimerRef.current !== null) {
        window.clearTimeout(touchEndTimerRef.current);
        touchEndTimerRef.current = null;
      }
      touchActiveRef.current = false;
    }
  }, []);

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const handleTouchStartCapture = useCallback(
    (e: ReactTouchEvent<HTMLDivElement>) => {
      notifyUserActivity();
      clearLongPressTimer();
      if (touchEndTimerRef.current !== null) {
        window.clearTimeout(touchEndTimerRef.current);
        touchEndTimerRef.current = null;
      }
      touchActiveRef.current = true;

      if (e.touches.length !== 1) {
        touchTapRef.current = null;
        return;
      }

      const target = e.target as HTMLElement | null;
      if (!target || target.closest('.nodrag, .react-flow__handle, button, input, textarea, select, a')) {
        touchTapRef.current = null;
        return;
      }

      const nodeEl = target.closest('.react-flow__node[data-id]') as HTMLElement | null;
      const nodeId = nodeEl?.dataset.id;
      if (!nodeId) {
        touchTapRef.current = null;
        return;
      }

      const t = e.touches[0];
      const tapRecord = {
        id: t.identifier,
        nodeId,
        startX: t.clientX,
        startY: t.clientY,
        moved: false,
        longPressed: false,
      };
      touchTapRef.current = tapRecord;

      if (canInspect) {
        longPressTimerRef.current = window.setTimeout(() => {
          longPressTimerRef.current = null;
          if (
            touchTapRef.current === tapRecord &&
            !tapRecord.moved &&
            !isDraggingNodeRef.current
          ) {
            tapRecord.longPressed = true;
            suppressClickRef.current = { nodeId, until: Date.now() + 550 };
            setContextMenu(null);
            toggleNodeInSelection(nodeId);
            try {
              navigator.vibrate?.(18);
            } catch {
              // Ignore vibration errors on unsupported browsers
            }
          }
        }, 420);
      }
    },
    [canInspect, clearLongPressTimer, toggleNodeInSelection]
  );

  const handleTouchMoveCapture = useCallback(
    (e: ReactTouchEvent<HTMLDivElement>) => {
      notifyUserActivity();
      const tap = touchTapRef.current;
      if (!tap || tap.moved) return;

      if (e.touches.length !== 1) {
        tap.moved = true;
        clearLongPressTimer();
        return;
      }

      const t = Array.from(e.touches).find((item) => item.identifier === tap.id);
      if (!t || Math.hypot(t.clientX - tap.startX, t.clientY - tap.startY) > 6) {
        tap.moved = true;
        clearLongPressTimer();
      }
    },
    [clearLongPressTimer]
  );

  const scheduleTouchInactive = useCallback(() => {
    if (touchEndTimerRef.current !== null) {
      window.clearTimeout(touchEndTimerRef.current);
    }
    touchEndTimerRef.current = window.setTimeout(() => {
      touchEndTimerRef.current = null;
      touchActiveRef.current = false;
    }, 450);
  }, []);

  const handleTouchEndCapture = useCallback(
    (e: ReactTouchEvent<HTMLDivElement>) => {
      clearLongPressTimer();
      if (e.touches.length === 0) {
        scheduleTouchInactive();
      }
      const tap = touchTapRef.current;
      if (!tap) return;

      const t = Array.from(e.changedTouches).find((item) => item.identifier === tap.id);
      if (!t) return;

      touchTapRef.current = null;
      if (tap.longPressed) {
        lastTouchTapRef.current = { nodeId: tap.nodeId, until: Date.now() + 500 };
        return;
      }
      if (
        !tap.moved &&
        !isDraggingNodeRef.current &&
        Math.hypot(t.clientX - tap.startX, t.clientY - tap.startY) <= 6
      ) {
        lastTouchTapRef.current = { nodeId: tap.nodeId, until: Date.now() + 450 };
        setContextMenu(null);
        if (canInspect) {
          setSelectedNodeId(tap.nodeId, true);
        }
      }
    },
    [clearLongPressTimer, scheduleTouchInactive, setSelectedNodeId, canInspect]
  );

  const handleTouchCancelCapture = useCallback(() => {
    clearLongPressTimer();
    touchTapRef.current = null;
    isDraggingNodeRef.current = false;
    isPanningRef.current = false;
    isConnectingRef.current = false;
    isReconnectingRef.current = false;
    releaseAnimationLock('canvas-drag');
    releaseAnimationLock('canvas-pan');
    releaseAnimationLock('canvas-connect');
    releaseAnimationLock('canvas-reconnect');
    syncCanvasInteractingAttr();
    setDraggingNodeIds((prev) => (prev.size === 0 ? prev : EMPTY_STRING_SET));
    setDraggingOverlapIds(EMPTY_STRING_SET);
    setDraggingBoundedIds(EMPTY_STRING_SET);
    clearDragFeedback();
    scheduleTouchInactive();
  }, [scheduleTouchInactive, syncCanvasInteractingAttr, clearDragFeedback]);

  const handleNodeDragStart: OnNodeDrag<WorkflowNode> = useCallback(
    (_event, draggedNode, draggedNodes) => {
      clearLongPressTimer();
      isDraggingNodeRef.current = true;
      syncCanvasInteractingAttr();
      acquireAnimationLock('canvas-drag');
      const nextDraggingIds = new Set<string>();
      draggedNodes.forEach((n) => nextDraggingIds.add(n.id));
      nextDraggingIds.add(draggedNode.id);
      setDraggingNodeIds(nextDraggingIds);
      if (touchTapRef.current) {
        touchTapRef.current.moved = true;
      }
      setContextMenu(null);
      wasBoundedOnDragRef.current = false;
      setDraggingBoundedIds(EMPTY_STRING_SET);
      if (!activeProject) return;
      const positions = new Map<string, { x: number; y: number }>();
      activeProject.nodes.forEach((n) => positions.set(n.id, { ...n.position }));

      dragStartRef.current = {
        projectId: activeProject.id,
        snapshot: {
          nodes: activeProject.nodes.map((n) => ({
            ...n,
            position: { ...n.position },
            data: cloneCardData(n.data),
          })),
          edges: activeProject.edges.map((e) => ({
            ...e,
            style: e.style ? { ...e.style } : undefined,
            markerEnd:
              typeof e.markerEnd === 'object' && e.markerEnd !== null
                ? { ...e.markerEnd }
                : e.markerEnd,
          })),
        },
        positions,
      };
    },
    [activeProject, syncCanvasInteractingAttr]
  );

  const handleNodeDrag: OnNodeDrag<WorkflowNode> = useCallback(
    (_event, draggedNode, draggedNodes) => {
      if (!isDraggingNodeRef.current) {
        isDraggingNodeRef.current = true;
        syncCanvasInteractingAttr();
        acquireAnimationLock('canvas-drag');
      }
      if (!activeProject) return;
      const draggedMap = new Map<string, WorkflowNode>();
      draggedNodes.forEach((n) => draggedMap.set(n.id, n));
      if (!draggedMap.has(draggedNode.id)) draggedMap.set(draggedNode.id, draggedNode);
      const draggedIdSet = new Set(draggedMap.keys());

      const liveDraggedMap = new Map<string, WorkflowNode>(draggedMap);

      if (activeProject.edges.length > 0) {
        const bounded = new Set<string>();
        const grid = snapToGrid ? 16 : undefined;
        draggedMap.forEach((dNode, id) => {
          const bounds = computeNodeMovementBounds(
            dNode,
            activeProject.nodes,
            activeProject.edges,
            draggedIdSet,
            24
          );
          const { position, clamped } = clampPositionToBounds(dNode.position, bounds, grid);
          if (clamped) {
            bounded.add(id);
            liveDraggedMap.set(id, { ...dNode, position });
          }
        });
        wasBoundedOnDragRef.current = bounded.size > 0;
        const nextBounded = bounded.size === 0 ? EMPTY_STRING_SET : bounded;
        setDraggingBoundedIds((prev) => (setsEqual(prev, nextBounded) ? prev : nextBounded));
      } else {
        wasBoundedOnDragRef.current = false;
        setDraggingBoundedIds((prev) => (prev.size === 0 ? prev : EMPTY_STRING_SET));
      }

      if (!preventOverlap) {
        setDraggingOverlapIds((prev) => (prev.size === 0 ? prev : EMPTY_STRING_SET));
        return;
      }

      const liveNodes = activeProject.nodes.map((n) => liveDraggedMap.get(n.id) ?? n);
      const overlaps = findOverlappingNodeIds(liveNodes, 24);

      const relevant = new Set<string>();
      overlaps.forEach((id) => {
        if (draggedMap.has(id)) relevant.add(id);
      });
      if (relevant.size > 0) {
        overlaps.forEach((id) => relevant.add(id));
      }
      const nextOverlap = relevant.size === 0 ? EMPTY_STRING_SET : relevant;
      setDraggingOverlapIds((prev) => (setsEqual(prev, nextOverlap) ? prev : nextOverlap));
    },
    [activeProject, preventOverlap, snapToGrid, syncCanvasInteractingAttr]
  );

  const handleNodeDragStop: OnNodeDrag<WorkflowNode> = useCallback(
    (_event, draggedNode, draggedNodes) => {
      isDraggingNodeRef.current = false;
      syncCanvasInteractingAttr();
      releaseAnimationLock('canvas-drag');
      suppressClickRef.current = { nodeId: draggedNode.id, until: Date.now() + 380 };
      const wasBounded = wasBoundedOnDragRef.current;
      wasBoundedOnDragRef.current = false;
      setDraggingOverlapIds(EMPTY_STRING_SET);
      setDraggingBoundedIds(EMPTY_STRING_SET);
      clearDragFeedback();
      const started = dragStartRef.current;
      dragStartRef.current = null;
      const latestProject = started
        ? useWorkflowStore.getState().projects.find((p) => p.id === started.projectId)
        : undefined;
      if (!started || !latestProject) {
        setDraggingNodeIds(EMPTY_STRING_SET);
        return;
      }

      const movedIds: string[] = [];
      latestProject.nodes.forEach((n) => {
        const orig = started.positions.get(n.id);
        if (!orig) return;
        if (Math.abs(n.position.x - orig.x) > 0.5 || Math.abs(n.position.y - orig.y) > 0.5) {
          movedIds.push(n.id);
        }
      });

      const targetIds = Array.from(
        new Set([...movedIds, ...draggedNodes.map((d) => d.id), draggedNode.id])
      );

      if (movedIds.length === 0) {
        setDraggingNodeIds(EMPTY_STRING_SET);
        if (wasBounded) {
          addToast({
            message: 'Kept card positioned between connected neighbors',
            type: 'info',
          });
        }
        return;
      }

      recordHistorySnapshot(started.snapshot);

      const adjusted = resolveNodeDragOverlaps(targetIds);
      setDraggingNodeIds(EMPTY_STRING_SET);
      if (adjusted > 0) {
        addToast({
          message: wasBounded
            ? 'Kept card between connected neighbors'
            : 'Auto-placed card to prevent overlap',
          type: 'info',
        });
      } else if (wasBounded) {
        addToast({
          message: 'Kept card positioned between connected neighbors',
          type: 'info',
        });
      }

      setSettlingIds(new Set(targetIds));
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
      }
      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null;
        setSettlingIds(EMPTY_STRING_SET);
      }, 480);
    },
    [recordHistorySnapshot, resolveNodeDragOverlaps, addToast, syncCanvasInteractingAttr]
  );

  const handleQuickAdd = (cardType: CardType) => {
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (rect) {
      const center = screenToFlowPosition({
        x: rect.left + rect.width / 2 + (Math.random() * 80 - 40),
        y: rect.top + rect.height / 2 + (Math.random() * 80 - 40),
      });
      openCreateCardModal({
        cardType,
        position: { x: center.x - 132, y: center.y - 60 },
      });
    } else {
      openCreateCardModal({ cardType });
    }
  };

  const handleAutoLayout = useCallback(
    (direction: LayoutDirection) => {
      autoLayout(direction);
      setTimeout(() => fitView({ padding: 0.2, duration: 400 }), 45);
      addToast({
        message: `Arranged ${direction === 'LR' ? 'left-to-right' : 'top-to-bottom'}`,
        type: 'info',
      });
    },
    [autoLayout, fitView, addToast]
  );

  if (!activeProject) {
    return (
      <div className="flex h-full flex-1 flex-col items-center justify-center p-6 text-center text-slate-500 dark:text-slate-400">
        <p className="text-base font-semibold">No project selected</p>
        <p className="mt-1 text-sm">
          Create or select a project from the sidebar to start diagramming.
        </p>
      </div>
    );
  }

  return (
    <div
      ref={wrapperRef}
      data-expected-handle={expectedTargetHandle ?? ''}
      data-readonly-connections={!perms.allowEditCards ? 'true' : undefined}
      onPointerDownCapture={handlePointerDownCapture}
      onTouchStartCapture={handleTouchStartCapture}
      onTouchMoveCapture={handleTouchMoveCapture}
      onTouchEndCapture={handleTouchEndCapture}
      onTouchCancelCapture={handleTouchCancelCapture}
      className="relative h-full w-full flex-1"
    >
      <WorkflowProgressContext.Provider value={workflowProgress}>
      <SmartEdgeRoutesContext.Provider value={smartEdgeRoutes}>
        <ReactFlow
          proOptions={{ hideAttribution: true }}
          nodes={filteredNodes}
          edges={filteredEdges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          connectionMode={ConnectionMode.Loose}
          nodesDraggable={perms.allowDragAndDrop}
          nodesConnectable={perms.allowEditCards}
          edgesReconnectable={perms.allowEditCards}
          elementsSelectable={canInspect}
          reconnectRadius={EDGE_RECONNECT_RADIUS}
          connectionRadius={28}
          connectionLineType={ConnectionLineType.Bezier}
          elevateEdgesOnSelect
          selectNodesOnDrag={false}
          nodeDragThreshold={6}
          nodeClickDistance={6}
          isValidConnection={isValidConnection}
        onNodesChange={handleNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onConnectStart={handleConnectStart}
        onConnectEnd={handleConnectEnd}
        onReconnect={handleReconnect}
        onReconnectStart={handleReconnectStart}
        onReconnectEnd={handleReconnectEnd}
        onMoveStart={handleMoveStart}
        onMove={handleMove}
        onMoveEnd={handleMoveEnd}
        onNodeMouseEnter={handleNodeMouseEnter}
        onNodeMouseLeave={handleNodeMouseLeave}
        onNodeClick={handleNodeClick}
        onNodeDoubleClick={handleNodeDoubleClick}
        onNodeContextMenu={handleNodeContextMenu}
        onEdgeMouseEnter={handleEdgeMouseEnter}
        onEdgeMouseLeave={handleEdgeMouseLeave}
        onEdgeClick={handleEdgeClick}
        onEdgeContextMenu={handleEdgeContextMenu}
        onPaneContextMenu={handlePaneContextMenu}
        onNodeDragStart={handleNodeDragStart}
        onNodeDrag={handleNodeDrag}
        onNodeDragStop={handleNodeDragStop}
        onPaneClick={(event) => {
          setContextMenu(null);
          setSelectedNodeId(null);
          setSelectedEdgeId(null);

          if (!perms.allowEditCards) return;

          const now = Date.now();
          const prev = lastPaneClickRef.current;
          const isDoubleTapOrClick =
            event.detail >= 2 ||
            (prev !== null &&
              now - prev.time <= 360 &&
              Math.hypot(event.clientX - prev.x, event.clientY - prev.y) <= 36);

          if (isDoubleTapOrClick) {
            lastPaneClickRef.current = null;
            const flowPos = screenToFlowPosition({
              x: event.clientX,
              y: event.clientY,
            });
            addCard({
              cardType: lastCreatedCardType || 'task',
              position: { x: flowPos.x - 132, y: flowPos.y - 60 },
            });
          } else {
            lastPaneClickRef.current = {
              time: now,
              x: event.clientX,
              y: event.clientY,
            };
          }
        }}
        onDragOver={onDragOver}
        onDrop={onDrop}
        defaultViewport={initialViewportRef.current}
        minZoom={0.15}
        maxZoom={3}
        snapToGrid={snapToGrid}
        snapGrid={[16, 16]}
        selectionOnDrag={false}
        selectionKeyCode={null}
        panOnDrag={perms.allowPanAndZoom}
        zoomOnScroll={perms.allowPanAndZoom}
        zoomOnPinch={perms.allowPanAndZoom}
        zoomOnDoubleClick={perms.allowPanAndZoom && !perms.allowEditCards}
        deleteKeyCode={null}
        colorMode={darkMode ? 'dark' : 'light'}
        className="bg-slate-50 dark:bg-slate-950"
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1.35}
          color={darkMode ? '#334155' : '#cbd5e1'}
        />

        {perms.allowPanAndZoom && (
          <Controls
            position="bottom-left"
            showInteractive={false}
            className="!mb-4"
          />
        )}

        {perms.showMiniMap && showMiniMap && (
          <MiniMap
            position="bottom-right"
            className="hidden md:block !mb-6"
            pannable
            zoomable
            bgColor={darkMode ? '#1e293b' : '#ffffff'}
            maskColor={darkMode ? 'rgba(2, 6, 23, 0.74)' : 'rgba(15, 23, 42, 0.22)'}
            maskStrokeColor={darkMode ? '#818cf8' : '#4f46e5'}
            maskStrokeWidth={2.5}
            nodeBorderRadius={4}
            nodeColor={(node) => (node.data as WorkflowNode['data'])?.color || '#6366f1'}
            nodeStrokeColor={darkMode ? 'rgba(255, 255, 255, 0.2)' : 'rgba(15, 23, 42, 0.16)'}
            nodeStrokeWidth={1}
          />
        )}

        {/* Dragging Overlap Notice (all directions: up/down/left/right) */}
        {effectiveOverlapIds.size > 0 && (
          <Panel position="bottom-center" className="!mb-14">
            <div className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-[11px] font-semibold text-rose-600 shadow-md sm:bg-rose-50/95 sm:backdrop-blur-md dark:border-rose-900/60 dark:bg-rose-950 dark:text-rose-300 sm:dark:bg-rose-950/90">
              {language === 'bn'
                ? 'জায়গা দখল হয়ে আছে — কার্ড পাশের কার্ডের ওপর উঠতে পারবে না'
                : 'Space occupied — card cannot overlap neighboring card'}
            </div>
          </Panel>
        )}

        {/* Dragging Boundary Notice */}
        {effectiveOverlapIds.size === 0 && effectiveBoundedIds.size > 0 && (
          <Panel position="bottom-center" className="!mb-14">
            <div className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[11px] font-semibold text-amber-700 shadow-md sm:bg-amber-50/95 sm:backdrop-blur-md dark:border-amber-900/60 dark:bg-amber-950 dark:text-amber-300 sm:dark:bg-amber-950/90">
              {language === 'bn'
                ? 'সংযুক্ত কার্ডগুলোর মধ্যে সীমাবদ্ধ — লিংকড কার্ডের বাইরে সরানো যাবে না'
                : 'Bounded between connected cards — cannot move outside linked neighbors'}
            </div>
          </Panel>
        )}

        {/* Reconnecting Edge Notice */}
        {reconnectingEdgeId && (
          <Panel position="bottom-center" className="!mb-14">
            <div className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-[11px] font-semibold text-indigo-700 shadow-md sm:bg-indigo-50/95 sm:backdrop-blur-md dark:border-indigo-900/60 dark:bg-indigo-950 dark:text-indigo-200 sm:dark:bg-indigo-950/90">
              {language === 'bn'
                ? expectedTargetHandle
                  ? `সঠিক কার্ড হ্যান্ডেলে ছেড়ে দিন · বাতিল করতে ফাঁকা জায়গায় ছাড়ুন`
                  : 'যেকোনো সঠিক কার্ড হ্যান্ডেলে ছেড়ে দিন · বাতিল করতে ফাঁকা জায়গায় ছাড়ুন'
                : expectedTargetHandle
                ? `Drop onto matching "${expectedTargetHandle.toUpperCase()}" card handle · Release on canvas to cancel`
                : 'Drop onto any matching card handle · Release on empty canvas to cancel'}
            </div>
          </Panel>
        )}

        {/* Multi-Select Alignment & Batch Action Bar */}
        {perms.allowEditCards && selectedNodes.length >= 2 && (
          <Panel position="bottom-center" className="!mb-4 max-w-[calc(100vw-24px)]">
            <div className="flex flex-wrap items-center justify-center gap-1 rounded-2xl border border-indigo-200 bg-white p-1.5 text-xs shadow-xl sm:bg-white/95 sm:backdrop-blur-md dark:border-indigo-900/70 dark:bg-slate-900 sm:dark:bg-slate-900/95">
              <span className="px-2 font-bold text-indigo-600 dark:text-indigo-400">
                {language === 'bn'
                  ? `${n(selectedNodes.length)}টি নির্বাচিত`
                  : `${selectedNodes.length} selected`}
              </span>
              <div className="h-4 w-px bg-slate-200 dark:bg-slate-700" />
              <button
                type="button"
                onClick={() => alignSelectedNodes('left')}
                title="Align Left Edges"
                className="rounded-xl p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <AlignStartVertical className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => alignSelectedNodes('top')}
                title="Align Top Edges"
                className="rounded-xl p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <AlignStartHorizontal className="h-3.5 w-3.5" />
              </button>
              {selectedNodes.length >= 3 && (
                <>
                  <button
                    type="button"
                    onClick={() => distributeSelectedNodes('horizontal')}
                    title="Distribute Horizontally"
                    className="rounded-xl p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <AlignHorizontalSpaceAround className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => distributeSelectedNodes('vertical')}
                    title="Distribute Vertically"
                    className="rounded-xl p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <AlignVerticalSpaceAround className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
              <div className="h-4 w-px bg-slate-200 dark:bg-slate-700" />
              <button
                type="button"
                onClick={() => {
                  updateSelectedNodesStatus('done');
                  addToast({
                    message: `Marked ${selectedNodes.length} cards Done`,
                    type: 'success',
                  });
                }}
                title="Mark Selected Done"
                className="flex items-center gap-1 rounded-xl px-2 py-1 font-semibold text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/60"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{language === 'bn' ? 'সম্পন্ন' : 'Done'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const count = selectedNodes.length;
                  deleteSelectedNodes();
                  addToast({
                    message: `Deleted ${count} cards`,
                    type: 'info',
                    actionLabel: 'Undo',
                    onAction: () => {
                      undo();
                    },
                  });
                }}
                title="Delete Selected"
                className="flex items-center gap-1 rounded-xl px-2 py-1 font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/60"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </Panel>
        )}

        {/* Active Filter Indicator */}
        {hasActiveFilter && selectedNodes.length < 2 && (
          <Panel position="bottom-center" className="!mb-4 max-w-[calc(100vw-24px)]">
            <div className="flex items-center gap-2 rounded-full border border-indigo-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-lg sm:bg-white/95 sm:backdrop-blur-md dark:border-indigo-900/60 dark:bg-slate-900 dark:text-slate-200 sm:dark:bg-slate-900/95">
              <span>
                {t('showing')}{' '}
                <strong className="text-indigo-600 dark:text-indigo-400">{n(matchCount)}</strong>{' '}
                {t('of')} {n(activeProject.nodes.length)} {t('cardsCount')}
              </span>
              <button
                type="button"
                onClick={clearFilters}
                className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-600 transition hover:bg-indigo-100 dark:bg-indigo-950/70 dark:text-indigo-300 dark:hover:bg-indigo-900/75"
              >
                {t('clearFilters')}
              </button>
            </div>
          </Panel>
        )}

        {/* Subtle Discovery Hint */}
        {!hasActiveFilter &&
          selectedNodes.length < 2 &&
          effectiveOverlapIds.size === 0 &&
          effectiveBoundedIds.size === 0 &&
          !reconnectingEdgeId &&
          (!isShared || canInspect) && (
          <Panel position="bottom-center" className="!mb-3 hidden lg:block">
            <div className="pointer-events-none rounded-full border border-slate-200/70 bg-white/75 px-3 py-1 text-[11px] font-medium text-slate-500 shadow-xs backdrop-blur-sm dark:border-slate-800/80 dark:bg-slate-900/75 dark:text-slate-400">
              {isLocalViewOnly
                ? language === 'bn'
                  ? 'ভিউ মোড চালু · কার্ড লক করা আছে · এডিট মোডে ফিরতে P চাপুন'
                  : 'View-Only Mode · Cards locked against accidental moves · Press P to edit'
                : perms.allowEditCards
                ? language === 'bn'
                  ? 'হোভার করে সিলেক্ট · ক্লিক করে এডিট · অ্যারো দিয়ে কার্ড ও লাইন নেভিগেট করুন'
                  : 'Hover to select · Click to edit · Arrows navigate cards & lines'
                : language === 'bn'
                ? 'কার্ড বা লাইনে হোভার করে সিলেক্ট · ক্লিক করে দেখুন · অ্যারো দিয়ে নেভিগেট করুন'
                : 'Hover any card or line to select · Click to inspect · Arrows navigate'}
            </div>
          </Panel>
        )}

        {/* Floating Drag-and-Drop Card Palette & Studio Toolbar */}
        {(perms.allowEditCards || perms.allowPanAndZoom || perms.showMiniMap || canExpandCards) && (
          <Panel position="top-center" className="!mt-2.5 max-w-[calc(100vw-16px)] sm:!mt-3">
            <div className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-2xl border border-slate-200/90 bg-white p-1 shadow-lg sm:gap-1 sm:bg-white/90 sm:p-1.5 sm:backdrop-blur-md dark:border-slate-800 dark:bg-slate-900 sm:dark:bg-slate-900/90">
              {perms.allowEditCards && (
                <>
                  {CARD_TEMPLATE_LIST.map(({ type, shortLabel, defaultColor, Icon }) => (
                    <button
                      key={type}
                      type="button"
                      draggable
                      onDragStart={(e) => onDragStart(e, type)}
                      onClick={() => handleQuickAdd(type)}
                      title={`Click to create ${shortLabel} with tailored fields (or drag onto canvas)`}
                      className="flex cursor-grab items-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 active:cursor-grabbing sm:px-2.5 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: defaultColor }} />
                      <span className="hidden lg:inline">{CARD_TYPE_LABELS_I18N[language][type]}</span>
                    </button>
                  ))}

                  <div className="mx-0.5 h-5 w-px bg-slate-200 dark:bg-slate-700" />

                  {/* Auto Layout LR / TB */}
                  <button
                    type="button"
                    onClick={() => handleAutoLayout('LR')}
                    title="Auto-arrange Left to Right"
                    className={`flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-semibold transition ${
                      layoutDirection === 'LR'
                        ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-300'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Columns3 className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">LR</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleAutoLayout('TB')}
                    title="Auto-arrange Top to Bottom"
                    className={`flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-semibold transition ${
                      layoutDirection === 'TB'
                        ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-300'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Rows3 className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">TB</span>
                  </button>
                </>
              )}

              {perms.allowPanAndZoom && (
                <button
                  type="button"
                  onClick={() => fitView({ padding: 0.2, duration: 350 })}
                  title="Fit diagram to screen (0)"
                  aria-label="Fit diagram to screen"
                  className="flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                  {!perms.allowEditCards && (
                    <span className="hidden sm:inline">
                      {language === 'bn' ? 'ফিট ভিউ' : 'Fit View'}
                    </span>
                  )}
                </button>
              )}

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
                      ? 'ভিউ মোডে যান — কার্ড নড়বে না, সহজে স্ক্রল ও জুম করা যাবে (P)'
                      : 'Switch to View-Only Mode — prevents accidental card moves (P)'
                  }
                  aria-label={viewOnlyMode ? 'Switch to Edit Mode (P)' : 'Switch to View-Only Mode (P)'}
                  className={`flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-semibold transition ${
                    viewOnlyMode
                      ? 'bg-sky-100 text-sky-700 ring-1 ring-sky-300/80 hover:bg-sky-200/80 dark:bg-sky-950/75 dark:text-sky-300 dark:ring-sky-700/70 dark:hover:bg-sky-900/70'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {viewOnlyMode ? (
                    <>
                      <Pencil className="h-3.5 w-3.5 shrink-0" />
                      <span className="whitespace-nowrap">
                        {language === 'bn' ? 'এডিট মোড' : 'Edit Mode'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5 shrink-0" />
                      <span className="hidden md:inline whitespace-nowrap">
                        {language === 'bn' ? 'ভিউ মোড' : 'View Mode'}
                      </span>
                    </>
                  )}
                </button>
              )}

              {canExpandCards && (
                <button
                  type="button"
                  onClick={() => {
                    const nextExpanded = !expandAllCards;
                    toggleExpandAllCards();
                    addToast({
                      message: nextExpanded
                        ? language === 'bn'
                          ? 'সব কার্ড পূর্ণ উচ্চতায় বিস্তারিত দেখানো হচ্ছে'
                          : 'Expanded all cards to full height'
                        : language === 'bn'
                        ? 'সব কার্ড ডিফল্ট সাইজে ফিরিয়ে আনা হয়েছে'
                        : 'Returned all cards to default size',
                      type: 'info',
                    });
                  }}
                  title={
                    expandAllCards
                      ? language === 'bn'
                        ? 'সব কার্ড ডিফল্ট সাইজে ফিরিয়ে আনুন'
                        : 'Return all cards to default size'
                      : language === 'bn'
                      ? 'সব কার্ড এক্সপ্যান্ড করে সম্পূর্ণ তথ্য দেখুন'
                      : 'Expand all cards to show full details'
                  }
                  className={`flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-semibold transition ${
                    expandAllCards
                      ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-300'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {expandAllCards ? (
                    <ChevronsDownUp className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <ChevronsUpDown className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="hidden md:inline whitespace-nowrap">
                    {expandAllCards
                      ? language === 'bn'
                        ? 'ডিফল্ট সাইজ'
                        : 'Compact'
                      : language === 'bn'
                      ? 'সব বিস্তারিত'
                      : 'Full Cards'}
                  </span>
                </button>
              )}

              {perms.allowEditCards && (
                <>
                  <div className="mx-0.5 hidden h-5 w-px bg-slate-200 sm:block dark:bg-slate-700" />

                  {/* Snap-to-Grid & Overlap Guard */}
                  <button
                    type="button"
                    onClick={() => {
                      toggleSnapToGrid();
                      addToast({
                        message: !snapToGrid ? 'Snap to grid enabled' : 'Free positioning enabled',
                        type: 'info',
                      });
                    }}
                    title={snapToGrid ? 'Snap to Grid: ON' : 'Snap to Grid: OFF'}
                    className={`hidden rounded-xl p-1.5 transition sm:flex ${
                      snapToGrid
                        ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-300'
                        : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Magnet className="h-3.5 w-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      togglePreventOverlap();
                      addToast({
                        message: !preventOverlap
                          ? 'Overlap protection enabled'
                          : 'Overlap protection paused',
                        type: 'info',
                      });
                    }}
                    title={
                      preventOverlap
                        ? 'Overlap Protection: ON (Prevents cards stacking)'
                        : 'Overlap Protection: OFF'
                    }
                    className={`rounded-xl p-1.5 transition ${
                      preventOverlap
                        ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                  </button>
                </>
              )}

              {perms.showMiniMap && (
                <button
                  type="button"
                  onClick={toggleShowMiniMap}
                  title={showMiniMap ? 'Hide MiniMap' : 'Show MiniMap'}
                  className={`hidden rounded-xl p-1.5 transition md:flex ${
                    showMiniMap
                      ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <MapIcon className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </Panel>
        )}
      </ReactFlow>
      </SmartEdgeRoutesContext.Provider>
      </WorkflowProgressContext.Provider>

      {/* Empty Canvas Onboarding Overlay */}
      {activeProject.nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <div className="pointer-events-auto max-w-sm rounded-3xl border border-dashed border-slate-300 bg-white p-6 text-center shadow-xl sm:bg-white/95 sm:backdrop-blur-md dark:border-slate-700 dark:bg-slate-900 sm:dark:bg-slate-900/95">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              {perms.allowEditCards ? `Start mapping "${activeProject.name}"` : `"${activeProject.name}" is empty`}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {perms.allowEditCards ? t('emptyCanvasHint') : t('emptySharedHint')}
            </p>
            {perms.allowEditCards && (
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {CARD_TEMPLATE_LIST.map(({ type, defaultColor, Icon }) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => handleQuickAdd(type)}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-indigo-500 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300"
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: defaultColor }} />
                    <span>{CARD_TYPE_LABELS_I18N[language][type]}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Right-Click Context Menu */}
      <ContextMenu
        menu={contextMenu}
        onClose={() => setContextMenu(null)}
        onFitView={() => fitView({ padding: 0.2, duration: 350 })}
        onAutoLayout={handleAutoLayout}
      />

      {/* Mobile Floating Action Button (hidden while inspector sheet is open or read-only) */}
      {perms.allowEditCards && !inspectorOpen && (
        <button
          type="button"
          onClick={() => handleQuickAdd('task')}
          aria-label="Add new card"
          className="fixed right-4 bottom-4 z-20 flex h-13 w-13 items-center justify-center rounded-full bg-indigo-600 text-white shadow-xl shadow-indigo-600/30 transition hover:bg-indigo-700 active:scale-95 sm:hidden dark:hover:bg-indigo-500"
        >
          <Plus className="h-6 w-6" />
        </button>
      )}
    </div>
  );
}
