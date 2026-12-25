import type { Edge, Node } from '@xyflow/react';
import type { LiveSharePointer } from './storage';

export type CardType = 'task' | 'research' | 'organize' | 'milestone' | 'decision' | 'note';

export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'done';

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export type NoteTone = 'info' | 'tip' | 'warning' | 'spec';

export type LevelScale = 'low' | 'medium' | 'high';

export type EdgeStyleType = 'smoothstep' | 'default' | 'straight' | 'step';

export type LayoutDirection = 'LR' | 'TB';

export type PriorityFilter = TaskPriority | 'all';

export type CardTypeFilter = CardType | 'all';

export interface Subtask {
  id: string;
  title: string;
  done: boolean;
}

export interface CardLink {
  id: string;
  label: string;
  url: string;
}

export interface OrganizedItem {
  id: string;
  label: string;
  detail: string;
  group?: string;
}

export interface CreateCardModalRequest {
  cardType?: CardType;
  status?: TaskStatus;
  position?: { x: number; y: number };
  connectFromNodeId?: string;
}

export interface WorkflowCardData extends Record<string, unknown> {
  title: string;
  description: string;
  cardType: CardType;
  status: TaskStatus;
  priority: TaskPriority;
  assignee: string;
  dueDate: string;
  color: string;
  tags: string[];
  subtasks: Subtask[];
  // Task-specific
  estimate?: string;
  // Research-specific
  researchQuestion?: string;
  keyFindings?: string[];
  confidence?: LevelScale;
  // Organize-specific
  organizedItems?: OrganizedItem[];
  hubCategory?: string;
  // Milestone-specific
  milestoneMetric?: string;
  phaseLabel?: string;
  // Decision-specific
  decisionOptions?: string[];
  decisionOutcome?: string;
  decisionImpact?: LevelScale;
  // Note-specific
  noteTone?: NoteTone;
  pinned?: boolean;
  // Shared reference links (Research, Organize, Milestone, Note)
  links?: CardLink[];
}

export type WorkflowNode = Node<WorkflowCardData, 'workflowCard'>;
export type WorkflowEdge = Edge;

export type SyncOrigin = 'local' | 'cloud';

export interface Project {
  id: string;
  workspaceId: string;
  workspaceMeta?: Pick<Workspace, 'id' | 'name' | 'icon' | 'color' | 'description'>;
  name: string;
  description: string;
  color: string;
  updatedAt: string;
  syncOrigin?: SyncOrigin;
  syncProvider?: 'local' | 'supabase' | 'firebase' | 'gdrive' | 'custom_api';
  boardColumnOrder?: TaskStatus[];
  lockedReadOnly?: boolean;
  lockedOriginLabel?: string;
  lockedOriginPointer?: {
    v: 1;
    p: 'supabase' | 'firebase' | 'gdrive' | 'custom_api';
    url?: string;
    key?: string;
    fid?: string;
    t: string;
  };
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface Workspace {
  id: string;
  name: string;
  icon: string;
  color: string;
  description: string;
  syncOrigin?: SyncOrigin;
  syncProvider?: 'local' | 'supabase' | 'firebase' | 'gdrive' | 'custom_api';
}

export type ViewMode = 'diagram' | 'board';

export interface CanvasViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface ProjectHistorySnapshot {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface ToastItem {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
  actionLabel?: string;
  onAction?: () => void;
}

export type ContextMenuState =
  | { kind: 'node'; x: number; y: number; nodeId: string }
  | { kind: 'pane'; x: number; y: number; flowPosition: { x: number; y: number } }
  | { kind: 'edge'; x: number; y: number; edgeId: string };

export type ShareRolePreset = 'viewer' | 'reviewer' | 'editor' | 'custom';

export type ShareAllowedViews = 'both' | 'diagram' | 'board';

export type ShareThemeLock = 'user' | 'light' | 'dark';

export type ShareLanguageLock = 'user' | 'en' | 'bn';

export type ShareImportMode = 'none' | 'readonly_copy' | 'full_clone';

export interface SharePermissions {
  role: ShareRolePreset;
  allowEditCards: boolean;
  allowInteractiveCheck: boolean;
  allowInspectDetails: boolean;
  allowExpandedCards?: boolean;
  allowDragAndDrop: boolean;
  allowPanAndZoom: boolean;
  allowDownloadJson: boolean;
  allowDownloadImage: boolean;
  allowImportCopy: boolean;
  importMode: ShareImportMode;
  allowLiveWriteBack?: boolean;
  allowedViews: ShareAllowedViews;
  defaultView: ViewMode;
  themeMode: ShareThemeLock;
  languageMode: ShareLanguageLock;
  showSearchAndFilters: boolean;
  showMiniMap: boolean;
  showProgressStats: boolean;
}

export interface SharePayloadMeta {
  version: number;
  sharedAt: string;
  shareLabel?: string;
  expiresAt?: string;
}

export interface ActiveShareSession {
  sourceHash: string;
  project: Project;
  permissions: SharePermissions;
  meta: SharePayloadMeta;
  expired: boolean;
  mode?: 'snapshot' | 'live';
  livePointer?: LiveSharePointer;
  livePasscodeHash?: string;
  liveUpdatedAt?: string;
  liveSupportsWriteBack?: boolean;
  liveSyncState?: 'idle' | 'syncing' | 'synced' | 'error';
  liveSyncError?: string;
}

