import { create } from 'zustand';
import {
  persist,
  type PersistStorage,
  type StorageValue,
} from 'zustand/middleware';
import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  MarkerType,
  type Connection,
  type EdgeChange,
  type NodeChange,
} from '@xyflow/react';
import type {
  ActiveShareSession,
  CanvasViewport,
  CardType,
  CardTypeFilter,
  CreateCardModalRequest,
  EdgeStyleType,
  LayoutDirection,
  PriorityFilter,
  Project,
  ProjectHistorySnapshot,
  SharePayloadMeta,
  SharePermissions,
  TaskStatus,
  ToastItem,
  ViewMode,
  WorkflowCardData,
  WorkflowEdge,
  WorkflowNode,
  Workspace,
} from '../types/workflow';
import {
  cloneCardData,
  getCardTemplate,
  getDefaultCardData,
  getTypeSpecificDefaults,
} from '../config/cardTemplates';
import { INITIAL_PROJECTS, INITIAL_WORKSPACES, SEED_PROJECT_TIMESTAMP } from '../data/seedData';
import { computeAutoLayout } from '../utils/autoLayout';
import {
  boxesOverlap,
  clampPositionToBounds,
  computeNodeMovementBounds,
  findNonOverlappingPosition,
  getNodeBox,
  getNodeHeight,
  getNodeWidth,
  resolveAllOverlaps,
  resolveMovedNodesOverlap,
  resolveNodeResizeOverlap,
} from '../utils/collision';
import {
  deduplicateProjectEdges,
  isValidDirectionalConnection,
  normalizeImportedProject,
} from '../utils/projectValidation';
import {
  clampDefaultView,
  FULL_LOCAL_PERMISSIONS,
  getEffectivePermissions,
  VIEW_ONLY_LOCAL_PERMISSIONS,
} from '../utils/shareLink';
import { computeSmartEdgeRoutes } from '../utils/smartEdgeRouter';

const uid = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

const MAX_HISTORY = 40;
const TEXT_COALESCE_MS = 1000;

let lastTextEdit: {
  projectId: string;
  targetId: string;
  fieldKey: string;
  timestamp: number;
} | null = null;
const toastTimers = new Map<string, ReturnType<typeof setTimeout>>();
let hoverDeselectTimer: ReturnType<typeof setTimeout> | null = null;
let persistPausedForShare = false;

function clearHoverDeselectTimer() {
  if (hoverDeselectTimer !== null) {
    clearTimeout(hoverDeselectTimer);
    hoverDeselectTimer = null;
  }
}

type PersistedWorkflowState = Pick<
  WorkflowState,
  | 'workspaces'
  | 'projects'
  | 'activeWorkspaceId'
  | 'activeProjectId'
  | 'viewMode'
  | 'darkMode'
  | 'language'
  | 'layoutDirection'
  | 'snapToGrid'
  | 'showMiniMap'
  | 'preventOverlap'
  | 'expandAllCards'
  | 'viewOnlyMode'
  | 'sidebarCollapsed'
  | 'selectedNodeId'
  | 'selectedEdgeId'
  | 'projectViewports'
  | 'boardScrollLeftByProject'
>;

function createDebouncedPersistStorage<S>(delayMs = 450): PersistStorage<S> & { flush: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pendingKey: string | null = null;
  let pendingValue: StorageValue<S> | null = null;
  let listenersAttached = false;

  const flush = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (persistPausedForShare) {
      pendingKey = null;
      pendingValue = null;
      return;
    }
    if (pendingKey !== null && pendingValue !== null && typeof window !== 'undefined') {
      const key = pendingKey;
      const val = pendingValue;
      pendingKey = null;
      pendingValue = null;
      try {
        window.localStorage.setItem(key, JSON.stringify(val));
      } catch (err) {
        const isQuotaErr =
          err instanceof DOMException &&
          (err.name === 'QuotaExceededError' ||
            err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
            err.code === 22 ||
            err.code === 1014);
        if (isQuotaErr) {
          try {
            window.dispatchEvent(new CustomEvent('mizwork:storage-quota-error'));
          } catch {
            // ignore
          }
        }
      }
    }
  };

  const ensureListeners = () => {
    if (listenersAttached || typeof window === 'undefined') return;
    listenersAttached = true;
    window.addEventListener('beforeunload', flush);
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        flush();
      }
    });
  };

  return {
    getItem: (name) => {
      if (pendingKey === name && pendingValue !== null) {
        return pendingValue;
      }
      if (typeof window === 'undefined') return null;
      try {
        const raw = window.localStorage.getItem(name);
        if (!raw) return null;
        return JSON.parse(raw) as StorageValue<S>;
      } catch {
        return null;
      }
    },
    setItem: (name, value) => {
      if (persistPausedForShare) return;
      ensureListeners();
      pendingKey = name;
      pendingValue = value;
      if (timer !== null) {
        clearTimeout(timer);
      }
      timer = setTimeout(flush, delayMs);
    },
    removeItem: (name) => {
      if (pendingKey === name) {
        pendingKey = null;
        pendingValue = null;
      }
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.removeItem(name);
        } catch {
          // Ignore storage removal errors
        }
      }
    },
    flush,
  };
}

const debouncedWorkflowStorage = createDebouncedPersistStorage<PersistedWorkflowState>(450);

export const flushPersistedWorkflowStorage = () => {
  debouncedWorkflowStorage.flush();
};

function cloneSnapshot(nodes: WorkflowNode[], edges: WorkflowEdge[]): ProjectHistorySnapshot {
  return {
    nodes: nodes.map((n) => ({
      ...n,
      position: { ...n.position },
      data: cloneCardData(n.data),
    })),
    edges: edges.map((e) => ({
      ...e,
      style: e.style ? { ...e.style } : undefined,
      markerEnd:
        typeof e.markerEnd === 'object' && e.markerEnd !== null
          ? { ...e.markerEnd }
          : e.markerEnd,
    })),
  };
}

export interface EdgeUpdatePatch {
  label?: string;
  type?: EdgeStyleType;
  animated?: boolean;
  color?: string;
  dashed?: boolean;
}

interface ProjectHistoryEntry {
  past: ProjectHistorySnapshot[];
  future: ProjectHistorySnapshot[];
}

interface SavedLocalBackup {
  workspaces: Workspace[];
  projects: Project[];
  activeWorkspaceId: string;
  activeProjectId: string;
  viewMode: ViewMode;
  darkMode: boolean;
  language: 'en' | 'bn';
  showMiniMap: boolean;
  expandAllCards: boolean;
  expandedCardIds: Record<string, boolean>;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  history: Record<string, ProjectHistoryEntry>;
}

interface WorkflowState {
  workspaces: Workspace[];
  projects: Project[];
  activeWorkspaceId: string;
  activeProjectId: string;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  selectionSource: 'hover' | 'explicit' | null;
  inspectorOpen: boolean;
  dragBoundedIds: string[];
  dragBlockedIds: string[];
  viewMode: ViewMode;
  darkMode: boolean;
  language: 'en' | 'bn';
  searchQuery: string;
  statusFilter: TaskStatus | 'all';
  priorityFilter: PriorityFilter;
  cardTypeFilter: CardTypeFilter;
  layoutDirection: LayoutDirection;
  snapToGrid: boolean;
  showMiniMap: boolean;
  preventOverlap: boolean;
  expandAllCards: boolean;
  expandedCardIds: Record<string, boolean>;
  viewOnlyMode: boolean;
  sidebarCollapsed: boolean;
  clipboardCard: WorkflowNode | null;
  lastCreatedCardType: CardType;
  createCardModal: CreateCardModalRequest | null;
  sharedSession: ActiveShareSession | null;
  savedLocalBackup: SavedLocalBackup | null;
  focusTitleTick: number;
  panToNodeTick: number;
  projectViewports: Record<string, CanvasViewport>;
  boardScrollLeftByProject: Record<string, number>;
  history: Record<string, ProjectHistoryEntry>;
  toasts: ToastItem[];

  // Hydration / integrity
  sanitizeState: () => void;

  // Workspace actions
  setActiveWorkspace: (workspaceId: string) => void;
  addWorkspace: (workspace: Omit<Workspace, 'id'>) => void;
  updateWorkspace: (workspaceId: string, patch: Partial<Omit<Workspace, 'id'>>) => void;
  deleteWorkspace: (workspaceId: string) => void;

  // Project actions
  setActiveProject: (projectId: string) => void;
  addProject: (project: {
    workspaceId: string;
    name: string;
    description: string;
    color: string;
  }) => void;
  updateProject: (
    projectId: string,
    patch: Partial<Pick<Project, 'name' | 'description' | 'color'>>
  ) => void;
  duplicateProject: (projectId: string) => void;
  deleteProject: (projectId: string) => void;

  // Selection & Diagram / Card actions
  setSelectedNodeId: (nodeId: string | null, openInspector?: boolean) => void;
  setSelectedEdgeId: (edgeId: string | null, openInspector?: boolean) => void;
  lockCurrentSelection: () => void;
  addNodeToSelection: (nodeId: string) => void;
  toggleNodeInSelection: (nodeId: string) => void;
  hoverSelectNode: (nodeId: string | null) => void;
  hoverSelectEdge: (edgeId: string | null) => void;
  scheduleHoverDeselect: (delayMs?: number) => void;
  cancelHoverDeselect: () => void;
  setInspectorOpen: (open: boolean) => void;
  clearDragFeedback: () => void;
  requestTitleFocus: () => void;
  requestPanToSelected: () => void;
  navigateCard: (direction: 'left' | 'right' | 'up' | 'down' | 'prev' | 'next') => string | null;
  resolveNodeDragOverlaps: (movedIds: string[]) => number;
  resolveNodeResizeOverlaps: (resizedNodeId: string) => {
    outcome: 'none' | 'self_shifted' | 'pushed_neighbors';
    movedNodeIds: string[];
  };
  fixAllOverlaps: () => number;
  separateOverlapsForDisplay: () => number;
  onNodesChange: (changes: NodeChange<WorkflowNode>[]) => void;
  onEdgesChange: (changes: EdgeChange<WorkflowEdge>[]) => void;
  onConnect: (connection: Connection) => void;
  onReconnect: (oldEdge: WorkflowEdge, newConnection: Connection) => boolean;
  connectNodes: (sourceId: string, targetId: string, label?: string) => boolean;
  addCard: (options?: {
    cardType?: CardType;
    title?: string;
    status?: TaskStatus;
    position?: { x: number; y: number };
    color?: string;
    initialData?: Partial<WorkflowCardData>;
  }) => string;
  addConnectedCard: (
    sourceNodeId: string,
    cardType?: CardType,
    initialData?: Partial<WorkflowCardData>
  ) => string;
  openCreateCardModal: (req?: CreateCardModalRequest) => void;
  closeCreateCardModal: () => void;
  updateCardData: (nodeId: string, patch: Partial<WorkflowCardData>) => void;
  nudgeCard: (nodeId: string, dx: number, dy: number) => void;
  cycleCardStatus: (nodeId: string) => void;
  copyCard: (nodeId: string) => boolean;
  cutCard: (nodeId: string) => boolean;
  pasteCard: (position?: { x: number; y: number }) => string | null;
  duplicateCard: (nodeId: string) => string | null;
  deleteCard: (nodeId: string) => void;
  selectAllNodes: () => void;
  alignSelectedNodes: (mode: 'left' | 'top' | 'centerX' | 'centerY') => void;
  distributeSelectedNodes: (axis: 'horizontal' | 'vertical') => void;
  updateSelectedNodesStatus: (status: TaskStatus) => void;
  deleteSelectedNodes: () => void;
  reorderBoardColumns: (fromStatus: TaskStatus, toStatus: TaskStatus) => void;
  moveBoardCard: (nodeId: string, targetStatus: TaskStatus, targetIndex: number) => void;
  updateEdge: (edgeId: string, patch: EdgeUpdatePatch) => void;
  reverseEdge: (edgeId: string) => boolean;
  deleteEdge: (edgeId: string) => void;
  autoLayout: (direction?: LayoutDirection) => void;

  // History
  recordHistorySnapshot: (snapshot: ProjectHistorySnapshot) => void;
  undo: () => boolean;
  redo: () => boolean;

  // Subtask helpers
  addSubtask: (nodeId: string, title: string) => void;
  toggleSubtask: (nodeId: string, subtaskId: string) => void;
  deleteSubtask: (nodeId: string, subtaskId: string) => void;

  // UI state
  setViewMode: (mode: ViewMode) => void;
  setProjectViewport: (projectId: string, viewport: CanvasViewport) => void;
  setBoardScrollLeft: (projectId: string, scrollLeft: number) => void;
  toggleDarkMode: () => void;
  toggleSnapToGrid: () => void;
  toggleShowMiniMap: () => void;
  togglePreventOverlap: () => void;
  toggleExpandAllCards: () => void;
  setExpandAllCards: (expanded: boolean) => void;
  toggleCardExpanded: (nodeId: string) => void;
  resetExpandedCards: () => void;
  toggleViewOnlyMode: () => void;
  setViewOnlyMode: (viewOnly: boolean) => void;
  toggleSidebarCollapsed: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setSearchQuery: (q: string) => void;
  setStatusFilter: (status: TaskStatus | 'all') => void;
  setPriorityFilter: (priority: PriorityFilter) => void;
  setCardTypeFilter: (cardType: CardTypeFilter) => void;
  clearFilters: () => void;

  // Toasts
  addToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;

  // Import / Export / Reset
  exportProjectJson: () => string | null;
  importProjectJson: (jsonText: string) => { ok: boolean; error?: string; projectName?: string };
  resetDemoData: () => void;

  // Shared Link Session & Cloud Sync
  enterSharedSession: (session: ActiveShareSession) => void;
  exitSharedSession: () => void;
  importSharedProjectToLocal: () => string | null;
  mergeCloudProjects: (
    remoteProjects: Project[],
    options?: {
      forceRemote?: boolean;
      remoteWorkspaces?: Workspace[];
      provider?: 'local' | 'supabase' | 'firebase' | 'gdrive' | 'custom_api';
      isLivePoll?: boolean;
      dirtyProjectIds?: Set<string>;
      pruneDeletedCloud?: boolean;
    }
  ) => { added: number; updated: number; removed?: number };
  markSyncedToCloud: (
    provider: 'supabase' | 'firebase' | 'gdrive' | 'custom_api',
    scope?: { projectIds?: string[]; workspaceIds?: string[] }
  ) => void;
  saveCloudProjectAsLocal: (projectId: string) => string | null;
  saveCloudWorkspaceAsLocal: (workspaceId: string) => string | null;
  restoreCloudProjectsFromRemote: (
    targetProjectIds: string[],
    remoteProjects: Project[],
    options?: {
      remoteWorkspaces?: Workspace[];
      provider?: 'supabase' | 'firebase' | 'gdrive' | 'custom_api';
    }
  ) => { restored: number; removed: number };
  setLanguage: (language: 'en' | 'bn') => void;
  toggleLanguage: () => void;
  updateLiveSharedSession: (update: {
    project?: Project;
    permissions?: SharePermissions;
    meta?: SharePayloadMeta;
    updatedAt?: string;
    supportsWriteBack?: boolean;
  }) => void;
  setLiveSyncStatus: (
    state: 'idle' | 'syncing' | 'synced' | 'error',
    error?: string
  ) => void;
}

const TEXT_EDIT_FIELDS = new Set([
  'title',
  'description',
  'assignee',
  'estimate',
  'researchQuestion',
  'hubCategory',
  'milestoneMetric',
  'phaseLabel',
  'decisionOutcome',
]);

export const useWorkflowStore = create<WorkflowState>()(
  persist(
    (set, get) => {
      const getPerms = () => {
        const s = get();
        if (s.sharedSession) return getEffectivePermissions(s.sharedSession);
        const activeProj = s.projects.find((p) => p.id === s.activeProjectId);
        if (activeProj?.lockedReadOnly) {
          return {
            ...FULL_LOCAL_PERMISSIONS,
            role: 'viewer' as const,
            allowEditCards: false,
            allowInteractiveCheck: false,
            allowDragAndDrop: false,
            allowDownloadJson: false,
            allowImportCopy: false,
            importMode: 'none' as const,
            allowLiveWriteBack: false,
          };
        }
        if (s.viewOnlyMode) {
          return VIEW_ONLY_LOCAL_PERMISSIONS;
        }
        return FULL_LOCAL_PERMISSIONS;
      };

      const updateActiveProject = (
        updater: (proj: Project) => Project,
        options?: { touchTimestamp?: boolean }
      ) => {
        const { activeProjectId, projects } = get();
        const touch = options?.touchTimestamp ?? true;
        set({
          projects: projects.map((p) =>
            p.id === activeProjectId
              ? {
                  ...updater(p),
                  updatedAt: touch ? new Date().toISOString() : p.updatedAt,
                }
              : p
          ),
        });
      };

      const pushHistory = (snapshotOverride?: ProjectHistorySnapshot) => {
        const { activeProjectId, projects, history } = get();
        const proj = projects.find((p) => p.id === activeProjectId);
        if (!proj) return;

        const snap = snapshotOverride ?? cloneSnapshot(proj.nodes, proj.edges);
        const existing = history[activeProjectId] ?? { past: [], future: [] };
        const nextPast = [...existing.past, snap].slice(-MAX_HISTORY);

        set({
          history: {
            ...history,
            [activeProjectId]: {
              past: nextPast,
              future: [],
            },
          },
        });
      };

      return {
        workspaces: INITIAL_WORKSPACES,
        projects: INITIAL_PROJECTS,
        activeWorkspaceId: INITIAL_WORKSPACES[0].id,
        activeProjectId: INITIAL_PROJECTS[0].id,
        selectedNodeId: null,
        selectedEdgeId: null,
        selectionSource: null,
        inspectorOpen: false,
        dragBoundedIds: [],
        dragBlockedIds: [],
        viewMode: 'diagram',
        darkMode: false,
        language: 'en',
        searchQuery: '',
        statusFilter: 'all',
        priorityFilter: 'all',
        cardTypeFilter: 'all',
        layoutDirection: 'LR',
        snapToGrid: true,
        showMiniMap: true,
        preventOverlap: true,
        expandAllCards: false,
        expandedCardIds: {},
        viewOnlyMode: false,
        sidebarCollapsed: false,
        clipboardCard: null,
        lastCreatedCardType: 'task',
        createCardModal: null,
        sharedSession: null,
        savedLocalBackup: null,
        focusTitleTick: 0,
        panToNodeTick: 0,
        projectViewports: {},
        boardScrollLeftByProject: {},
        history: {},
        toasts: [],

        sanitizeState: () => {
          if (get().sharedSession) return;
          const state = get();
          const workspaces =
            Array.isArray(state.workspaces) && state.workspaces.length > 0
              ? state.workspaces
              : INITIAL_WORKSPACES;
          const rawProjects = Array.isArray(state.projects) ? state.projects : INITIAL_PROJECTS;
          const projects = rawProjects.map((p) => {
            const nodes = Array.isArray(p.nodes) ? p.nodes : [];
            const nodeIdSet = new Set(nodes.map((n) => n.id));
            const rawEdges = Array.isArray(p.edges) ? p.edges : [];
            const validEdges = rawEdges.filter(
              (e) => nodeIdSet.has(e.source) && nodeIdSet.has(e.target) && e.source !== e.target
            );
            return {
              ...p,
              nodes,
              edges: deduplicateProjectEdges(validEdges),
            };
          });
          const validWs = workspaces.some((w) => w.id === state.activeWorkspaceId)
            ? state.activeWorkspaceId
            : workspaces[0].id;
          const wsProjects = projects.filter((p) => p.workspaceId === validWs);
          const validProj = wsProjects.some((p) => p.id === state.activeProjectId)
            ? state.activeProjectId
            : wsProjects[0]?.id ?? '';
          const activeProj = projects.find((p) => p.id === validProj);
          const projectIdSet = new Set(projects.map((p) => p.id));

          const validSelectedNodeId =
            state.selectedNodeId && activeProj?.nodes.some((n) => n.id === state.selectedNodeId)
              ? state.selectedNodeId
              : null;
          const validSelectedEdgeId =
            !validSelectedNodeId &&
            state.selectedEdgeId &&
            activeProj?.edges.some((e) => e.id === state.selectedEdgeId)
              ? state.selectedEdgeId
              : null;

          const cleanViewports: Record<string, CanvasViewport> = {};
          if (state.projectViewports && typeof state.projectViewports === 'object') {
            for (const [projId, vp] of Object.entries(state.projectViewports)) {
              if (
                projectIdSet.has(projId) &&
                vp &&
                typeof vp.x === 'number' &&
                Number.isFinite(vp.x) &&
                typeof vp.y === 'number' &&
                Number.isFinite(vp.y) &&
                typeof vp.zoom === 'number' &&
                Number.isFinite(vp.zoom) &&
                vp.zoom > 0
              ) {
                cleanViewports[projId] = { x: vp.x, y: vp.y, zoom: vp.zoom };
              }
            }
          }

          const cleanBoardScrolls: Record<string, number> = {};
          if (
            state.boardScrollLeftByProject &&
            typeof state.boardScrollLeftByProject === 'object'
          ) {
            for (const [projId, scrollLeft] of Object.entries(state.boardScrollLeftByProject)) {
              if (
                projectIdSet.has(projId) &&
                typeof scrollLeft === 'number' &&
                Number.isFinite(scrollLeft) &&
                scrollLeft >= 0
              ) {
                cleanBoardScrolls[projId] = scrollLeft;
              }
            }
          }

          set({
            workspaces,
            projects,
            activeWorkspaceId: validWs,
            activeProjectId: validProj,
            viewMode: state.viewMode === 'board' ? 'board' : 'diagram',
            selectedNodeId: validSelectedNodeId,
            selectedEdgeId: validSelectedEdgeId,
            inspectorOpen: false,
            projectViewports: cleanViewports,
            boardScrollLeftByProject: cleanBoardScrolls,
            layoutDirection: state.layoutDirection === 'TB' ? 'TB' : 'LR',
            snapToGrid: typeof state.snapToGrid === 'boolean' ? state.snapToGrid : true,
            showMiniMap: typeof state.showMiniMap === 'boolean' ? state.showMiniMap : true,
            preventOverlap: typeof state.preventOverlap === 'boolean' ? state.preventOverlap : true,
            expandAllCards: typeof state.expandAllCards === 'boolean' ? state.expandAllCards : false,
            expandedCardIds: {},
            viewOnlyMode: typeof state.viewOnlyMode === 'boolean' ? state.viewOnlyMode : false,
            sidebarCollapsed: typeof state.sidebarCollapsed === 'boolean' ? state.sidebarCollapsed : false,
          });
        },

        setActiveWorkspace: (workspaceId) => {
          if (get().sharedSession) return;
          const { projects } = get();
          const wsProjects = projects.filter((p) => p.workspaceId === workspaceId);
          lastTextEdit = null;
          set({
            activeWorkspaceId: workspaceId,
            activeProjectId: wsProjects[0]?.id ?? '',
            selectedNodeId: null,
            selectedEdgeId: null,
            inspectorOpen: false,
            expandedCardIds: {},
          });
        },

        addWorkspace: (ws) => {
          if (get().sharedSession) return;
          const newWs: Workspace = { ...ws, id: uid('ws') };
          const starterProject: Project = {
            id: uid('proj'),
            workspaceId: newWs.id,
            name: `${ws.name} Roadmap`,
            description: 'Starter workflow diagram',
            color: ws.color,
            updatedAt: new Date().toISOString(),
            nodes: [
              {
                id: uid('node'),
                type: 'workflowCard',
                position: { x: 100, y: 140 },
                data: {
                  title: 'Kickoff & Planning',
                  description: 'Define your initial workflow steps and connect new cards.',
                  cardType: 'milestone',
                  status: 'todo',
                  priority: 'medium',
                  assignee: 'Owner',
                  dueDate: '',
                  color: ws.color,
                  tags: ['Start'],
                  subtasks: [],
                },
              },
            ],
            edges: [],
          };
          set((state) => ({
            workspaces: [...state.workspaces, newWs],
            projects: [...state.projects, starterProject],
            activeWorkspaceId: newWs.id,
            activeProjectId: starterProject.id,
            selectedNodeId: null,
            selectedEdgeId: null,
            inspectorOpen: false,
          }));
        },

        updateWorkspace: (workspaceId, patch) => {
          if (get().sharedSession) return;
          set((state) => ({
            workspaces: state.workspaces.map((w) =>
              w.id === workspaceId ? { ...w, ...patch } : w
            ),
          }));
        },

        deleteWorkspace: (workspaceId) => {
          if (get().sharedSession) return;
          const {
            workspaces,
            projects,
            activeWorkspaceId,
            history,
            projectViewports,
            boardScrollLeftByProject,
          } = get();
          if (workspaces.length <= 1) return;
          const remainingWs = workspaces.filter((w) => w.id !== workspaceId);
          const removedProjIds = new Set(
            projects.filter((p) => p.workspaceId === workspaceId).map((p) => p.id)
          );
          const remainingProjects = projects.filter((p) => p.workspaceId !== workspaceId);
          const nextWsId =
            activeWorkspaceId === workspaceId ? remainingWs[0].id : activeWorkspaceId;
          const nextProjId =
            activeWorkspaceId === workspaceId
              ? remainingProjects.find((p) => p.workspaceId === nextWsId)?.id ?? ''
              : get().activeProjectId;

          const nextHistory = { ...history };
          const nextViewports = { ...projectViewports };
          const nextBoardScrolls = { ...boardScrollLeftByProject };
          removedProjIds.forEach((id) => {
            delete nextHistory[id];
            delete nextViewports[id];
            delete nextBoardScrolls[id];
          });

          set({
            workspaces: remainingWs,
            projects: remainingProjects,
            activeWorkspaceId: nextWsId,
            activeProjectId: nextProjId,
            selectedNodeId: null,
            selectedEdgeId: null,
            inspectorOpen: false,
            history: nextHistory,
            projectViewports: nextViewports,
            boardScrollLeftByProject: nextBoardScrolls,
          });
        },

        setActiveProject: (projectId) => {
          if (get().sharedSession) return;
          const proj = get().projects.find((p) => p.id === projectId);
          if (!proj) return;
          lastTextEdit = null;
          set({
            activeWorkspaceId: proj.workspaceId,
            activeProjectId: projectId,
            selectedNodeId: null,
            selectedEdgeId: null,
            inspectorOpen: false,
            expandedCardIds: {},
          });
        },

        addProject: ({ workspaceId, name, description, color }) => {
          if (get().sharedSession) return;
          const newProj: Project = {
            id: uid('proj'),
            workspaceId,
            name,
            description,
            color,
            updatedAt: new Date().toISOString(),
            nodes: [
              {
                id: uid('node'),
                type: 'workflowCard',
                position: { x: 100, y: 140 },
                data: {
                  title: 'Project Kickoff',
                  description: 'Start adding cards and dragging connectors to map your workflow.',
                  cardType: 'milestone',
                  status: 'todo',
                  priority: 'high',
                  assignee: 'Team',
                  dueDate: '',
                  color,
                  tags: ['Phase 1'],
                  subtasks: [],
                },
              },
            ],
            edges: [],
          };
          set((state) => ({
            projects: [...state.projects, newProj],
            activeWorkspaceId: workspaceId,
            activeProjectId: newProj.id,
            selectedNodeId: null,
            selectedEdgeId: null,
            inspectorOpen: false,
          }));
        },

        updateProject: (projectId, patch) => {
          if (get().sharedSession) return;
          set((state) => ({
            projects: state.projects.map((p) =>
              p.id === projectId ? { ...p, ...patch, updatedAt: new Date().toISOString() } : p
            ),
          }));
        },

        duplicateProject: (projectId) => {
          if (get().sharedSession) return;
          const proj = get().projects.find((p) => p.id === projectId);
          if (!proj || proj.lockedReadOnly) return;

          const idMap = new Map<string, string>();
          const clonedNodes: WorkflowNode[] = proj.nodes.map((n) => {
            const nextId = uid('node');
            idMap.set(n.id, nextId);
            return {
              ...n,
              id: nextId,
              selected: false,
              position: { ...n.position },
              data: cloneCardData(n.data, uid),
            };
          });

          const clonedEdges: WorkflowEdge[] = proj.edges
            .filter((e) => idMap.has(e.source) && idMap.has(e.target))
            .map((e) => ({
              ...e,
              id: uid('edge'),
              source: idMap.get(e.source)!,
              target: idMap.get(e.target)!,
              selected: false,
              style: e.style ? { ...e.style } : undefined,
              markerEnd:
                typeof e.markerEnd === 'object' && e.markerEnd !== null
                  ? { ...e.markerEnd }
                  : e.markerEnd,
            }));

          const copyProj: Project = {
            ...proj,
            id: uid('proj'),
            name: `${proj.name} (Copy)`,
            updatedAt: new Date().toISOString(),
            nodes: clonedNodes,
            edges: clonedEdges,
          };

          set((state) => ({
            projects: [...state.projects, copyProj],
            activeWorkspaceId: copyProj.workspaceId,
            activeProjectId: copyProj.id,
            selectedNodeId: null,
            selectedEdgeId: null,
            inspectorOpen: false,
            projectViewports: state.projectViewports[projectId]
              ? {
                  ...state.projectViewports,
                  [copyProj.id]: { ...state.projectViewports[projectId] },
                }
              : state.projectViewports,
          }));
        },

        deleteProject: (projectId) => {
          if (get().sharedSession) return;
          const {
            projects,
            activeWorkspaceId,
            activeProjectId,
            history,
            projectViewports,
            boardScrollLeftByProject,
          } = get();
          const remaining = projects.filter((p) => p.id !== projectId);
          // Stay strictly within the active workspace so workspace/project state never desyncs
          const nextActive =
            activeProjectId === projectId
              ? remaining.find((p) => p.workspaceId === activeWorkspaceId)?.id ?? ''
              : activeProjectId;

          const nextHistory = { ...history };
          delete nextHistory[projectId];
          const nextViewports = { ...projectViewports };
          delete nextViewports[projectId];
          const nextBoardScrolls = { ...boardScrollLeftByProject };
          delete nextBoardScrolls[projectId];

          set({
            projects: remaining,
            activeProjectId: nextActive,
            selectedNodeId: null,
            selectedEdgeId: null,
            inspectorOpen: false,
            history: nextHistory,
            projectViewports: nextViewports,
            boardScrollLeftByProject: nextBoardScrolls,
          });
        },

        setSelectedNodeId: (nodeId, openInspector = true) => {
          const perms = getPerms();
          if (nodeId !== null && !perms.allowInspectDetails && !perms.allowEditCards) return;
          clearHoverDeselectTimer();
          set({
            selectedNodeId: nodeId,
            selectedEdgeId: null,
            selectionSource: nodeId !== null ? 'explicit' : null,
            inspectorOpen: nodeId !== null ? openInspector : false,
          });
          updateActiveProject(
            (proj) => ({
              ...proj,
              nodes: proj.nodes.map((n) =>
                Boolean(n.selected) === (n.id === nodeId)
                  ? n
                  : { ...n, selected: n.id === nodeId }
              ),
              edges: proj.edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
            }),
            { touchTimestamp: false }
          );
        },

        setSelectedEdgeId: (edgeId, openInspector = true) => {
          const perms = getPerms();
          if (edgeId !== null && !perms.allowInspectDetails && !perms.allowEditCards) return;
          clearHoverDeselectTimer();
          set({
            selectedEdgeId: edgeId,
            selectedNodeId: null,
            selectionSource: edgeId !== null ? 'explicit' : null,
            inspectorOpen: edgeId !== null ? openInspector : false,
          });
          updateActiveProject(
            (proj) => ({
              ...proj,
              nodes: proj.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)),
              edges: proj.edges.map((e) =>
                Boolean(e.selected) === (e.id === edgeId)
                  ? e
                  : { ...e, selected: e.id === edgeId }
              ),
            }),
            { touchTimestamp: false }
          );
        },

        lockCurrentSelection: () => {
          clearHoverDeselectTimer();
          const state = get();
          const curProj = state.projects.find((p) => p.id === state.activeProjectId);
          const hasSelectedNode = Boolean(
            state.selectedNodeId || curProj?.nodes.some((n) => n.selected)
          );
          if (hasSelectedNode && state.selectionSource !== 'explicit') {
            set({ selectionSource: 'explicit' });
          }
        },

        addNodeToSelection: (nodeId) => {
          const perms = getPerms();
          if (!perms.allowInspectDetails && !perms.allowEditCards) return;
          clearHoverDeselectTimer();
          set({
            selectedNodeId: nodeId,
            selectedEdgeId: null,
            selectionSource: 'explicit',
            inspectorOpen: false,
          });
          updateActiveProject(
            (proj) => ({
              ...proj,
              nodes: proj.nodes.map((n) =>
                n.id === nodeId && !n.selected ? { ...n, selected: true } : n
              ),
              edges: proj.edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
            }),
            { touchTimestamp: false }
          );
        },

        toggleNodeInSelection: (nodeId) => {
          const perms = getPerms();
          if (!perms.allowInspectDetails && !perms.allowEditCards) return;
          clearHoverDeselectTimer();
          let nextPrimaryId: string | null = null;
          let remainingCount = 0;

          updateActiveProject(
            (proj) => {
              const nextNodes = proj.nodes.map((n) =>
                n.id === nodeId ? { ...n, selected: !n.selected } : n
              );
              const selectedNodes = nextNodes.filter((n) => n.selected);
              remainingCount = selectedNodes.length;
              nextPrimaryId =
                selectedNodes.find((n) => n.id === nodeId)?.id ??
                selectedNodes[selectedNodes.length - 1]?.id ??
                null;
              return {
                ...proj,
                nodes: nextNodes,
                edges: proj.edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
              };
            },
            { touchTimestamp: false }
          );

          set({
            selectedNodeId: nextPrimaryId,
            selectedEdgeId: null,
            selectionSource: remainingCount > 0 ? 'explicit' : null,
            inspectorOpen: false,
          });
        },

        hoverSelectNode: (nodeId) => {
          const perms = getPerms();
          if (nodeId !== null && !perms.allowInspectDetails && !perms.allowEditCards) return;
          clearHoverDeselectTimer();
          const state = get();
          if (state.inspectorOpen) return;
          const curProj = state.projects.find((p) => p.id === state.activeProjectId);
          const selectedNodesCount = curProj ? curProj.nodes.filter((n) => n.selected).length : 0;
          if (state.selectionSource === 'explicit' && selectedNodesCount >= 1) return;
          if (state.selectedNodeId === nodeId && state.selectedEdgeId === null) {
            if (nodeId !== null && state.selectionSource !== 'hover') {
              set({ selectionSource: 'hover' });
            }
            return;
          }
          state.setSelectedNodeId(nodeId, false);
          set({ selectionSource: nodeId !== null ? 'hover' : null });
        },

        hoverSelectEdge: (edgeId) => {
          const perms = getPerms();
          if (edgeId !== null && !perms.allowInspectDetails && !perms.allowEditCards) return;
          clearHoverDeselectTimer();
          const state = get();
          if (state.inspectorOpen) return;
          if (state.selectedEdgeId === edgeId && state.selectedNodeId === null) {
            if (edgeId !== null && state.selectionSource !== 'hover') {
              set({ selectionSource: 'hover' });
            }
            return;
          }
          state.setSelectedEdgeId(edgeId, false);
          set({ selectionSource: edgeId !== null ? 'hover' : null });
        },

        scheduleHoverDeselect: (delayMs = 1800) => {
          clearHoverDeselectTimer();
          const cur = get();
          if (
            cur.inspectorOpen ||
            cur.selectionSource !== 'hover' ||
            (!cur.selectedNodeId && !cur.selectedEdgeId)
          ) {
            return;
          }
          hoverDeselectTimer = setTimeout(() => {
            hoverDeselectTimer = null;
            const latest = get();
            if (
              !latest.inspectorOpen &&
              latest.selectionSource === 'hover' &&
              (latest.selectedNodeId || latest.selectedEdgeId)
            ) {
              latest.setSelectedNodeId(null);
            }
          }, delayMs);
        },

        cancelHoverDeselect: () => {
          clearHoverDeselectTimer();
        },

        setInspectorOpen: (open) => {
          if (open) {
            clearHoverDeselectTimer();
            set({ inspectorOpen: true, selectionSource: 'explicit' });
          } else {
            set({ inspectorOpen: false });
          }
        },
        clearDragFeedback: () => {
          const s = get();
          if (s.dragBoundedIds.length > 0 || s.dragBlockedIds.length > 0) {
            set({ dragBoundedIds: [], dragBlockedIds: [] });
          }
        },

        requestTitleFocus: () => set((s) => ({ focusTitleTick: s.focusTitleTick + 1 })),
        requestPanToSelected: () => set((s) => ({ panToNodeTick: s.panToNodeTick + 1 })),

        navigateCard: (direction) => {
          clearHoverDeselectTimer();
          const { projects, activeProjectId, selectedNodeId, selectedEdgeId, viewMode, inspectorOpen } =
            get();
          const proj = projects.find((p) => p.id === activeProjectId);
          if (!proj || proj.nodes.length === 0) return null;

          if (viewMode === 'board') {
            const defaultOrder: TaskStatus[] = ['todo', 'in_progress', 'review', 'done'];
            const existing = proj.boardColumnOrder?.filter((s) => defaultOrder.includes(s)) ?? [];
            const columns: TaskStatus[] = [
              ...Array.from(new Set(existing)),
              ...defaultOrder.filter((s) => !existing.includes(s)),
            ];
            const byCol = new Map<TaskStatus, WorkflowNode[]>();
            columns.forEach((c) => byCol.set(c, []));
            proj.nodes.forEach((n) => {
              const list = byCol.get(n.data.status) ?? byCol.get('todo')!;
              list.push(n);
            });
            const flat = columns.flatMap((c) => byCol.get(c) ?? []);

            let nextNode: WorkflowNode | null = null;
            if (!selectedNodeId) {
              nextNode = flat[0] ?? null;
            } else if (direction === 'prev' || direction === 'next') {
              const idx = flat.findIndex((n) => n.id === selectedNodeId);
              const safeIdx = idx === -1 ? 0 : idx;
              nextNode =
                direction === 'next'
                  ? flat[(safeIdx + 1) % flat.length]
                  : flat[(safeIdx - 1 + flat.length) % flat.length];
            } else {
              const cur = proj.nodes.find((n) => n.id === selectedNodeId);
              if (!cur) {
                nextNode = flat[0] ?? null;
              } else {
                const colIdx = columns.indexOf(cur.data.status);
                const colCards = byCol.get(cur.data.status) ?? [];
                const rowIdx = Math.max(0, colCards.findIndex((n) => n.id === cur.id));
                if (direction === 'up') {
                  nextNode = colCards[Math.max(0, rowIdx - 1)] ?? cur;
                } else if (direction === 'down') {
                  nextNode = colCards[Math.min(colCards.length - 1, rowIdx + 1)] ?? cur;
                } else {
                  const step = direction === 'right' ? 1 : -1;
                  for (let c = colIdx + step; c >= 0 && c < columns.length; c += step) {
                    const targetCol = byCol.get(columns[c]) ?? [];
                    if (targetCol.length > 0) {
                      nextNode = targetCol[Math.min(rowIdx, targetCol.length - 1)];
                      break;
                    }
                  }
                }
              }
            }

            if (!nextNode) return null;
            get().setSelectedNodeId(nextNode.id, inspectorOpen);
            get().requestPanToSelected();
            return nextNode.id;
          }

          // Diagram View: spatial + interleaved workflow navigation across BOTH cards AND edges
          const nodeMap = new Map(proj.nodes.map((n) => [n.id, n]));
          const routeMap =
            proj.edges.length > 0 ? computeSmartEdgeRoutes(proj.nodes, proj.edges) : new Map();

          type NavCandidate =
            | { kind: 'node'; id: string; cx: number; cy: number }
            | {
                kind: 'edge';
                id: string;
                cx: number;
                cy: number;
                source: string;
                target: string;
              };

          const nodeItems: Extract<NavCandidate, { kind: 'node' }>[] = [...proj.nodes]
            .sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y)
            .map((n) => ({
              kind: 'node',
              id: n.id,
              cx: n.position.x + getNodeWidth(n) / 2,
              cy: n.position.y + getNodeHeight(n) / 2,
            }));

          const edgeItems: Extract<NavCandidate, { kind: 'edge' }>[] = [];
          for (const e of proj.edges) {
            const src = nodeMap.get(e.source);
            const tgt = nodeMap.get(e.target);
            if (!src || !tgt) continue;
            const routed = routeMap.get(e.id);
            const cx = routed
              ? routed.labelX
              : (src.position.x + getNodeWidth(src) / 2 + tgt.position.x + getNodeWidth(tgt) / 2) / 2;
            const cy = routed
              ? routed.labelY
              : (src.position.y + getNodeHeight(src) / 2 + tgt.position.y + getNodeHeight(tgt) / 2) / 2;
            edgeItems.push({
              kind: 'edge',
              id: e.id,
              cx,
              cy,
              source: e.source,
              target: e.target,
            });
          }

          let nextChoice: NavCandidate | null = null;

          if (direction === 'prev' || direction === 'next') {
            const ordered: NavCandidate[] = [];
            const visitedEdgeIds = new Set<string>();
            for (const nItem of nodeItems) {
              ordered.push(nItem);
              const outgoing = edgeItems
                .filter((ei) => ei.source === nItem.id && !visitedEdgeIds.has(ei.id))
                .sort((a, b) => a.cy - b.cy || a.cx - b.cx);
              for (const ei of outgoing) {
                visitedEdgeIds.add(ei.id);
                ordered.push(ei);
              }
            }
            for (const ei of edgeItems) {
              if (!visitedEdgeIds.has(ei.id)) ordered.push(ei);
            }

            if (ordered.length > 0) {
              const curIdx = selectedNodeId
                ? ordered.findIndex((c) => c.kind === 'node' && c.id === selectedNodeId)
                : selectedEdgeId
                ? ordered.findIndex((c) => c.kind === 'edge' && c.id === selectedEdgeId)
                : -1;
              if (curIdx === -1) {
                nextChoice = ordered[0];
              } else {
                nextChoice =
                  direction === 'next'
                    ? ordered[(curIdx + 1) % ordered.length]
                    : ordered[(curIdx - 1 + ordered.length) % ordered.length];
              }
            }
          } else {
            const curItem = selectedNodeId
              ? nodeItems.find((n) => n.id === selectedNodeId) ?? null
              : selectedEdgeId
              ? edgeItems.find((e) => e.id === selectedEdgeId) ?? null
              : null;

            if (!curItem) {
              nextChoice = nodeItems[0] ?? edgeItems[0] ?? null;
            } else {
              const candidates: NavCandidate[] = [...nodeItems, ...edgeItems];
              let bestScore = Infinity;

              for (const cand of candidates) {
                if (cand.kind === curItem.kind && cand.id === curItem.id) continue;
                const dx = cand.cx - curItem.cx;
                const dy = cand.cy - curItem.cy;

                if (direction === 'left' && dx >= -10) continue;
                if (direction === 'right' && dx <= 10) continue;
                if (direction === 'up' && dy >= -10) continue;
                if (direction === 'down' && dy <= 10) continue;

                let score =
                  direction === 'left' || direction === 'right'
                    ? Math.abs(dx) + Math.abs(dy) * 2.2
                    : Math.abs(dy) + Math.abs(dx) * 2.2;

                // Topological affinity: cleanly step Card -> incident Edge -> connected Card
                if (
                  curItem.kind === 'node' &&
                  cand.kind === 'edge' &&
                  (cand.source === curItem.id || cand.target === curItem.id)
                ) {
                  score *= 0.84;
                } else if (
                  curItem.kind === 'edge' &&
                  cand.kind === 'node' &&
                  (cand.id === curItem.source || cand.id === curItem.target)
                ) {
                  score *= 0.72;
                }

                if (score < bestScore) {
                  bestScore = score;
                  nextChoice = cand;
                }
              }
            }
          }

          if (!nextChoice) return null;
          if (nextChoice.kind === 'node') {
            get().setSelectedNodeId(nextChoice.id, inspectorOpen);
          } else {
            get().setSelectedEdgeId(nextChoice.id, inspectorOpen);
          }
          get().requestPanToSelected();
          return nextChoice.id;
        },

        resolveNodeDragOverlaps: (movedIds) => {
          if (!getPerms().allowDragAndDrop) return 0;
          const { projects, activeProjectId, preventOverlap, snapToGrid } = get();
          if (movedIds.length === 0) return 0;
          const proj = projects.find((p) => p.id === activeProjectId);
          if (!proj) return 0;

          const grid = snapToGrid ? 16 : undefined;
          const movedSet = new Set(movedIds);

          if (!preventOverlap) {
            let adjusted = 0;
            const nextNodes = proj.nodes.map((n) => {
              if (!movedSet.has(n.id)) return n;
              const bounds = computeNodeMovementBounds(n, proj.nodes, proj.edges, movedSet, 24);
              const { position, clamped } = clampPositionToBounds(n.position, bounds, grid);
              if (!clamped) return n;
              adjusted += 1;
              return { ...n, position };
            });
            if (adjusted === 0) return 0;
            updateActiveProject((p) => ({
              ...p,
              nodes: nextNodes,
            }));
            return adjusted;
          }

          const { nodes, adjustedCount } = resolveMovedNodesOverlap(
            proj.nodes,
            movedSet,
            24,
            grid,
            proj.edges
          );
          if (adjustedCount === 0) return 0;

          updateActiveProject((p) => ({
            ...p,
            nodes,
          }));
          return adjustedCount;
        },

        resolveNodeResizeOverlaps: (resizedNodeId) => {
          if (!getPerms().allowEditCards) {
            return { outcome: 'none', movedNodeIds: [] };
          }
          const { projects, activeProjectId, preventOverlap, snapToGrid } = get();
          if (!preventOverlap) {
            return { outcome: 'none', movedNodeIds: [] };
          }
          const proj = projects.find((p) => p.id === activeProjectId);
          if (!proj || proj.nodes.length < 2) {
            return { outcome: 'none', movedNodeIds: [] };
          }

          const grid = snapToGrid ? 16 : undefined;
          const result = resolveNodeResizeOverlap(proj.nodes, resizedNodeId, 24, grid);
          if (result.outcome === 'none' || result.movedNodeIds.length === 0) {
            return { outcome: 'none', movedNodeIds: [] };
          }

          updateActiveProject((p) => ({
            ...p,
            nodes: result.nodes,
          }));
          return { outcome: result.outcome, movedNodeIds: result.movedNodeIds };
        },

        fixAllOverlaps: () => {
          if (!getPerms().allowEditCards) return 0;
          const { projects, activeProjectId, snapToGrid } = get();
          const proj = projects.find((p) => p.id === activeProjectId);
          if (!proj || proj.nodes.length < 2) return 0;

          const grid = snapToGrid ? 16 : undefined;
          const { nodes, adjustedCount } = resolveAllOverlaps(proj.nodes, 24, grid);
          if (adjustedCount === 0) return 0;

          lastTextEdit = null;
          pushHistory();

          updateActiveProject((p) => ({
            ...p,
            nodes,
          }));
          return adjustedCount;
        },

        separateOverlapsForDisplay: () => {
          const { projects, activeProjectId, snapToGrid } = get();
          const proj = projects.find((p) => p.id === activeProjectId);
          if (!proj || proj.nodes.length < 2) return 0;

          const grid = snapToGrid ? 16 : undefined;
          const { nodes, adjustedCount } = resolveAllOverlaps(proj.nodes, 24, grid);
          if (adjustedCount === 0) return 0;

          updateActiveProject(
            (p) => ({
              ...p,
              nodes,
            }),
            { touchTimestamp: false }
          );
          return adjustedCount;
        },

        onNodesChange: (changes) => {
          const perms = getPerms();
          const allowedChanges = changes.filter((c) => {
            if (c.type === 'remove' && !perms.allowEditCards) return false;
            if (c.type === 'position' && !perms.allowDragAndDrop) return false;
            if (c.type === 'select' && c.selected && !perms.allowInspectDetails && !perms.allowEditCards) {
              return false;
            }
            return true;
          });
          if (allowedChanges.length === 0) return;

          const removedIds = allowedChanges
            .filter((c) => c.type === 'remove')
            .map((c) => c.id);

          if (removedIds.length > 0) {
            lastTextEdit = null;
            pushHistory();
          }

          const hasMeaningfulChange = allowedChanges.some(
            (c) => c.type === 'remove' || (c.type === 'position' && !c.dragging)
          );
          const removedSet = new Set(removedIds);
          const movingChanges = allowedChanges.filter(
            (c): c is Extract<NodeChange<WorkflowNode>, { type: 'position' }> =>
              c.type === 'position' && Boolean(c.position)
          );
          const movingIds = new Set(movingChanges.map((c) => c.id));
          const isActiveDragMove = movingChanges.some((c) => Boolean(c.dragging));
          const grid = get().snapToGrid ? 16 : undefined;
          const preventOverlap = get().preventOverlap;
          const nextBoundedIds: string[] = [];
          const nextBlockedIds = new Set<string>();

          updateActiveProject(
            (proj) => {
              let constrainedChanges = allowedChanges;
              if (movingIds.size > 0) {
                const nodeMap = new Map(proj.nodes.map((n) => [n.id, n]));
                const stationaryNodes = proj.nodes.filter((n) => !movingIds.has(n.id));
                const stationaryBoxes = stationaryNodes.map((n) => getNodeBox(n));

                constrainedChanges = allowedChanges.map((change) => {
                  if (change.type !== 'position' || !change.position) return change;
                  const node = nodeMap.get(change.id);
                  if (!node) return change;

                  const bounds =
                    proj.edges.length > 0
                      ? computeNodeMovementBounds(node, proj.nodes, proj.edges, movingIds, 24)
                      : undefined;

                  let targetPos = change.position;
                  let positionChanged = false;

                  if (bounds) {
                    const { position, clamped } = clampPositionToBounds(
                      targetPos,
                      bounds,
                      grid
                    );
                    if (clamped) {
                      nextBoundedIds.push(change.id);
                      targetPos = position;
                      positionChanged = true;
                    }
                  }

                  if (preventOverlap && change.dragging && stationaryBoxes.length > 0) {
                    const w = getNodeWidth(node);
                    const h = getNodeHeight(node);
                    const candBox = { id: node.id, x: targetPos.x, y: targetPos.y, w, h };
                    const hitting = stationaryBoxes.filter((obs) =>
                      boxesOverlap(candBox, obs, 24)
                    );
                    if (hitting.length > 0) {
                      nextBlockedIds.add(change.id);
                      hitting.forEach((b) => nextBlockedIds.add(b.id));
                      const safePos = findNonOverlappingPosition(
                        targetPos,
                        w,
                        h,
                        stationaryNodes,
                        24,
                        grid,
                        bounds
                      );
                      if (
                        Math.abs(safePos.x - targetPos.x) > 0.5 ||
                        Math.abs(safePos.y - targetPos.y) > 0.5
                      ) {
                        targetPos = safePos;
                        positionChanged = true;
                      }
                    }
                  }

                  return positionChanged ? { ...change, position: targetPos } : change;
                });
              }

              return {
                ...proj,
                nodes: applyNodeChanges(constrainedChanges, proj.nodes),
                edges:
                  removedSet.size > 0
                    ? proj.edges.filter(
                        (e) => !removedSet.has(e.source) && !removedSet.has(e.target)
                      )
                    : proj.edges,
              };
            },
            { touchTimestamp: hasMeaningfulChange }
          );

          if (movingChanges.length > 0) {
            if (!isActiveDragMove) {
              if (get().dragBoundedIds.length > 0 || get().dragBlockedIds.length > 0) {
                set({ dragBoundedIds: [], dragBlockedIds: [] });
              }
            } else {
              const blockedArr = Array.from(nextBlockedIds);
              const cur = get();
              const boundedChanged =
                cur.dragBoundedIds.length !== nextBoundedIds.length ||
                cur.dragBoundedIds.some((id, idx) => nextBoundedIds[idx] !== id);
              const blockedChanged =
                cur.dragBlockedIds.length !== blockedArr.length ||
                cur.dragBlockedIds.some((id, idx) => blockedArr[idx] !== id);
              if (boundedChanged || blockedChanged) {
                set({
                  dragBoundedIds: nextBoundedIds,
                  dragBlockedIds: blockedArr,
                });
              }
            }
          }

          if (removedSet.size > 0) {
            const { selectedNodeId, selectedEdgeId, activeProjectId, projects } = get();
            const currentProj = projects.find((p) => p.id === activeProjectId);
            const updates: Partial<WorkflowState> = {};
            if (selectedNodeId && removedSet.has(selectedNodeId)) {
              updates.selectedNodeId = null;
              updates.inspectorOpen = false;
            }
            if (
              selectedEdgeId &&
              currentProj &&
              !currentProj.edges.some((e) => e.id === selectedEdgeId)
            ) {
              updates.selectedEdgeId = null;
              updates.inspectorOpen = false;
            }
            if (Object.keys(updates).length > 0) {
              set(updates);
            }
          } else if (allowedChanges.some((c) => c.type === 'select')) {
            const currentProj = get().projects.find((p) => p.id === get().activeProjectId);
            const selectedNodes = currentProj?.nodes.filter((n) => n.selected) ?? [];
            if (selectedNodes.length > 1) {
              set({ selectedNodeId: null, selectedEdgeId: null, inspectorOpen: false });
            } else if (selectedNodes.length === 1 && get().selectedNodeId !== selectedNodes[0].id) {
              set({ selectedNodeId: selectedNodes[0].id, selectedEdgeId: null });
            } else if (selectedNodes.length === 0 && get().selectedNodeId !== null) {
              set({ selectedNodeId: null, inspectorOpen: false });
            }
          }
        },

        onEdgesChange: (changes) => {
          const perms = getPerms();
          const allowedChanges = changes.filter((c) => {
            if (c.type === 'remove' && !perms.allowEditCards) return false;
            if (c.type === 'select' && c.selected && !perms.allowInspectDetails && !perms.allowEditCards) {
              return false;
            }
            return true;
          });
          if (allowedChanges.length === 0) return;

          const removedIds = allowedChanges
            .filter((c) => c.type === 'remove')
            .map((c) => c.id);

          if (removedIds.length > 0) {
            lastTextEdit = null;
            pushHistory();
          }

          const removedSet = new Set(removedIds);

          updateActiveProject(
            (proj) => ({
              ...proj,
              edges: applyEdgeChanges(allowedChanges, proj.edges),
            }),
            { touchTimestamp: removedIds.length > 0 }
          );

          if (removedSet.size > 0) {
            const { selectedEdgeId } = get();
            if (selectedEdgeId && removedSet.has(selectedEdgeId)) {
              set({ selectedEdgeId: null, inspectorOpen: false });
            }
          } else if (allowedChanges.some((c) => c.type === 'select')) {
            const currentProj = get().projects.find((p) => p.id === get().activeProjectId);
            const selectedEdges = currentProj?.edges.filter((e) => e.selected) ?? [];
            const selectedNodes = currentProj?.nodes.filter((n) => n.selected) ?? [];
            if (selectedEdges.length === 1 && selectedNodes.length === 0) {
              if (get().selectedEdgeId !== selectedEdges[0].id || get().selectedNodeId !== null) {
                set({ selectedEdgeId: selectedEdges[0].id, selectedNodeId: null });
              }
            } else if (
              get().selectedEdgeId !== null &&
              (selectedEdges.length !== 1 || selectedNodes.length > 0)
            ) {
              set({
                selectedEdgeId: null,
                ...(selectedNodes.length !== 1 ? { inspectorOpen: false } : {}),
              });
            }
          }
        },

        onConnect: (connection) => {
          if (!getPerms().allowEditCards) return;
          if (!connection.source || !connection.target) return;
          if (connection.source === connection.target) {
            get().addToast({ message: 'Cannot connect a card to itself.', type: 'info' });
            return;
          }

          const proj = get().projects.find((p) => p.id === get().activeProjectId);
          if (!proj) return;

          const connSourceHandle = connection.sourceHandle || 'right';
          const connTargetHandle = connection.targetHandle || 'left';
          if (
            !isValidDirectionalConnection(
              connection.source,
              connection.target,
              connSourceHandle,
              connTargetHandle
            )
          ) {
            get().addToast({
              message: 'Connect opposite points: Bottom→Top, Top→Bottom, Left→Right, Right→Left.',
              type: 'info',
            });
            return;
          }
          const duplicate = proj.edges.some(
            (e) =>
              e.source === connection.source &&
              e.target === connection.target &&
              (e.sourceHandle || 'right') === connSourceHandle &&
              (e.targetHandle || 'left') === connTargetHandle
          );
          if (duplicate) {
            get().addToast({ message: 'This connection already exists.', type: 'info' });
            return;
          }

          lastTextEdit = null;
          pushHistory();

          updateActiveProject((p) => ({
            ...p,
            edges: addEdge(
              {
                ...connection,
                sourceHandle: connSourceHandle,
                targetHandle: connTargetHandle,
                id: uid('edge'),
                type: 'smoothstep',
                animated: true,
                markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18 },
                style: { strokeWidth: 2 },
              },
              p.edges
            ),
          }));
        },

        onReconnect: (oldEdge, newConnection) => {
          if (!getPerms().allowEditCards) return false;
          if (!newConnection.source || !newConnection.target) return false;
          if (newConnection.source === newConnection.target) {
            get().addToast({ message: 'Cannot connect a card to itself.', type: 'info' });
            return false;
          }

          const proj = get().projects.find((p) => p.id === get().activeProjectId);
          if (!proj) return false;

          const existingEdge = proj.edges.find((e) => e.id === oldEdge.id);
          if (!existingEdge) return false;

          const nextSourceHandle = newConnection.sourceHandle || 'right';
          const nextTargetHandle = newConnection.targetHandle || 'left';
          if (
            !isValidDirectionalConnection(
              newConnection.source,
              newConnection.target,
              nextSourceHandle,
              nextTargetHandle
            )
          ) {
            get().addToast({
              message: 'Connect opposite points: Bottom→Top, Top→Bottom, Left→Right, Right→Left.',
              type: 'info',
            });
            return false;
          }
          const prevSourceHandle = existingEdge.sourceHandle || 'right';
          const prevTargetHandle = existingEdge.targetHandle || 'left';

          if (
            existingEdge.source === newConnection.source &&
            existingEdge.target === newConnection.target &&
            prevSourceHandle === nextSourceHandle &&
            prevTargetHandle === nextTargetHandle
          ) {
            return false;
          }

          const duplicate = proj.edges.some(
            (e) =>
              e.id !== existingEdge.id &&
              e.source === newConnection.source &&
              e.target === newConnection.target &&
              (e.sourceHandle || 'right') === nextSourceHandle &&
              (e.targetHandle || 'left') === nextTargetHandle
          );
          if (duplicate) {
            get().addToast({ message: 'This connection already exists.', type: 'info' });
            return false;
          }

          lastTextEdit = null;
          pushHistory();

          updateActiveProject((p) => ({
            ...p,
            edges: p.edges.map((e) =>
              e.id === existingEdge.id
                ? {
                    ...e,
                    source: newConnection.source!,
                    target: newConnection.target!,
                    sourceHandle: nextSourceHandle,
                    targetHandle: nextTargetHandle,
                  }
                : e
            ),
          }));
          return true;
        },

        connectNodes: (sourceId, targetId, label) => {
          if (!getPerms().allowEditCards) return false;
          if (!sourceId || !targetId || sourceId === targetId) return false;
          const { projects, activeProjectId, layoutDirection } = get();
          const proj = projects.find((p) => p.id === activeProjectId);
          if (!proj) return false;

          const srcNode = proj.nodes.find((n) => n.id === sourceId);
          const tgtNode = proj.nodes.find((n) => n.id === targetId);
          if (!srcNode || !tgtNode) return false;

          const srcBox = getNodeBox(srcNode);
          const tgtBox = getNodeBox(tgtNode);
          const handleAnchor = (box: ReturnType<typeof getNodeBox>, side: 'left' | 'right' | 'top' | 'bottom') => {
            if (side === 'right') return { x: box.x + box.w, y: box.y + box.h / 2 };
            if (side === 'left') return { x: box.x, y: box.y + box.h / 2 };
            if (side === 'bottom') return { x: box.x + box.w / 2, y: box.y + box.h };
            return { x: box.x + box.w / 2, y: box.y };
          };
          const pairs: Array<{
            src: 'left' | 'right' | 'top' | 'bottom';
            tgt: 'left' | 'right' | 'top' | 'bottom';
          }> =
            layoutDirection === 'LR'
              ? [
                  { src: 'right', tgt: 'left' },
                  { src: 'bottom', tgt: 'top' },
                  { src: 'top', tgt: 'bottom' },
                  { src: 'left', tgt: 'right' },
                ]
              : [
                  { src: 'bottom', tgt: 'top' },
                  { src: 'right', tgt: 'left' },
                  { src: 'left', tgt: 'right' },
                  { src: 'top', tgt: 'bottom' },
                ];

          let sourceHandle = pairs[0].src;
          let targetHandle = pairs[0].tgt;
          let bestDist = Infinity;
          for (const pair of pairs) {
            const pA = handleAnchor(srcBox, pair.src);
            const pB = handleAnchor(tgtBox, pair.tgt);
            const d = Math.hypot(pB.x - pA.x, pB.y - pA.y);
            if (d < bestDist - 1) {
              bestDist = d;
              sourceHandle = pair.src;
              targetHandle = pair.tgt;
            }
          }

          const duplicate = proj.edges.some(
            (e) =>
              e.source === sourceId &&
              e.target === targetId &&
              (e.sourceHandle || 'right') === sourceHandle &&
              (e.targetHandle || 'left') === targetHandle
          );
          if (duplicate) {
            get().addToast({ message: 'This connection already exists.', type: 'info' });
            return false;
          }

          lastTextEdit = null;
          pushHistory();

          const newEdge: WorkflowEdge = {
            id: uid('edge'),
            source: sourceId,
            target: targetId,
            sourceHandle,
            targetHandle,
            ...(label?.trim() ? { label: label.trim() } : {}),
            type: 'smoothstep',
            animated: true,
            markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18 },
            style: { strokeWidth: 2 },
          };

          updateActiveProject((p) => ({
            ...p,
            edges: [...p.edges, newEdge],
          }));
          return true;
        },

        openCreateCardModal: (req) => {
          if (!getPerms().allowEditCards) return;
          set({ createCardModal: req ?? {} });
        },
        closeCreateCardModal: () => set({ createCardModal: null }),

        addCard: (options) => {
          if (!getPerms().allowEditCards) return '';
          const cardType: CardType = options?.cardType ?? 'task';
          const { projects, activeProjectId, preventOverlap, snapToGrid } = get();
          const proj = projects.find((p) => p.id === activeProjectId);
          if (!proj) return '';

          lastTextEdit = null;
          pushHistory();

          const count = proj.nodes.length;
          const newId = uid('node');

          const rawPos = options?.position ?? {
            x: 100 + (count % 4) * 320,
            y: 100 + Math.floor(count / 4) * 240,
          };

          const cardData = getDefaultCardData(cardType, {
            ...options?.initialData,
            ...(options?.title !== undefined ? { title: options.title } : {}),
            ...(options?.status !== undefined ? { status: options.status } : {}),
            ...(options?.color !== undefined ? { color: options.color } : {}),
          });

          const newNode: WorkflowNode = {
            id: newId,
            type: 'workflowCard',
            selected: true,
            position: rawPos,
            data: cardData,
          };

          const safePos =
            preventOverlap && proj
              ? findNonOverlappingPosition(
                  rawPos,
                  getNodeWidth(newNode),
                  getNodeHeight(newNode),
                  proj.nodes,
                  24,
                  snapToGrid ? 16 : undefined
                )
              : rawPos;
          newNode.position = safePos;

          updateActiveProject((p) => ({
            ...p,
            nodes: [...p.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)), newNode],
            edges: p.edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
          }));

          set({ selectedNodeId: newId, selectedEdgeId: null, lastCreatedCardType: cardType });
          return newId;
        },

        addConnectedCard: (sourceNodeId, cardType = 'task', initialData) => {
          if (!getPerms().allowEditCards) return '';
          const { projects, activeProjectId, layoutDirection, preventOverlap, snapToGrid } = get();
          const proj = projects.find((p) => p.id === activeProjectId);
          const sourceNode = proj?.nodes.find((n) => n.id === sourceNodeId);
          if (!proj || !sourceNode) {
            return get().addCard({ cardType, initialData });
          }

          lastTextEdit = null;
          pushHistory();

          const candidate =
            layoutDirection === 'LR'
              ? { x: sourceNode.position.x + 350, y: sourceNode.position.y }
              : { x: sourceNode.position.x, y: sourceNode.position.y + 260 };

          const directionalBounds =
            layoutDirection === 'LR'
              ? {
                  minX: sourceNode.position.x + getNodeWidth(sourceNode) + 24,
                  maxX: Infinity,
                  minY: -Infinity,
                  maxY: Infinity,
                }
              : {
                  minX: -Infinity,
                  maxX: Infinity,
                  minY: sourceNode.position.y + getNodeHeight(sourceNode) + 24,
                  maxY: Infinity,
                };

          const newId = uid('node');
          const newNode: WorkflowNode = {
            id: newId,
            type: 'workflowCard',
            selected: true,
            position: candidate,
            data: getDefaultCardData(cardType, initialData),
          };

          const safePos = preventOverlap
            ? findNonOverlappingPosition(
                candidate,
                getNodeWidth(newNode),
                getNodeHeight(newNode),
                proj.nodes,
                24,
                snapToGrid ? 16 : undefined,
                directionalBounds
              )
            : candidate;
          newNode.position = safePos;

          const newEdge: WorkflowEdge = {
            id: uid('edge'),
            source: sourceNodeId,
            target: newId,
            sourceHandle: layoutDirection === 'LR' ? 'right' : 'bottom',
            targetHandle: layoutDirection === 'LR' ? 'left' : 'top',
            type: 'smoothstep',
            animated: true,
            markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18 },
            style: { strokeWidth: 2 },
          };

          updateActiveProject((p) => ({
            ...p,
            nodes: [...p.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)), newNode],
            edges: [...p.edges.map((e) => (e.selected ? { ...e, selected: false } : e)), newEdge],
          }));

          set({ selectedNodeId: newId, selectedEdgeId: null, lastCreatedCardType: cardType });
          return newId;
        },

        updateCardData: (nodeId, patch) => {
          clearHoverDeselectTimer();
          const perms = getPerms();
          const keys = Object.keys(patch);
          if (keys.length === 0) return;
          if (!perms.allowEditCards) {
            const interactiveAllowed =
              perms.allowInteractiveCheck &&
              keys.every((k) => k === 'status' || k === 'decisionOutcome');
            if (!interactiveAllowed) return;
          }
          const { activeProjectId } = get();
          const isSingleTextEdit = keys.length === 1 && TEXT_EDIT_FIELDS.has(keys[0]);

          if (isSingleTextEdit) {
            const now = Date.now();
            const fieldKey = keys[0];
            const isSameBurst =
              lastTextEdit &&
              lastTextEdit.projectId === activeProjectId &&
              lastTextEdit.targetId === nodeId &&
              lastTextEdit.fieldKey === fieldKey &&
              now - lastTextEdit.timestamp < TEXT_COALESCE_MS;

            if (!isSameBurst) {
              pushHistory();
            }
            lastTextEdit = {
              projectId: activeProjectId,
              targetId: nodeId,
              fieldKey,
              timestamp: now,
            };
          } else {
            lastTextEdit = null;
            pushHistory();
          }

          updateActiveProject((proj) => ({
            ...proj,
            nodes: proj.nodes.map((n) => {
              if (n.id !== nodeId) return n;
              let nextData: WorkflowCardData = { ...n.data, ...patch };
              if (patch.cardType && patch.cardType !== n.data.cardType) {
                const oldDefaultColor = getCardTemplate(n.data.cardType).defaultColor;
                const newTpl = getCardTemplate(patch.cardType);
                if (!patch.color && n.data.color === oldDefaultColor) {
                  nextData.color = newTpl.defaultColor;
                }
                const typeDefaults = getTypeSpecificDefaults(patch.cardType);
                if (
                  patch.cardType === 'decision' &&
                  (!nextData.decisionOptions || nextData.decisionOptions.length === 0)
                ) {
                  nextData.decisionOptions = [...(typeDefaults.decisionOptions ?? ['Approve', 'Revise'])];
                }
                if (patch.cardType === 'decision' && !nextData.decisionImpact) {
                  nextData.decisionImpact = 'medium';
                }
                if (patch.cardType === 'research' && !nextData.confidence) {
                  nextData.confidence = 'medium';
                }
                if (patch.cardType === 'organize' && !nextData.hubCategory) {
                  nextData.hubCategory = 'Resources';
                }
                if (patch.cardType === 'note' && !nextData.noteTone) {
                  nextData.noteTone = 'info';
                }
              }
              return { ...n, data: nextData };
            }),
          }));
        },

        nudgeCard: (nodeId, dx, dy) => {
          clearHoverDeselectTimer();
          if (!getPerms().allowDragAndDrop) return;
          if (dx === 0 && dy === 0) return;
          const { projects, activeProjectId, snapToGrid, preventOverlap } = get();
          const proj = projects.find((p) => p.id === activeProjectId);
          if (!proj) return;
          const node = proj.nodes.find((n) => n.id === nodeId);
          if (!node) return;

          const grid = snapToGrid ? 16 : undefined;
          const movedSet = new Set([nodeId]);
          const rawDesired = { x: node.position.x + dx, y: node.position.y + dy };
          const bounds =
            proj.edges.length > 0
              ? computeNodeMovementBounds(node, proj.nodes, proj.edges, movedSet, 24)
              : undefined;
          const desired = bounds
            ? clampPositionToBounds(rawDesired, bounds, grid).position
            : rawDesired;

          let nextNodes = proj.nodes.map((n) =>
            n.id === nodeId ? { ...n, position: desired } : n
          );
          if (preventOverlap) {
            nextNodes = resolveMovedNodesOverlap(
              nextNodes,
              movedSet,
              24,
              grid,
              proj.edges
            ).nodes;
          }

          const updatedNode = nextNodes.find((n) => n.id === nodeId);
          if (
            !updatedNode ||
            (Math.abs(updatedNode.position.x - node.position.x) < 0.5 &&
              Math.abs(updatedNode.position.y - node.position.y) < 0.5)
          ) {
            return;
          }

          lastTextEdit = null;
          pushHistory();

          updateActiveProject((p) => ({
            ...p,
            nodes: nextNodes,
          }));
        },

        duplicateCard: (nodeId) => {
          if (!getPerms().allowEditCards) return null;
          const { projects, activeProjectId, preventOverlap, snapToGrid } = get();
          const proj = projects.find((p) => p.id === activeProjectId);
          const target = proj?.nodes.find((n) => n.id === nodeId);
          if (!proj || !target) return null;

          lastTextEdit = null;
          pushHistory();

          const rawPos = { x: target.position.x + 48, y: target.position.y + 48 };
          const safePos = preventOverlap
            ? findNonOverlappingPosition(
                rawPos,
                getNodeWidth(target),
                getNodeHeight(target),
                proj.nodes,
                24,
                snapToGrid ? 16 : undefined
              )
            : rawPos;

          const newId = uid('node');
          const clone: WorkflowNode = {
            ...target,
            id: newId,
            selected: true,
            position: safePos,
            data: {
              ...cloneCardData(target.data, uid),
              title: `${target.data.title} (Copy)`,
            },
          };

          updateActiveProject((p) => ({
            ...p,
            nodes: [...p.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)), clone],
            edges: p.edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
          }));
          set({ selectedNodeId: newId, selectedEdgeId: null });
          return newId;
        },

        cycleCardStatus: (nodeId) => {
          clearHoverDeselectTimer();
          const perms = getPerms();
          if (!perms.allowEditCards && !perms.allowInteractiveCheck) return;
          const proj = get().projects.find((p) => p.id === get().activeProjectId);
          const target = proj?.nodes.find((n) => n.id === nodeId);
          if (!target) return;
          const order: TaskStatus[] = ['todo', 'in_progress', 'review', 'done'];
          const next = order[(order.indexOf(target.data.status) + 1) % order.length];
          get().updateCardData(nodeId, { status: next });
        },

        copyCard: (nodeId) => {
          const proj = get().projects.find((p) => p.id === get().activeProjectId);
          const target = proj?.nodes.find((n) => n.id === nodeId);
          if (!target) return false;
          set({
            clipboardCard: {
              ...target,
              position: { ...target.position },
              data: cloneCardData(target.data),
            },
          });
          return true;
        },

        cutCard: (nodeId) => {
          if (!getPerms().allowEditCards) return false;
          const proj = get().projects.find((p) => p.id === get().activeProjectId);
          const target = proj?.nodes.find((n) => n.id === nodeId);
          if (!target) return false;
          get().copyCard(nodeId);
          get().deleteCard(nodeId);
          return true;
        },

        pasteCard: (position) => {
          if (!getPerms().allowEditCards) return null;
          const { clipboardCard, projects, activeProjectId, preventOverlap, snapToGrid } = get();
          const proj = projects.find((p) => p.id === activeProjectId);
          if (!clipboardCard || !proj) return null;

          lastTextEdit = null;
          pushHistory();

          const rawPos = position ?? {
            x: clipboardCard.position.x + 48,
            y: clipboardCard.position.y + 48,
          };
          const safePos = preventOverlap
            ? findNonOverlappingPosition(
                rawPos,
                getNodeWidth(clipboardCard),
                getNodeHeight(clipboardCard),
                proj.nodes,
                24,
                snapToGrid ? 16 : undefined
              )
            : rawPos;

          const newId = uid('node');
          const newNode: WorkflowNode = {
            ...clipboardCard,
            id: newId,
            selected: true,
            position: safePos,
            data: {
              ...cloneCardData(clipboardCard.data, uid),
              title: `${clipboardCard.data.title} (Copy)`,
            },
          };

          updateActiveProject((p) => ({
            ...p,
            nodes: [...p.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)), newNode],
            edges: p.edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
          }));
          set({ selectedNodeId: newId, selectedEdgeId: null });
          return newId;
        },

        selectAllNodes: () => {
          const perms = getPerms();
          if (!perms.allowInspectDetails && !perms.allowEditCards) return;
          updateActiveProject(
            (proj) => ({
              ...proj,
              nodes: proj.nodes.map((n) => (n.selected ? n : { ...n, selected: true })),
              edges: proj.edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
            }),
            { touchTimestamp: false }
          );
          const proj = get().projects.find((p) => p.id === get().activeProjectId);
          set({
            selectedNodeId: proj && proj.nodes.length === 1 ? proj.nodes[0].id : null,
            selectedEdgeId: null,
            inspectorOpen: false,
          });
        },

        alignSelectedNodes: (mode) => {
          if (!getPerms().allowEditCards) return;
          const proj = get().projects.find((p) => p.id === get().activeProjectId);
          if (!proj) return;
          const selected = proj.nodes.filter((n) => n.selected);
          if (selected.length < 2) return;

          lastTextEdit = null;
          pushHistory();

          const getW = getNodeWidth;
          const getH = getNodeHeight;

          let targetVal = 0;
          if (mode === 'left') {
            targetVal = Math.min(...selected.map((n) => n.position.x));
          } else if (mode === 'top') {
            targetVal = Math.min(...selected.map((n) => n.position.y));
          } else if (mode === 'centerX') {
            const centers = selected.map((n) => n.position.x + getW(n) / 2);
            targetVal = centers.reduce((a, b) => a + b, 0) / centers.length;
          } else {
            const centers = selected.map((n) => n.position.y + getH(n) / 2);
            targetVal = centers.reduce((a, b) => a + b, 0) / centers.length;
          }

          const selectedSet = new Set(selected.map((n) => n.id));
          updateActiveProject((p) => ({
            ...p,
            nodes: p.nodes.map((n) => {
              if (!selectedSet.has(n.id)) return n;
              if (mode === 'left') return { ...n, position: { ...n.position, x: Math.round(targetVal) } };
              if (mode === 'top') return { ...n, position: { ...n.position, y: Math.round(targetVal) } };
              if (mode === 'centerX') {
                return { ...n, position: { ...n.position, x: Math.round(targetVal - getW(n) / 2) } };
              }
              return { ...n, position: { ...n.position, y: Math.round(targetVal - getH(n) / 2) } };
            }),
          }));
        },

        distributeSelectedNodes: (axis) => {
          if (!getPerms().allowEditCards) return;
          const proj = get().projects.find((p) => p.id === get().activeProjectId);
          if (!proj) return;
          const selected = proj.nodes.filter((n) => n.selected);
          if (selected.length < 3) return;

          lastTextEdit = null;
          pushHistory();

          const sorted = [...selected].sort((a, b) =>
            axis === 'horizontal' ? a.position.x - b.position.x : a.position.y - b.position.y
          );
          const first = sorted[0].position[axis === 'horizontal' ? 'x' : 'y'];
          const last = sorted[sorted.length - 1].position[axis === 'horizontal' ? 'x' : 'y'];
          const step = (last - first) / (sorted.length - 1);

          const posMap = new Map<string, number>();
          sorted.forEach((n, idx) => posMap.set(n.id, Math.round(first + idx * step)));

          updateActiveProject((p) => ({
            ...p,
            nodes: p.nodes.map((n) => {
              if (!posMap.has(n.id)) return n;
              return {
                ...n,
                position:
                  axis === 'horizontal'
                    ? { ...n.position, x: posMap.get(n.id)! }
                    : { ...n.position, y: posMap.get(n.id)! },
              };
            }),
          }));
        },

        updateSelectedNodesStatus: (status) => {
          const perms = getPerms();
          if (!perms.allowEditCards && !perms.allowInteractiveCheck) return;
          const proj = get().projects.find((p) => p.id === get().activeProjectId);
          if (!proj) return;
          const selectedSet = new Set(proj.nodes.filter((n) => n.selected).map((n) => n.id));
          if (selectedSet.size === 0) return;

          lastTextEdit = null;
          pushHistory();

          updateActiveProject((p) => ({
            ...p,
            nodes: p.nodes.map((n) =>
              selectedSet.has(n.id) ? { ...n, data: { ...n.data, status } } : n
            ),
          }));
        },

        deleteSelectedNodes: () => {
          if (!getPerms().allowEditCards) return;
          const proj = get().projects.find((p) => p.id === get().activeProjectId);
          if (!proj) return;
          const selectedSet = new Set(proj.nodes.filter((n) => n.selected).map((n) => n.id));
          if (selectedSet.size === 0) return;

          lastTextEdit = null;
          pushHistory();

          updateActiveProject((p) => ({
            ...p,
            nodes: p.nodes.filter((n) => !selectedSet.has(n.id)),
            edges: p.edges.filter(
              (e) => !selectedSet.has(e.source) && !selectedSet.has(e.target)
            ),
          }));
          set({ selectedNodeId: null, selectedEdgeId: null, inspectorOpen: false });
        },

        reorderBoardColumns: (fromStatus, toStatus) => {
          if (!getPerms().allowDragAndDrop) return;
          if (fromStatus === toStatus) return;
          const defaultOrder: TaskStatus[] = ['todo', 'in_progress', 'review', 'done'];
          updateActiveProject((proj) => {
            const existing = proj.boardColumnOrder?.filter((s) => defaultOrder.includes(s)) ?? [];
            const base = [
              ...Array.from(new Set(existing)),
              ...defaultOrder.filter((s) => !existing.includes(s)),
            ];
            const fromIdx = base.indexOf(fromStatus);
            const toIdx = base.indexOf(toStatus);
            if (fromIdx === -1 || toIdx === -1) return proj;
            const nextOrder = [...base];
            const [moved] = nextOrder.splice(fromIdx, 1);
            nextOrder.splice(toIdx, 0, moved);
            return { ...proj, boardColumnOrder: nextOrder };
          });
        },

        moveBoardCard: (nodeId, targetStatus, targetIndex) => {
          if (!getPerms().allowDragAndDrop) return;
          const proj = get().projects.find((p) => p.id === get().activeProjectId);
          if (!proj) return;
          const card = proj.nodes.find((n) => n.id === nodeId);
          if (!card) return;

          // Check whether anything actually changed before pushing history
          const currentTargetCards = proj.nodes.filter((n) => n.data.status === targetStatus);
          if (card.data.status === targetStatus) {
            const currentIdx = currentTargetCards.findIndex((n) => n.id === nodeId);
            const remainingLen = Math.max(0, currentTargetCards.length - 1);
            const clamped = Math.max(0, Math.min(targetIndex, remainingLen));
            if (currentIdx === clamped) return;
          }

          lastTextEdit = null;
          pushHistory();

          updateActiveProject((p) => {
            const sourceCard = p.nodes.find((n) => n.id === nodeId);
            if (!sourceCard) return p;

            const updatedCard: WorkflowNode =
              sourceCard.data.status === targetStatus
                ? sourceCard
                : { ...sourceCard, data: { ...sourceCard.data, status: targetStatus } };

            const withoutCard = p.nodes.filter((n) => n.id !== nodeId);
            const otherStatusNodes = withoutCard.filter((n) => n.data.status !== targetStatus);
            const targetColNodes = withoutCard.filter((n) => n.data.status === targetStatus);
            const clampedIndex = Math.max(0, Math.min(targetIndex, targetColNodes.length));
            targetColNodes.splice(clampedIndex, 0, updatedCard);

            return {
              ...p,
              nodes: [...otherStatusNodes, ...targetColNodes],
            };
          });
        },

        deleteCard: (nodeId) => {
          if (!getPerms().allowEditCards) return;
          const proj = get().projects.find((p) => p.id === get().activeProjectId);
          if (!proj || !proj.nodes.some((n) => n.id === nodeId)) return;

          lastTextEdit = null;
          pushHistory();

          updateActiveProject((p) => ({
            ...p,
            nodes: p.nodes.filter((n) => n.id !== nodeId),
            edges: p.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
          }));

          const { selectedNodeId, selectedEdgeId, activeProjectId, projects } = get();
          const currentProj = projects.find((p) => p.id === activeProjectId);
          const updates: Partial<WorkflowState> = {};
          if (selectedNodeId === nodeId) {
            updates.selectedNodeId = null;
            updates.inspectorOpen = false;
          }
          if (
            selectedEdgeId &&
            currentProj &&
            !currentProj.edges.some((e) => e.id === selectedEdgeId)
          ) {
            updates.selectedEdgeId = null;
            updates.inspectorOpen = false;
          }
          if (Object.keys(updates).length > 0) {
            set(updates);
          }
        },

        updateEdge: (edgeId, patch) => {
          if (!getPerms().allowEditCards) return;
          const { activeProjectId } = get();
          const keys = Object.keys(patch);
          const isLabelOnly = keys.length === 1 && keys[0] === 'label';

          if (isLabelOnly) {
            const now = Date.now();
            const isSameBurst =
              lastTextEdit &&
              lastTextEdit.projectId === activeProjectId &&
              lastTextEdit.targetId === edgeId &&
              lastTextEdit.fieldKey === 'edge-label' &&
              now - lastTextEdit.timestamp < TEXT_COALESCE_MS;

            if (!isSameBurst) {
              pushHistory();
            }
            lastTextEdit = {
              projectId: activeProjectId,
              targetId: edgeId,
              fieldKey: 'edge-label',
              timestamp: now,
            };
          } else {
            lastTextEdit = null;
            pushHistory();
          }

          updateActiveProject((proj) => ({
            ...proj,
            edges: proj.edges.map((e) => {
              if (e.id !== edgeId) return e;

              const nextStyle: Record<string, unknown> = { ...(e.style ?? {}), strokeWidth: 2 };
              if (patch.color !== undefined) {
                if (patch.color) {
                  nextStyle.stroke = patch.color;
                } else {
                  delete nextStyle.stroke;
                }
              }
              if (patch.dashed !== undefined) {
                if (patch.dashed) {
                  nextStyle.strokeDasharray = '6 4';
                } else {
                  delete nextStyle.strokeDasharray;
                }
              }

              const activeStroke =
                typeof nextStyle.stroke === 'string' && nextStyle.stroke
                  ? nextStyle.stroke
                  : undefined;

              return {
                ...e,
                ...(patch.label !== undefined ? { label: patch.label || undefined } : {}),
                ...(patch.type !== undefined ? { type: patch.type } : {}),
                ...(patch.animated !== undefined ? { animated: patch.animated } : {}),
                style: nextStyle as WorkflowEdge['style'],
                markerEnd: {
                  type: MarkerType.ArrowClosed,
                  width: 18,
                  height: 18,
                  ...(activeStroke ? { color: activeStroke } : {}),
                },
              };
            }),
          }));
        },

        reverseEdge: (edgeId) => {
          if (!getPerms().allowEditCards) return false;
          const proj = get().projects.find((p) => p.id === get().activeProjectId);
          if (!proj) return false;
          const edge = proj.edges.find((e) => e.id === edgeId);
          if (!edge) return false;

          const nextSource = edge.target;
          const nextTarget = edge.source;
          const nextSourceHandle = edge.targetHandle || 'left';
          const nextTargetHandle = edge.sourceHandle || 'right';

          const duplicate = proj.edges.some(
            (e) =>
              e.id !== edgeId &&
              e.source === nextSource &&
              e.target === nextTarget &&
              (e.sourceHandle || 'right') === nextSourceHandle &&
              (e.targetHandle || 'left') === nextTargetHandle
          );
          if (duplicate) {
            get().addToast({
              message: 'A connection in the reverse direction already exists.',
              type: 'info',
            });
            return false;
          }

          lastTextEdit = null;
          pushHistory();

          updateActiveProject((p) => ({
            ...p,
            edges: p.edges.map((e) => {
              if (e.id !== edgeId) return e;
              return {
                ...e,
                source: nextSource,
                target: nextTarget,
                sourceHandle: nextSourceHandle,
                targetHandle: nextTargetHandle,
              };
            }),
          }));
          return true;
        },

        deleteEdge: (edgeId) => {
          if (!getPerms().allowEditCards) return;
          lastTextEdit = null;
          pushHistory();

          updateActiveProject((proj) => ({
            ...proj,
            edges: proj.edges.filter((e) => e.id !== edgeId),
          }));
          if (get().selectedEdgeId === edgeId) {
            set({ selectedEdgeId: null, inspectorOpen: false });
          }
        },

        autoLayout: (direction) => {
          if (!getPerms().allowEditCards) return;
          const dir = direction ?? get().layoutDirection;
          lastTextEdit = null;
          pushHistory();
          set({ layoutDirection: dir });

          updateActiveProject((proj) => {
            const laidOut = computeAutoLayout(proj.nodes, proj.edges, dir, get().expandAllCards);
            return {
              ...proj,
              nodes: laidOut.nodes,
              edges: laidOut.edges,
            };
          });
        },

        recordHistorySnapshot: (snapshot) => {
          const perms = getPerms();
          if (!perms.allowEditCards && !perms.allowDragAndDrop) return;
          lastTextEdit = null;
          pushHistory(snapshot);
        },

        undo: () => {
          const perms = getPerms();
          if (!perms.allowEditCards && !perms.allowInteractiveCheck && !perms.allowDragAndDrop) {
            return false;
          }
          lastTextEdit = null;
          const { activeProjectId, projects, history, selectedNodeId, selectedEdgeId } = get();
          const proj = projects.find((p) => p.id === activeProjectId);
          const entry = history[activeProjectId];
          if (!proj || !entry || entry.past.length === 0) return false;

          const prev = entry.past[entry.past.length - 1];
          const nextPast = entry.past.slice(0, -1);
          const currentSnap = cloneSnapshot(proj.nodes, proj.edges);
          const nextFuture = [...entry.future, currentSnap].slice(-MAX_HISTORY);

          const nextNodeSet = new Set(prev.nodes.map((n) => n.id));
          const nextEdgeSet = new Set(prev.edges.map((e) => e.id));
          const nextSelectedNodeId =
            selectedNodeId && nextNodeSet.has(selectedNodeId) ? selectedNodeId : null;
          const nextSelectedEdgeId =
            !nextSelectedNodeId && selectedEdgeId && nextEdgeSet.has(selectedEdgeId)
              ? selectedEdgeId
              : null;
          const normalizedNodes = prev.nodes.map((n) =>
            Boolean(n.selected) === (n.id === nextSelectedNodeId)
              ? n
              : { ...n, selected: n.id === nextSelectedNodeId }
          );
          const normalizedEdges = prev.edges.map((e) =>
            Boolean(e.selected) === (e.id === nextSelectedEdgeId)
              ? e
              : { ...e, selected: e.id === nextSelectedEdgeId }
          );

          set({
            projects: projects.map((p) =>
              p.id === activeProjectId
                ? {
                    ...p,
                    nodes: normalizedNodes,
                    edges: normalizedEdges,
                    updatedAt: new Date().toISOString(),
                  }
                : p
            ),
            history: {
              ...history,
              [activeProjectId]: { past: nextPast, future: nextFuture },
            },
            selectedNodeId: nextSelectedNodeId,
            selectedEdgeId: nextSelectedEdgeId,
            ...(!nextSelectedNodeId && !nextSelectedEdgeId ? { inspectorOpen: false } : {}),
          });
          return true;
        },

        redo: () => {
          const perms = getPerms();
          if (!perms.allowEditCards && !perms.allowInteractiveCheck && !perms.allowDragAndDrop) {
            return false;
          }
          lastTextEdit = null;
          const { activeProjectId, projects, history, selectedNodeId, selectedEdgeId } = get();
          const proj = projects.find((p) => p.id === activeProjectId);
          const entry = history[activeProjectId];
          if (!proj || !entry || entry.future.length === 0) return false;

          const next = entry.future[entry.future.length - 1];
          const nextFuture = entry.future.slice(0, -1);
          const currentSnap = cloneSnapshot(proj.nodes, proj.edges);
          const nextPast = [...entry.past, currentSnap].slice(-MAX_HISTORY);

          const nextNodeSet = new Set(next.nodes.map((n) => n.id));
          const nextEdgeSet = new Set(next.edges.map((e) => e.id));
          const nextSelectedNodeId =
            selectedNodeId && nextNodeSet.has(selectedNodeId) ? selectedNodeId : null;
          const nextSelectedEdgeId =
            !nextSelectedNodeId && selectedEdgeId && nextEdgeSet.has(selectedEdgeId)
              ? selectedEdgeId
              : null;
          const normalizedNodes = next.nodes.map((n) =>
            Boolean(n.selected) === (n.id === nextSelectedNodeId)
              ? n
              : { ...n, selected: n.id === nextSelectedNodeId }
          );
          const normalizedEdges = next.edges.map((e) =>
            Boolean(e.selected) === (e.id === nextSelectedEdgeId)
              ? e
              : { ...e, selected: e.id === nextSelectedEdgeId }
          );

          set({
            projects: projects.map((p) =>
              p.id === activeProjectId
                ? {
                    ...p,
                    nodes: normalizedNodes,
                    edges: normalizedEdges,
                    updatedAt: new Date().toISOString(),
                  }
                : p
            ),
            history: {
              ...history,
              [activeProjectId]: { past: nextPast, future: nextFuture },
            },
            selectedNodeId: nextSelectedNodeId,
            selectedEdgeId: nextSelectedEdgeId,
            ...(!nextSelectedNodeId && !nextSelectedEdgeId ? { inspectorOpen: false } : {}),
          });
          return true;
        },

        addSubtask: (nodeId, title) => {
          if (!getPerms().allowEditCards) return;
          const trimmed = title.trim();
          if (!trimmed) return;
          lastTextEdit = null;
          pushHistory();

          updateActiveProject((proj) => ({
            ...proj,
            nodes: proj.nodes.map((n) =>
              n.id === nodeId
                ? {
                    ...n,
                    data: {
                      ...n.data,
                      subtasks: [
                        ...n.data.subtasks,
                        { id: uid('sub'), title: trimmed, done: false },
                      ],
                    },
                  }
                : n
            ),
          }));
        },

        toggleSubtask: (nodeId, subtaskId) => {
          const perms = getPerms();
          if (!perms.allowEditCards && !perms.allowInteractiveCheck) return;
          lastTextEdit = null;
          pushHistory();

          updateActiveProject((proj) => ({
            ...proj,
            nodes: proj.nodes.map((n) =>
              n.id === nodeId
                ? {
                    ...n,
                    data: {
                      ...n.data,
                      subtasks: n.data.subtasks.map((s) =>
                        s.id === subtaskId ? { ...s, done: !s.done } : s
                      ),
                    },
                  }
                : n
            ),
          }));
        },

        deleteSubtask: (nodeId, subtaskId) => {
          if (!getPerms().allowEditCards) return;
          lastTextEdit = null;
          pushHistory();

          updateActiveProject((proj) => ({
            ...proj,
            nodes: proj.nodes.map((n) =>
              n.id === nodeId
                ? {
                    ...n,
                    data: {
                      ...n.data,
                      subtasks: n.data.subtasks.filter((s) => s.id !== subtaskId),
                    },
                  }
                : n
            ),
          }));
        },

        setViewMode: (mode) => {
          const perms = getPerms();
          if (perms.allowedViews !== 'both' && mode !== perms.allowedViews) return;
          set({ viewMode: mode });
        },
        setProjectViewport: (projectId, viewport) => {
          if (get().sharedSession) return;
          if (
            !projectId ||
            !Number.isFinite(viewport.x) ||
            !Number.isFinite(viewport.y) ||
            !Number.isFinite(viewport.zoom) ||
            viewport.zoom <= 0
          ) {
            return;
          }
          set((state) => {
            const prev = state.projectViewports[projectId];
            if (
              prev &&
              Math.abs(prev.x - viewport.x) < 0.01 &&
              Math.abs(prev.y - viewport.y) < 0.01 &&
              Math.abs(prev.zoom - viewport.zoom) < 0.0001
            ) {
              return state;
            }
            return {
              projectViewports: {
                ...state.projectViewports,
                [projectId]: { x: viewport.x, y: viewport.y, zoom: viewport.zoom },
              },
            };
          });
        },
        setBoardScrollLeft: (projectId, scrollLeft) => {
          if (get().sharedSession) return;
          if (!projectId || !Number.isFinite(scrollLeft) || scrollLeft < 0) return;
          set((state) => {
            if (state.boardScrollLeftByProject[projectId] === scrollLeft) return state;
            return {
              boardScrollLeftByProject: {
                ...state.boardScrollLeftByProject,
                [projectId]: scrollLeft,
              },
            };
          });
        },
        toggleDarkMode: () => {
          const perms = getPerms();
          if (perms.themeMode !== 'user') return;
          set((s) => ({ darkMode: !s.darkMode }));
        },
        toggleSnapToGrid: () => set((s) => ({ snapToGrid: !s.snapToGrid })),
        toggleShowMiniMap: () => {
          const { sharedSession } = get();
          if (sharedSession && !sharedSession.permissions.showMiniMap) return;
          set((s) => ({ showMiniMap: !s.showMiniMap }));
        },
        togglePreventOverlap: () => set((s) => ({ preventOverlap: !s.preventOverlap })),
        toggleExpandAllCards: () => {
          const s = get();
          if (s.sharedSession && !s.sharedSession.permissions.allowExpandedCards) return;
          set({
            expandAllCards: !s.expandAllCards,
            expandedCardIds: {},
          });
        },
        setExpandAllCards: (expanded) => {
          const s = get();
          if (s.sharedSession && !s.sharedSession.permissions.allowExpandedCards) return;
          set({
            expandAllCards: expanded,
            expandedCardIds: {},
          });
        },
        toggleCardExpanded: (nodeId) => {
          const s = get();
          if (s.sharedSession && !s.sharedSession.permissions.allowExpandedCards) return;
          const currentVal =
            typeof s.expandedCardIds[nodeId] === 'boolean'
              ? s.expandedCardIds[nodeId]
              : s.expandAllCards;
          const nextVal = !currentVal;
          const nextMap = { ...s.expandedCardIds };
          if (nextVal === s.expandAllCards) {
            delete nextMap[nodeId];
          } else {
            nextMap[nodeId] = nextVal;
          }
          set({ expandedCardIds: nextMap });
        },
        resetExpandedCards: () => set({ expandAllCards: false, expandedCardIds: {} }),
        toggleViewOnlyMode: () => {
          if (get().sharedSession) return;
          set((s) => ({
            viewOnlyMode: !s.viewOnlyMode,
            ...(!s.viewOnlyMode ? { createCardModal: null } : {}),
          }));
        },
        setViewOnlyMode: (viewOnlyMode) => {
          if (get().sharedSession) return;
          set({
            viewOnlyMode,
            ...(viewOnlyMode ? { createCardModal: null } : {}),
          });
        },
        toggleSidebarCollapsed: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
        setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
        setSearchQuery: (q) => set({ searchQuery: q }),
        setStatusFilter: (status) => set({ statusFilter: status }),
        setPriorityFilter: (priority) => set({ priorityFilter: priority }),
        setCardTypeFilter: (cardType) => set({ cardTypeFilter: cardType }),
        clearFilters: () =>
          set({
            searchQuery: '',
            statusFilter: 'all',
            priorityFilter: 'all',
            cardTypeFilter: 'all',
          }),

        addToast: (toast) => {
          const id = uid('toast');
          set((state) => {
            // Avoid stacking exact duplicate messages back-to-back
            const filtered = state.toasts.filter((t) => t.message !== toast.message);
            const next = [...filtered, { ...toast, id }];
            while (next.length > 3) {
              const evicted = next.shift();
              if (evicted) {
                const oldTimer = toastTimers.get(evicted.id);
                if (oldTimer) {
                  clearTimeout(oldTimer);
                  toastTimers.delete(evicted.id);
                }
              }
            }
            return { toasts: next };
          });
          const timer = setTimeout(() => {
            toastTimers.delete(id);
            get().dismissToast(id);
          }, 4200);
          toastTimers.set(id, timer);
        },

        dismissToast: (id) => {
          const existingTimer = toastTimers.get(id);
          if (existingTimer) {
            clearTimeout(existingTimer);
            toastTimers.delete(id);
          }
          set((state) => ({
            toasts: state.toasts.filter((t) => t.id !== id),
          }));
        },

        exportProjectJson: () => {
          if (!getPerms().allowDownloadJson) return null;
          const proj = get().projects.find((p) => p.id === get().activeProjectId);
          if (!proj) return null;
          return JSON.stringify(proj, null, 2);
        },

        importProjectJson: (jsonText) => {
          if (get().sharedSession) {
            return { ok: false, error: 'Exit shared view to import local projects.' };
          }
          try {
            const parsed = JSON.parse(jsonText) as unknown;
            const res = normalizeImportedProject(parsed, get().activeWorkspaceId, uid);
            if (!res.ok) {
              return { ok: false, error: res.error };
            }
            set((state) => ({
              projects: [...state.projects, res.project],
              activeProjectId: res.project.id,
              selectedNodeId: null,
              selectedEdgeId: null,
              inspectorOpen: false,
            }));
            return { ok: true, projectName: res.project.name };
          } catch {
            return { ok: false, error: 'Could not parse JSON file.' };
          }
        },

        resetDemoData: () => {
          if (get().sharedSession) return;
          lastTextEdit = null;
          set({
            workspaces: INITIAL_WORKSPACES,
            projects: INITIAL_PROJECTS,
            activeWorkspaceId: INITIAL_WORKSPACES[0].id,
            activeProjectId: INITIAL_PROJECTS[0].id,
            selectedNodeId: null,
            selectedEdgeId: null,
            inspectorOpen: false,
            searchQuery: '',
            statusFilter: 'all',
            priorityFilter: 'all',
            cardTypeFilter: 'all',
            projectViewports: {},
            boardScrollLeftByProject: {},
            history: {},
          });
        },

        enterSharedSession: (session) => {
          const current = get();
          if (!current.sharedSession) {
            flushPersistedWorkflowStorage();
          }
          const backup: SavedLocalBackup = current.savedLocalBackup ?? {
            workspaces: current.workspaces,
            projects: current.projects,
            activeWorkspaceId: current.activeWorkspaceId,
            activeProjectId: current.activeProjectId,
            viewMode: current.viewMode,
            darkMode: current.darkMode,
            language: current.language,
            showMiniMap: current.showMiniMap,
            expandAllCards: current.expandAllCards,
            expandedCardIds: current.expandedCardIds,
            selectedNodeId: current.selectedNodeId,
            selectedEdgeId: current.selectedEdgeId,
            history: current.history,
          };

          persistPausedForShare = true;
          lastTextEdit = null;

          const { permissions } = session;
          const nextViewMode = clampDefaultView(permissions.allowedViews, permissions.defaultView);
          const nextDarkMode =
            permissions.themeMode === 'dark'
              ? true
              : permissions.themeMode === 'light'
              ? false
              : backup.darkMode;
          const nextLanguage =
            permissions.languageMode === 'en' || permissions.languageMode === 'bn'
              ? permissions.languageMode
              : backup.language;

          const sharedWorkspace: Workspace = {
            id: 'ws-shared',
            name: session.meta.shareLabel?.trim() || 'Shared Project',
            icon: 'Globe',
            color: session.project.color || '#6366f1',
            description: 'Shared via link',
          };

          const sharedProject: Project = {
            ...session.project,
            workspaceId: sharedWorkspace.id,
          };

          set({
            workspaces: [sharedWorkspace],
            projects: [sharedProject],
            activeWorkspaceId: sharedWorkspace.id,
            activeProjectId: sharedProject.id,
            viewMode: nextViewMode,
            darkMode: nextDarkMode,
            language: nextLanguage,
            showMiniMap: permissions.showMiniMap,
            expandAllCards: Boolean(permissions.allowExpandedCards),
            expandedCardIds: {},
            selectedNodeId: null,
            selectedEdgeId: null,
            inspectorOpen: false,
            createCardModal: null,
            searchQuery: '',
            statusFilter: 'all',
            priorityFilter: 'all',
            cardTypeFilter: 'all',
            history: {},
            sharedSession: session,
            savedLocalBackup: backup,
          });
        },

        exitSharedSession: () => {
          const { savedLocalBackup } = get();
          lastTextEdit = null;
          persistPausedForShare = false;

          if (!savedLocalBackup) {
            set({
              sharedSession: null,
              savedLocalBackup: null,
              createCardModal: null,
              inspectorOpen: false,
            });
            return;
          }

          set({
            workspaces: savedLocalBackup.workspaces,
            projects: savedLocalBackup.projects,
            activeWorkspaceId: savedLocalBackup.activeWorkspaceId,
            activeProjectId: savedLocalBackup.activeProjectId,
            viewMode: savedLocalBackup.viewMode,
            darkMode: savedLocalBackup.darkMode,
            language: savedLocalBackup.language,
            showMiniMap: savedLocalBackup.showMiniMap,
            expandAllCards: savedLocalBackup.expandAllCards,
            expandedCardIds: savedLocalBackup.expandedCardIds,
            selectedNodeId: savedLocalBackup.selectedNodeId,
            selectedEdgeId: savedLocalBackup.selectedEdgeId,
            inspectorOpen: false,
            history: savedLocalBackup.history,
            createCardModal: null,
            searchQuery: '',
            statusFilter: 'all',
            priorityFilter: 'all',
            cardTypeFilter: 'all',
            sharedSession: null,
            savedLocalBackup: null,
          });
        },

        importSharedProjectToLocal: () => {
          const { sharedSession, savedLocalBackup, projects, activeProjectId } = get();
          const importMode =
            sharedSession?.permissions.importMode ??
            (sharedSession?.permissions.allowImportCopy ? 'full_clone' : 'none');
          if (!sharedSession || importMode === 'none' || !savedLocalBackup) {
            return null;
          }
          const isLockedReference = importMode === 'readonly_copy';
          const currentSharedProj = projects.find((p) => p.id === activeProjectId) ?? sharedSession.project;

          const idMap = new Map<string, string>();
          const clonedNodes: WorkflowNode[] = currentSharedProj.nodes.map((n) => {
            const nextId = uid('node');
            idMap.set(n.id, nextId);
            return {
              ...n,
              id: nextId,
              selected: false,
              position: { ...n.position },
              data: cloneCardData(n.data, uid),
            };
          });

          const clonedEdges: WorkflowEdge[] = currentSharedProj.edges
            .filter((e) => idMap.has(e.source) && idMap.has(e.target))
            .map((e) => ({
              ...e,
              id: uid('edge'),
              source: idMap.get(e.source)!,
              target: idMap.get(e.target)!,
              selected: false,
              style: e.style ? { ...e.style } : undefined,
              markerEnd:
                typeof e.markerEnd === 'object' && e.markerEnd !== null
                  ? { ...e.markerEnd }
                  : e.markerEnd,
            }));

          const targetWorkspaceId =
            savedLocalBackup.workspaces.some((w) => w.id === savedLocalBackup.activeWorkspaceId)
              ? savedLocalBackup.activeWorkspaceId
              : savedLocalBackup.workspaces[0]?.id ?? INITIAL_WORKSPACES[0].id;

          const importedProject: Project = {
            ...currentSharedProj,
            id: uid('proj'),
            workspaceId: targetWorkspaceId,
            name: isLockedReference
              ? `${currentSharedProj.name} (Protected)`
              : `${currentSharedProj.name} (Shared Copy)`,
            updatedAt: new Date().toISOString(),
            ...(isLockedReference
              ? {
                  lockedReadOnly: true,
                  lockedOriginLabel: sharedSession.meta.shareLabel?.trim() || 'Shared Reference',
                  ...(sharedSession.livePointer
                    ? { lockedOriginPointer: sharedSession.livePointer }
                    : {}),
                }
              : {
                  lockedReadOnly: undefined,
                  lockedOriginLabel: undefined,
                  lockedOriginPointer: undefined,
                }),
            nodes: clonedNodes,
            edges: clonedEdges,
          };

          lastTextEdit = null;
          persistPausedForShare = false;

          set({
            workspaces: savedLocalBackup.workspaces,
            projects: [...savedLocalBackup.projects, importedProject],
            activeWorkspaceId: targetWorkspaceId,
            activeProjectId: importedProject.id,
            viewMode: savedLocalBackup.viewMode,
            darkMode: savedLocalBackup.darkMode,
            language: savedLocalBackup.language,
            showMiniMap: savedLocalBackup.showMiniMap,
            expandAllCards: savedLocalBackup.expandAllCards,
            expandedCardIds: savedLocalBackup.expandedCardIds,
            selectedNodeId: null,
            selectedEdgeId: null,
            inspectorOpen: false,
            history: savedLocalBackup.history,
            createCardModal: null,
            searchQuery: '',
            statusFilter: 'all',
            priorityFilter: 'all',
            cardTypeFilter: 'all',
            sharedSession: null,
            savedLocalBackup: null,
          });

          flushPersistedWorkflowStorage();
          return importedProject.name;
        },

        setLanguage: (language) => {
          const perms = getPerms();
          if (perms.languageMode !== 'user') return;
          set({ language });
        },
        toggleLanguage: () => {
          const perms = getPerms();
          if (perms.languageMode !== 'user') return;
          set((s) => ({ language: s.language === 'bn' ? 'en' : 'bn' }));
        },

        markSyncedToCloud: (provider, scope) => {
          const projSet = scope?.projectIds ? new Set(scope.projectIds) : null;
          const wsSet = scope?.workspaceIds ? new Set(scope.workspaceIds) : null;
          set((s) => ({
            workspaces: s.workspaces.map((w) =>
              !wsSet || wsSet.has(w.id)
                ? { ...w, syncOrigin: 'cloud', syncProvider: provider }
                : w
            ),
            projects: s.projects.map((p) =>
              !projSet || projSet.has(p.id)
                ? { ...p, syncOrigin: 'cloud', syncProvider: provider }
                : p
            ),
          }));
        },

        saveCloudProjectAsLocal: (projectId) => {
          const state = get();
          if (state.sharedSession) return null;
          const proj = state.projects.find((p) => p.id === projectId);
          if (!proj || proj.lockedReadOnly) return null;

          const idMap = new Map<string, string>();
          const clonedNodes: WorkflowNode[] = proj.nodes.map((n) => {
            const nextId = uid('node');
            idMap.set(n.id, nextId);
            return {
              ...n,
              id: nextId,
              selected: false,
              position: { ...n.position },
              data: cloneCardData(n.data, uid),
            };
          });
          const clonedEdges: WorkflowEdge[] = proj.edges
            .filter((e) => idMap.has(e.source) && idMap.has(e.target))
            .map((e) => ({
              ...e,
              id: uid('edge'),
              source: idMap.get(e.source)!,
              target: idMap.get(e.target)!,
              selected: false,
              style: e.style ? { ...e.style } : undefined,
              markerEnd:
                typeof e.markerEnd === 'object' && e.markerEnd !== null
                  ? { ...e.markerEnd }
                  : e.markerEnd,
            }));

          const localCopy: Project = {
            ...proj,
            id: uid('proj'),
            name: `${proj.name} (Local)`,
            updatedAt: new Date().toISOString(),
            syncOrigin: 'local',
            syncProvider: 'local',
            nodes: clonedNodes,
            edges: clonedEdges,
          };

          set({
            projects: [...state.projects, localCopy],
            activeWorkspaceId: localCopy.workspaceId,
            activeProjectId: localCopy.id,
            selectedNodeId: null,
            selectedEdgeId: null,
          });
          return localCopy.name;
        },

        saveCloudWorkspaceAsLocal: (workspaceId) => {
          const state = get();
          if (state.sharedSession) return null;
          const ws = state.workspaces.find((w) => w.id === workspaceId);
          if (!ws) return null;

          const newWsId = uid('ws');
          const localWs: Workspace = {
            ...ws,
            id: newWsId,
            name: `${ws.name} (Local)`,
            syncOrigin: 'local',
            syncProvider: 'local',
          };

          const sourceProjects = state.projects.filter(
            (p) => p.workspaceId === workspaceId && !p.lockedReadOnly
          );
          const clonedProjects: Project[] = sourceProjects.map((proj) => {
            const idMap = new Map<string, string>();
            const clonedNodes: WorkflowNode[] = proj.nodes.map((n) => {
              const nextId = uid('node');
              idMap.set(n.id, nextId);
              return {
                ...n,
                id: nextId,
                selected: false,
                position: { ...n.position },
                data: cloneCardData(n.data, uid),
              };
            });
            const clonedEdges: WorkflowEdge[] = proj.edges
              .filter((e) => idMap.has(e.source) && idMap.has(e.target))
              .map((e) => ({
                ...e,
                id: uid('edge'),
                source: idMap.get(e.source)!,
                target: idMap.get(e.target)!,
                selected: false,
                style: e.style ? { ...e.style } : undefined,
                markerEnd:
                  typeof e.markerEnd === 'object' && e.markerEnd !== null
                    ? { ...e.markerEnd }
                    : e.markerEnd,
              }));
            return {
              ...proj,
              id: uid('proj'),
              workspaceId: newWsId,
              updatedAt: new Date().toISOString(),
              syncOrigin: 'local',
              syncProvider: 'local',
              nodes: clonedNodes,
              edges: clonedEdges,
            };
          });

          set({
            workspaces: [...state.workspaces, localWs],
            projects: [...state.projects, ...clonedProjects],
            activeWorkspaceId: newWsId,
            activeProjectId: clonedProjects[0]?.id ?? state.activeProjectId,
            selectedNodeId: null,
            selectedEdgeId: null,
          });
          return localWs.name;
        },

        restoreCloudProjectsFromRemote: (targetProjectIds, remoteProjects, options) => {
          const state = get();
          if (state.sharedSession || targetProjectIds.length === 0) {
            return { restored: 0, removed: 0 };
          }
          const targetSet = new Set(targetProjectIds);
          const provider = options?.provider;
          const remoteById = new Map<string, Project>();
          for (const rp of remoteProjects) {
            if (rp && typeof rp.id === 'string' && rp.id.trim()) {
              remoteById.set(rp.id.trim(), rp);
            }
          }

          // Ensure any workspace referenced by restored cloud projects exists
          const wsMap = new Map(state.workspaces.map((w) => [w.id, w]));
          for (const rw of options?.remoteWorkspaces ?? []) {
            if (rw && typeof rw.id === 'string' && rw.id.trim() && !wsMap.has(rw.id)) {
              wsMap.set(rw.id, {
                ...rw,
                syncOrigin: 'cloud',
                ...(provider ? { syncProvider: provider } : {}),
              });
            }
          }
          const nextWorkspaces = Array.from(wsMap.values());
          const validWsIds = new Set(nextWorkspaces.map((w) => w.id));
          const fallbackWsId = validWsIds.has(state.activeWorkspaceId)
            ? state.activeWorkspaceId
            : nextWorkspaces[0]?.id ?? INITIAL_WORKSPACES[0].id;

          let restored = 0;
          let removed = 0;
          const handledIds = new Set<string>();

          // 1. Update existing cloud projects in targetSet (NEVER touch non-target or local-only projects!)
          const nextProjects: Project[] = [];
          for (const proj of state.projects) {
            if (!targetSet.has(proj.id)) {
              nextProjects.push(proj);
              continue;
            }
            handledIds.add(proj.id);
            const remote = remoteById.get(proj.id);
            if (remote) {
              const resolvedWsId = validWsIds.has(remote.workspaceId)
                ? remote.workspaceId
                : fallbackWsId;
              nextProjects.push({
                ...remote,
                workspaceId: resolvedWsId,
                syncOrigin: 'cloud',
                ...(provider ? { syncProvider: provider } : {}),
              });
              restored += 1;
            } else if (proj.syncOrigin === 'cloud') {
              // No longer exists on cloud -> remove stale offline cloud copy
              removed += 1;
            } else {
              // Safety net: never drop a local-only project
              nextProjects.push(proj);
            }
          }

          // 2. Re-add cloud projects that were deleted locally while offline
          for (const targetId of targetSet) {
            if (handledIds.has(targetId)) continue;
            const remote = remoteById.get(targetId);
            if (!remote) continue;
            const resolvedWsId = validWsIds.has(remote.workspaceId)
              ? remote.workspaceId
              : fallbackWsId;
            nextProjects.push({
              ...remote,
              workspaceId: resolvedWsId,
              syncOrigin: 'cloud',
              ...(provider ? { syncProvider: provider } : {}),
            });
            restored += 1;
          }

          const activeStillExists = nextProjects.some((p) => p.id === state.activeProjectId);
          const nextActiveProjectId = activeStillExists
            ? state.activeProjectId
            : nextProjects.find((p) => p.workspaceId === state.activeWorkspaceId)?.id ??
              nextProjects[0]?.id ??
              '';
          const activeProjObj = nextProjects.find((p) => p.id === nextActiveProjectId);

          lastTextEdit = null;
          set({
            workspaces: nextWorkspaces,
            projects: nextProjects,
            activeWorkspaceId: activeProjObj?.workspaceId ?? state.activeWorkspaceId,
            activeProjectId: nextActiveProjectId,
            selectedNodeId: null,
            selectedEdgeId: null,
            inspectorOpen: false,
          });
          return { restored, removed };
        },

        mergeCloudProjects: (remoteProjects, options) => {
          const state = get();
          const remoteWorkspaces = options?.remoteWorkspaces ?? [];
          const forceRemote = Boolean(options?.forceRemote);
          const isLivePoll = Boolean(options?.isLivePoll);
          const pruneDeletedCloud = Boolean(options?.pruneDeletedCloud || forceRemote);
          const dirtyProjectIds = options?.dirtyProjectIds;
          const provider = options?.provider;
          if (
            state.sharedSession ||
            (!isLivePoll &&
              (!Array.isArray(remoteProjects) || remoteProjects.length === 0) &&
              remoteWorkspaces.length === 0)
          ) {
            return { added: 0, updated: 0, removed: 0 };
          }

          const seedProjIds = new Set(INITIAL_PROJECTS.map((p) => p.id));
          const seedWsIds = new Set(INITIAL_WORKSPACES.map((w) => w.id));

          // 1. Merge remote workspaces first (preserve real names, icons, colors, descriptions + cloud origin badge)
          const wsMap = new Map<string, Workspace>();
          for (const w of state.workspaces) {
            wsMap.set(w.id, w);
          }
          for (const rw of remoteWorkspaces) {
            if (rw && typeof rw.id === 'string' && rw.id.trim()) {
              wsMap.set(rw.id, {
                ...rw,
                syncOrigin: 'cloud',
                ...(provider ? { syncProvider: provider } : {}),
              });
            }
          }

          // Restore/update workspace metadata from embedded project.workspaceMeta (works on ALL 4 providers)
          const remoteWsIdSetFromList = new Set(
            remoteWorkspaces.filter((w) => w?.id).map((w) => w.id)
          );
          for (const remote of remoteProjects) {
            if (!remote || typeof remote.workspaceId !== 'string' || !remote.workspaceId.trim()) {
              continue;
            }
            const wsId = remote.workspaceId.trim();
            const existing = wsMap.get(wsId);
            if (remote.workspaceMeta && remote.workspaceMeta.name.trim()) {
              // If remoteWorkspaces didn't explicitly provide this workspace, trust embedded workspaceMeta
              if (!remoteWsIdSetFromList.has(wsId)) {
                wsMap.set(wsId, {
                  id: wsId,
                  name: remote.workspaceMeta.name.trim(),
                  icon: remote.workspaceMeta.icon || existing?.icon || 'FolderKanban',
                  color: remote.workspaceMeta.color || remote.color || existing?.color || '#6366f1',
                  description: remote.workspaceMeta.description ?? existing?.description ?? '',
                  syncOrigin: 'cloud',
                  ...(provider ? { syncProvider: provider } : {}),
                });
              }
            } else if (!existing) {
              wsMap.set(wsId, {
                id: wsId,
                name: remote.name ? `${remote.name} Workspace` : 'Cloud Workspace',
                icon: 'FolderKanban',
                color: remote.color || '#6366f1',
                description: 'Restored from cloud storage',
                syncOrigin: 'cloud',
                ...(provider ? { syncProvider: provider } : {}),
              });
            } else {
              wsMap.set(wsId, {
                ...existing,
                syncOrigin: 'cloud',
                ...(provider ? { syncProvider: provider } : {}),
              });
            }
          }

          let nextWorkspaces = Array.from(wsMap.values());
          if (nextWorkspaces.length === 0) {
            nextWorkspaces = [...INITIAL_WORKSPACES];
          }
          const validWsIds = new Set(nextWorkspaces.map((w) => w.id));
          const fallbackWorkspaceId = validWsIds.has(state.activeWorkspaceId)
            ? state.activeWorkspaceId
            : nextWorkspaces[0].id;

          // 2. Merge remote projects (keep local-only projects & dirty projects intact; prune deleted cloud projects)
          const remoteIdSet = new Set(
            remoteProjects
              .filter((r) => r && typeof r.id === 'string' && r.id.trim())
              .map((r) => r.id.trim())
          );

          let removed = 0;
          const nextProjects: Project[] = state.projects.filter((localProj) => {
            if (remoteIdSet.has(localProj.id)) return true;
            if (dirtyProjectIds?.has(localProj.id)) return true;

            if (forceRemote && remoteIdSet.size > 0) {
              const isUntouchedSeed =
                seedProjIds.has(localProj.id) &&
                localProj.updatedAt === SEED_PROJECT_TIMESTAMP;
              if (isUntouchedSeed) {
                removed += 1;
                return false;
              }
            }

            if (
              pruneDeletedCloud &&
              localProj.syncOrigin === 'cloud' &&
              (!provider || !localProj.syncProvider || localProj.syncProvider === provider)
            ) {
              removed += 1;
              return false;
            }
            return true;
          });

          let added = 0;
          let updated = 0;

          for (const remote of remoteProjects) {
            if (!remote || typeof remote.id !== 'string' || !remote.id.trim()) continue;
            if (dirtyProjectIds?.has(remote.id)) continue;

            const resolvedWsId = validWsIds.has(remote.workspaceId)
              ? remote.workspaceId
              : fallbackWorkspaceId;
            const cleanRemote: Project = {
              ...remote,
              workspaceId: resolvedWsId,
              syncOrigin: 'cloud',
              ...(provider ? { syncProvider: provider } : {}),
            };

            const idx = nextProjects.findIndex((p) => p.id === cleanRemote.id);
            if (idx === -1) {
              nextProjects.push(cleanRemote);
              added += 1;
            } else {
              const localProj = nextProjects[idx];
              const remoteTs = Date.parse(cleanRemote.updatedAt);
              const localTs = Date.parse(localProj.updatedAt);
              const isLocalSeed =
                seedProjIds.has(localProj.id) &&
                localProj.updatedAt === SEED_PROJECT_TIMESTAMP;
              const isNewer =
                Number.isFinite(remoteTs) && (!Number.isFinite(localTs) || remoteTs > localTs);

              if (
                forceRemote ||
                isLocalSeed ||
                isNewer ||
                (localProj.nodes.length === 0 && cleanRemote.nodes.length > 0)
              ) {
                nextProjects[idx] = {
                  ...cleanRemote,
                  workspaceId: resolvedWsId,
                };
                updated += 1;
              }
            }
          }

          // Prune deleted cloud workspaces & untouched empty seed workspaces
          if (remoteWorkspaces.length > 0) {
            const remoteWsIdSet = new Set(remoteWorkspaces.map((w) => w.id));
            const usedWsIds = new Set(nextProjects.map((p) => p.workspaceId));
            const pruned = nextWorkspaces.filter((w) => {
              if (remoteWsIdSet.has(w.id) || usedWsIds.has(w.id)) return true;
              if (forceRemote && seedWsIds.has(w.id)) return false;
              if (
                pruneDeletedCloud &&
                w.syncOrigin === 'cloud' &&
                (!provider || !w.syncProvider || w.syncProvider === provider)
              ) {
                return false;
              }
              return true;
            });
            if (pruned.length > 0) {
              nextWorkspaces = pruned;
            }
          }

          const workspacesChanged =
            nextWorkspaces.length !== state.workspaces.length ||
            nextWorkspaces.some((w, i) => {
              const prev = state.workspaces[i];
              return (
                !prev ||
                prev.id !== w.id ||
                prev.name !== w.name ||
                prev.icon !== w.icon ||
                prev.color !== w.color ||
                prev.description !== w.description
              );
            });

          // Choose best active project/workspace
          let nextActiveWorkspaceId = state.activeWorkspaceId;
          let nextActiveProjectId = state.activeProjectId;

          const activeStillExists = nextProjects.some((p) => p.id === nextActiveProjectId);
          const newestPulled = [...remoteProjects]
            .filter((p) => p && typeof p.id === 'string' && p.id.trim())
            .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))[0];

          if (!isLivePoll && newestPulled && (forceRemote || !activeStillExists)) {
            const matched = nextProjects.find((p) => p.id === newestPulled.id);
            if (matched) {
              nextActiveProjectId = matched.id;
              nextActiveWorkspaceId = matched.workspaceId;
            }
          } else if (!activeStillExists && nextProjects.length > 0) {
            const inSameWs = nextProjects.find((p) => p.workspaceId === nextActiveWorkspaceId);
            const fallbackProj = inSameWs ?? nextProjects[0];
            nextActiveProjectId = fallbackProj.id;
            nextActiveWorkspaceId = fallbackProj.workspaceId;
          } else if (!nextWorkspaces.some((w) => w.id === nextActiveWorkspaceId)) {
            nextActiveWorkspaceId = nextWorkspaces[0].id;
            const firstInWs = nextProjects.find((p) => p.workspaceId === nextActiveWorkspaceId);
            if (firstInWs) nextActiveProjectId = firstInWs.id;
          }

          if (added > 0 || updated > 0 || removed > 0 || workspacesChanged) {
            lastTextEdit = null;
            set({
              workspaces: nextWorkspaces,
              projects: nextProjects,
              activeWorkspaceId: nextActiveWorkspaceId,
              activeProjectId: nextActiveProjectId,
              ...(!isLivePoll || !activeStillExists
                ? { selectedNodeId: null, selectedEdgeId: null }
                : {}),
            });
          }

          return { added, updated, removed };
        },

        updateLiveSharedSession: (update) => {
          const current = get();
          if (!current.sharedSession) return;

          const nextPerms = update.permissions ?? current.sharedSession.permissions;
          const nextMeta = update.meta ?? current.sharedSession.meta;
          const nextProject: Project = update.project
            ? { ...update.project, workspaceId: 'ws-shared' }
            : current.projects[0] ?? current.sharedSession.project;

          const nextViewMode = clampDefaultView(nextPerms.allowedViews, current.viewMode);
          const nextDarkMode =
            nextPerms.themeMode === 'dark'
              ? true
              : nextPerms.themeMode === 'light'
              ? false
              : current.darkMode;
          const nextLanguage =
            nextPerms.languageMode === 'en' || nextPerms.languageMode === 'bn'
              ? nextPerms.languageMode
              : current.language;

          const nextSession: ActiveShareSession = {
            ...current.sharedSession,
            project: nextProject,
            permissions: nextPerms,
            meta: nextMeta,
            ...(update.updatedAt ? { liveUpdatedAt: update.updatedAt } : {}),
            ...(update.supportsWriteBack !== undefined
              ? { liveSupportsWriteBack: update.supportsWriteBack }
              : {}),
          };

          const prevAllowExpand = Boolean(current.sharedSession.permissions.allowExpandedCards);
          const nextAllowExpand = Boolean(nextPerms.allowExpandedCards);
          const nextExpandPatch =
            nextAllowExpand !== prevAllowExpand
              ? { expandAllCards: nextAllowExpand, expandedCardIds: {} }
              : !nextAllowExpand
              ? { expandAllCards: false, expandedCardIds: {} }
              : {};

          set({
            projects: [nextProject],
            viewMode: nextViewMode,
            darkMode: nextDarkMode,
            language: nextLanguage,
            showMiniMap: nextPerms.showMiniMap,
            ...nextExpandPatch,
            sharedSession: nextSession,
          });
        },

        setLiveSyncStatus: (liveSyncState, liveSyncError) => {
          const current = get();
          if (!current.sharedSession) return;
          set({
            sharedSession: {
              ...current.sharedSession,
              liveSyncState,
              liveSyncError,
            },
          });
        },
      };
    },
    {
      name: 'flowgrid-workflow-storage-v1',
      storage: debouncedWorkflowStorage,
      partialize: (state): PersistedWorkflowState => ({
        workspaces: state.workspaces,
        projects: state.projects,
        activeWorkspaceId: state.activeWorkspaceId,
        activeProjectId: state.activeProjectId,
        viewMode: state.viewMode,
        darkMode: state.darkMode,
        language: state.language,
        layoutDirection: state.layoutDirection,
        snapToGrid: state.snapToGrid,
        showMiniMap: state.showMiniMap,
        preventOverlap: state.preventOverlap,
        expandAllCards: state.expandAllCards,
        viewOnlyMode: state.viewOnlyMode,
        sidebarCollapsed: state.sidebarCollapsed,
        selectedNodeId: state.selectedNodeId,
        selectedEdgeId: state.selectedEdgeId,
        projectViewports: state.projectViewports,
        boardScrollLeftByProject: state.boardScrollLeftByProject,
      }),
      onRehydrateStorage: () => (state) => {
        state?.sanitizeState();
      },
    }
  )
);
