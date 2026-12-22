import { MarkerType } from '@xyflow/react';
import type {
  CardLink,
  CardType,
  CardTypeFilter,
  EdgeStyleType,
  LevelScale,
  NoteTone,
  OrganizedItem,
  PriorityFilter,
  Project,
  Subtask,
  TaskPriority,
  TaskStatus,
  WorkflowCardData,
  WorkflowEdge,
  WorkflowNode,
} from '../types/workflow';
import { getCardTemplate, normalizeExternalUrl } from '../config/cardTemplates';

const VALID_CARD_TYPES = new Set<CardType>([
  'task',
  'research',
  'organize',
  'milestone',
  'decision',
  'note',
]);
const VALID_STATUSES = new Set<TaskStatus>(['todo', 'in_progress', 'review', 'done']);
const VALID_PRIORITIES = new Set<TaskPriority>(['low', 'medium', 'high', 'urgent']);
const VALID_LEVELS = new Set<LevelScale>(['low', 'medium', 'high']);
const VALID_NOTE_TONES = new Set<NoteTone>(['info', 'tip', 'warning', 'spec']);
const VALID_EDGE_TYPES = new Set<EdgeStyleType>(['smoothstep', 'default', 'straight', 'step']);

export type HandleSide = 'left' | 'right' | 'top' | 'bottom';

const OPPOSITE_HANDLE_MAP: Record<HandleSide, HandleSide> = {
  bottom: 'top',
  top: 'bottom',
  left: 'right',
  right: 'left',
};

export function normalizeHandleSide(
  handleId?: string | null,
  fallback: HandleSide = 'right'
): HandleSide {
  if (
    handleId === 'left' ||
    handleId === 'right' ||
    handleId === 'top' ||
    handleId === 'bottom'
  ) {
    return handleId;
  }
  return fallback;
}

export function getOppositeHandle(handleId?: string | null): HandleSide | null {
  if (
    handleId === 'left' ||
    handleId === 'right' ||
    handleId === 'top' ||
    handleId === 'bottom'
  ) {
    return OPPOSITE_HANDLE_MAP[handleId];
  }
  return null;
}

export function isValidDirectionalConnection(
  source?: string | null,
  target?: string | null,
  sourceHandle?: string | null,
  targetHandle?: string | null
): boolean {
  if (!source || !target || source === target) return false;
  const srcSide = normalizeHandleSide(sourceHandle, 'right');
  const tgtSide = normalizeHandleSide(targetHandle, 'left');
  return getOppositeHandle(srcSide) === tgtSide;
}

export interface CardCompletionInfo {
  percent: number;
  isComplete: boolean;
  doneCount: number;
  totalCount: number;
  hasSubtasks: boolean;
}

export interface NodeUpstreamProgress {
  incomingCount: number;
  readyIncomingCount: number;
  maxIncomingPercent: number;
  isFocusUnlocked: boolean;
}

export interface WorkflowProgressSnapshot {
  completionByNodeId: Map<string, CardCompletionInfo>;
  upstreamByNodeId: Map<string, NodeUpstreamProgress>;
  colorByNodeId: Map<string, string>;
}

const STATUS_PROGRESS_FALLBACK: Record<TaskStatus, number> = {
  todo: 0,
  in_progress: 50,
  review: 80,
  done: 100,
};

/**
 * Computes card completion percentage (0..100). Cards that contain subtasks
 * reach 100% only when every subtask is marked done.
 */
export function getCardCompletion(data: WorkflowCardData): CardCompletionInfo {
  const tpl = getCardTemplate(data.cardType);
  const subtasks = Array.isArray(data.subtasks) ? data.subtasks : [];
  const totalCount = tpl.usesSubtasks ? subtasks.length : 0;

  if (tpl.usesSubtasks && totalCount > 0) {
    const doneCount = subtasks.filter((st) => Boolean(st.done)).length;
    const isComplete = doneCount === totalCount;
    const percent = isComplete
      ? 100
      : Math.min(99, Math.round((doneCount / totalCount) * 100));
    return {
      percent,
      isComplete,
      doneCount,
      totalCount,
      hasSubtasks: true,
    };
  }

  let percent = STATUS_PROGRESS_FALLBACK[data.status] ?? 0;
  if (
    data.cardType === 'decision' &&
    typeof data.decisionOutcome === 'string' &&
    data.decisionOutcome.trim().length > 0 &&
    percent < 50
  ) {
    percent = 50;
  }
  return {
    percent,
    isComplete: percent === 100,
    doneCount: percent === 100 ? 1 : 0,
    totalCount: 0,
    hasSubtasks: false,
  };
}

/**
 * Evaluates completion and upstream readiness across the workflow graph so
 * outgoing edges and unlocked target cards reflect live cascade state.
 */
export function computeWorkflowProgress(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[]
): WorkflowProgressSnapshot {
  const completionByNodeId = new Map<string, CardCompletionInfo>();
  const colorByNodeId = new Map<string, string>();
  const upstreamByNodeId = new Map<string, NodeUpstreamProgress>();

  for (const node of nodes) {
    completionByNodeId.set(node.id, getCardCompletion(node.data));
    colorByNodeId.set(node.id, node.data.color || '#6366f1');
  }

  const incomingSources = new Map<string, string[]>();
  for (const node of nodes) {
    incomingSources.set(node.id, []);
  }
  for (const edge of edges) {
    if (edge.source === edge.target) continue;
    if (!completionByNodeId.has(edge.source) || !completionByNodeId.has(edge.target)) continue;
    incomingSources.get(edge.target)!.push(edge.source);
  }

  for (const node of nodes) {
    const sources = incomingSources.get(node.id) ?? [];
    const own = completionByNodeId.get(node.id)!;
    let readyIncomingCount = 0;
    let maxIncomingPercent = 0;

    for (const srcId of sources) {
      const srcInfo = completionByNodeId.get(srcId);
      if (!srcInfo) continue;
      if (srcInfo.isComplete) readyIncomingCount += 1;
      if (srcInfo.percent > maxIncomingPercent) maxIncomingPercent = srcInfo.percent;
    }

    const incomingCount = sources.length;
    upstreamByNodeId.set(node.id, {
      incomingCount,
      readyIncomingCount,
      maxIncomingPercent,
      isFocusUnlocked: incomingCount > 0 && readyIncomingCount === incomingCount && !own.isComplete,
    });
  }

  return { completionByNodeId, upstreamByNodeId, colorByNodeId };
}

export function getInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return '?';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return parts[0].slice(0, 2).toUpperCase();
}

export function isOverdue(dueDate: string, status: TaskStatus): boolean {
  if (!dueDate || status === 'done') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return false;
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return dueDate < `${yyyy}-${mm}-${dd}`;
}

export function matchesCardFilters(
  node: WorkflowNode,
  searchQuery: string,
  statusFilter: TaskStatus | 'all',
  priorityFilter: PriorityFilter,
  cardTypeFilter: CardTypeFilter
): boolean {
  const { data } = node;
  if (statusFilter !== 'all' && data.status !== statusFilter) return false;
  if (priorityFilter !== 'all' && data.priority !== priorityFilter) return false;
  if (cardTypeFilter !== 'all' && data.cardType !== cardTypeFilter) return false;

  const q = searchQuery.trim().toLowerCase();
  if (!q) return true;

  return (
    (data.title ?? '').toLowerCase().includes(q) ||
    (data.description ?? '').toLowerCase().includes(q) ||
    (data.assignee ?? '').toLowerCase().includes(q) ||
    (data.estimate ?? '').toLowerCase().includes(q) ||
    (data.researchQuestion ?? '').toLowerCase().includes(q) ||
    (data.hubCategory ?? '').toLowerCase().includes(q) ||
    (data.milestoneMetric ?? '').toLowerCase().includes(q) ||
    (data.phaseLabel ?? '').toLowerCase().includes(q) ||
    (data.decisionOutcome ?? '').toLowerCase().includes(q) ||
    (data.tags ?? []).some((tag) => tag.toLowerCase().includes(q)) ||
    (data.subtasks ?? []).some((st) => st.title.toLowerCase().includes(q)) ||
    (data.keyFindings ?? []).some((f) => f.toLowerCase().includes(q)) ||
    (data.decisionOptions ?? []).some((opt) => opt.toLowerCase().includes(q)) ||
    (data.organizedItems ?? []).some(
      (it) =>
        it.label.toLowerCase().includes(q) ||
        it.detail.toLowerCase().includes(q) ||
        (it.group ?? '').toLowerCase().includes(q)
    ) ||
    (data.links ?? []).some(
      (lk) => lk.label.toLowerCase().includes(q) || lk.url.toLowerCase().includes(q)
    )
  );
}

function hasEdgeLabel(edge: WorkflowEdge): boolean {
  return typeof edge.label === 'string' && edge.label.trim().length > 0;
}

/**
 * Collapses accidental duplicate edges between the same source/target handles,
 * preserving the labeled edge when both labeled and unlabeled duplicates exist.
 */
export function deduplicateProjectEdges(edges: WorkflowEdge[]): WorkflowEdge[] {
  const indexByKey = new Map<string, number>();
  const deduped: WorkflowEdge[] = [];

  for (const edge of edges) {
    const sHandle = edge.sourceHandle || 'right';
    const tHandle = edge.targetHandle || 'left';
    const key = `${edge.source}|${sHandle}|${edge.target}|${tHandle}`;
    const existingIdx = indexByKey.get(key);

    if (existingIdx === undefined) {
      indexByKey.set(key, deduped.length);
      deduped.push(edge);
    } else if (!hasEdgeLabel(deduped[existingIdx]) && hasEdgeLabel(edge)) {
      deduped[existingIdx] = edge;
    }
  }

  return deduped;
}

function sanitizeColor(value: unknown, fallback: string): string {
  if (typeof value === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(value.trim())) {
    return value.trim();
  }
  return fallback;
}

export function normalizeImportedProject(
  parsed: unknown,
  workspaceId: string,
  uid: (prefix: string) => string,
  options?: { preserveName?: boolean; preserveId?: boolean; preserveUpdatedAt?: boolean }
): { ok: true; project: Project } | { ok: false; error: string } {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: 'Invalid project JSON: expected an object.' };
  }

  const raw = parsed as Record<string, unknown>;
  if (typeof raw.name !== 'string' || !raw.name.trim()) {
    return { ok: false, error: 'Invalid project JSON: missing project name.' };
  }
  if (!Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) {
    return { ok: false, error: 'Invalid project JSON: nodes and edges must be arrays.' };
  }

  const idMap = new Map<string, string>();
  const usedNodeIds = new Set<string>();
  const sanitizedNodes: WorkflowNode[] = [];

  raw.nodes.forEach((item, index) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return;
    const rawNode = item as Record<string, unknown>;

    const originalId =
      typeof rawNode.id === 'string' && rawNode.id.trim() ? rawNode.id.trim() : uid('node');
    let nextId = originalId;
    if (usedNodeIds.has(nextId)) {
      nextId = uid('node');
    }
    usedNodeIds.add(nextId);
    if (!idMap.has(originalId)) {
      idMap.set(originalId, nextId);
    }

    const rawPos =
      typeof rawNode.position === 'object' && rawNode.position !== null
        ? (rawNode.position as Record<string, unknown>)
        : {};
    const posX =
      typeof rawPos.x === 'number' && Number.isFinite(rawPos.x)
        ? rawPos.x
        : 100 + (index % 4) * 320;
    const posY =
      typeof rawPos.y === 'number' && Number.isFinite(rawPos.y)
        ? rawPos.y
        : 100 + Math.floor(index / 4) * 240;

    const rawData =
      typeof rawNode.data === 'object' && rawNode.data !== null
        ? (rawNode.data as Record<string, unknown>)
        : {};

    const cardType: CardType = VALID_CARD_TYPES.has(rawData.cardType as CardType)
      ? (rawData.cardType as CardType)
      : 'task';
    const status: TaskStatus = VALID_STATUSES.has(rawData.status as TaskStatus)
      ? (rawData.status as TaskStatus)
      : 'todo';
    const priority: TaskPriority = VALID_PRIORITIES.has(rawData.priority as TaskPriority)
      ? (rawData.priority as TaskPriority)
      : 'medium';

    const tags = Array.isArray(rawData.tags)
      ? Array.from(
          new Set(
            rawData.tags
              .filter((t): t is string => typeof t === 'string')
              .map((t) => t.trim())
              .filter(Boolean)
          )
        )
      : [];

    const subtasks: Subtask[] = Array.isArray(rawData.subtasks)
      ? rawData.subtasks
          .filter(
            (st): st is Record<string, unknown> =>
              typeof st === 'object' && st !== null && !Array.isArray(st)
          )
          .map((st) => ({
            id: typeof st.id === 'string' && st.id.trim() ? st.id.trim() : uid('sub'),
            title: typeof st.title === 'string' && st.title.trim() ? st.title.trim() : 'Subtask',
            done: Boolean(st.done),
          }))
      : [];

    const keyFindings = Array.isArray(rawData.keyFindings)
      ? rawData.keyFindings
          .filter((f): f is string => typeof f === 'string')
          .map((f) => f.trim())
          .filter(Boolean)
      : undefined;

    const decisionOptions = Array.isArray(rawData.decisionOptions)
      ? Array.from(
          new Set(
            rawData.decisionOptions
              .filter((o): o is string => typeof o === 'string')
              .map((o) => o.trim())
              .filter(Boolean)
          )
        )
      : undefined;

    const organizedItems: OrganizedItem[] | undefined = Array.isArray(rawData.organizedItems)
      ? rawData.organizedItems
          .filter(
            (it): it is Record<string, unknown> =>
              typeof it === 'object' && it !== null && !Array.isArray(it)
          )
          .map((it) => ({
            id: typeof it.id === 'string' && it.id.trim() ? it.id.trim() : uid('org'),
            label: typeof it.label === 'string' && it.label.trim() ? it.label.trim() : 'Item',
            detail: typeof it.detail === 'string' ? it.detail.trim() : '',
            ...(typeof it.group === 'string' && it.group.trim() ? { group: it.group.trim() } : {}),
          }))
      : undefined;

    const links: CardLink[] | undefined = Array.isArray(rawData.links)
      ? rawData.links
          .filter(
            (lk): lk is Record<string, unknown> =>
              typeof lk === 'object' && lk !== null && !Array.isArray(lk)
          )
          .map((lk) => {
            const safeUrl = typeof lk.url === 'string' ? normalizeExternalUrl(lk.url) : null;
            if (!safeUrl) return null;
            return {
              id: typeof lk.id === 'string' && lk.id.trim() ? lk.id.trim() : uid('lnk'),
              label:
                typeof lk.label === 'string' && lk.label.trim() ? lk.label.trim() : safeUrl,
              url: safeUrl,
            };
          })
          .filter((lk): lk is CardLink => lk !== null)
      : undefined;

    const confidence = VALID_LEVELS.has(rawData.confidence as LevelScale)
      ? (rawData.confidence as LevelScale)
      : undefined;
    const decisionImpact = VALID_LEVELS.has(rawData.decisionImpact as LevelScale)
      ? (rawData.decisionImpact as LevelScale)
      : undefined;
    const noteTone = VALID_NOTE_TONES.has(rawData.noteTone as NoteTone)
      ? (rawData.noteTone as NoteTone)
      : undefined;

    sanitizedNodes.push({
      id: nextId,
      type: 'workflowCard',
      position: { x: posX, y: posY },
      selected: false,
      data: {
        title:
          typeof rawData.title === 'string' && rawData.title.trim()
            ? rawData.title.trim()
            : 'Imported Card',
        description: typeof rawData.description === 'string' ? rawData.description : '',
        cardType,
        status,
        priority,
        assignee: typeof rawData.assignee === 'string' ? rawData.assignee : '',
        dueDate:
          typeof rawData.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawData.dueDate)
            ? rawData.dueDate
            : '',
        color: sanitizeColor(rawData.color, getCardTemplate(cardType).defaultColor),
        tags,
        subtasks,
        ...(typeof rawData.estimate === 'string' && rawData.estimate.trim()
          ? { estimate: rawData.estimate.trim() }
          : {}),
        ...(typeof rawData.researchQuestion === 'string' && rawData.researchQuestion.trim()
          ? { researchQuestion: rawData.researchQuestion.trim() }
          : {}),
        ...(keyFindings && keyFindings.length > 0 ? { keyFindings } : {}),
        ...(confidence ? { confidence } : {}),
        ...(organizedItems && organizedItems.length > 0 ? { organizedItems } : {}),
        ...(typeof rawData.hubCategory === 'string' && rawData.hubCategory.trim()
          ? { hubCategory: rawData.hubCategory.trim() }
          : {}),
        ...(typeof rawData.milestoneMetric === 'string' && rawData.milestoneMetric.trim()
          ? { milestoneMetric: rawData.milestoneMetric.trim() }
          : {}),
        ...(typeof rawData.phaseLabel === 'string' && rawData.phaseLabel.trim()
          ? { phaseLabel: rawData.phaseLabel.trim() }
          : {}),
        ...(decisionOptions && decisionOptions.length > 0 ? { decisionOptions } : {}),
        ...(typeof rawData.decisionOutcome === 'string' && rawData.decisionOutcome.trim()
          ? { decisionOutcome: rawData.decisionOutcome.trim() }
          : {}),
        ...(decisionImpact ? { decisionImpact } : {}),
        ...(noteTone ? { noteTone } : {}),
        ...(typeof rawData.pinned === 'boolean' ? { pinned: rawData.pinned } : {}),
        ...(links && links.length > 0 ? { links } : {}),
      },
    });
  });

  const usedEdgeIds = new Set<string>();
  const sanitizedEdges: WorkflowEdge[] = [];

  raw.edges.forEach((item) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return;
    const rawEdge = item as Record<string, unknown>;
    if (typeof rawEdge.source !== 'string' || typeof rawEdge.target !== 'string') return;

    const source = idMap.get(rawEdge.source.trim()) ?? rawEdge.source.trim();
    const target = idMap.get(rawEdge.target.trim()) ?? rawEdge.target.trim();
    if (!usedNodeIds.has(source) || !usedNodeIds.has(target) || source === target) return;

    let edgeId =
      typeof rawEdge.id === 'string' && rawEdge.id.trim() ? rawEdge.id.trim() : uid('edge');
    if (usedEdgeIds.has(edgeId)) {
      edgeId = uid('edge');
    }
    usedEdgeIds.add(edgeId);

    const edgeType: EdgeStyleType = VALID_EDGE_TYPES.has(rawEdge.type as EdgeStyleType)
      ? (rawEdge.type as EdgeStyleType)
      : 'smoothstep';

    const rawStyle =
      typeof rawEdge.style === 'object' && rawEdge.style !== null && !Array.isArray(rawEdge.style)
        ? (rawEdge.style as Record<string, unknown>)
        : {};
    const stroke =
      typeof rawStyle.stroke === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(rawStyle.stroke.trim())
        ? rawStyle.stroke.trim()
        : undefined;
    const strokeDasharray =
      typeof rawStyle.strokeDasharray === 'string' && rawStyle.strokeDasharray.trim()
        ? rawStyle.strokeDasharray.trim()
        : undefined;
    const strokeWidth =
      typeof rawStyle.strokeWidth === 'number' && Number.isFinite(rawStyle.strokeWidth)
        ? rawStyle.strokeWidth
        : 2;

    sanitizedEdges.push({
      id: edgeId,
      source,
      target,
      sourceHandle:
        typeof rawEdge.sourceHandle === 'string'
          ? normalizeHandleSide(rawEdge.sourceHandle, 'right')
          : undefined,
      targetHandle:
        typeof rawEdge.targetHandle === 'string'
          ? normalizeHandleSide(rawEdge.targetHandle, 'left')
          : undefined,
      label: typeof rawEdge.label === 'string' ? rawEdge.label : undefined,
      type: edgeType,
      animated: typeof rawEdge.animated === 'boolean' ? rawEdge.animated : true,
      selected: false,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        width: 18,
        height: 18,
        ...(stroke ? { color: stroke } : {}),
      },
      style: {
        strokeWidth,
        ...(stroke ? { stroke } : {}),
        ...(strokeDasharray ? { strokeDasharray } : {}),
      },
    });
  });

  const defaultOrder: TaskStatus[] = ['todo', 'in_progress', 'review', 'done'];
  const rawOrder = Array.isArray(raw.boardColumnOrder)
    ? raw.boardColumnOrder.filter((s): s is TaskStatus => VALID_STATUSES.has(s as TaskStatus))
    : [];
  const uniqueOrder = Array.from(new Set(rawOrder));
  const boardColumnOrder = [
    ...uniqueOrder,
    ...defaultOrder.filter((s) => !uniqueOrder.includes(s)),
  ];

  const preservedId =
    options?.preserveId && typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : uid('proj');
  const preservedUpdatedAt =
    options?.preserveUpdatedAt &&
    typeof raw.updatedAt === 'string' &&
    Number.isFinite(Date.parse(raw.updatedAt))
      ? raw.updatedAt
      : new Date().toISOString();

  const rawWsMeta =
    raw.workspaceMeta && typeof raw.workspaceMeta === 'object' && !Array.isArray(raw.workspaceMeta)
      ? (raw.workspaceMeta as Record<string, unknown>)
      : null;
  const workspaceMeta =
    rawWsMeta && typeof rawWsMeta.name === 'string' && rawWsMeta.name.trim()
      ? {
          id:
            typeof rawWsMeta.id === 'string' && rawWsMeta.id.trim()
              ? rawWsMeta.id.trim()
              : workspaceId,
          name: rawWsMeta.name.trim(),
          icon:
            typeof rawWsMeta.icon === 'string' && rawWsMeta.icon.trim()
              ? rawWsMeta.icon.trim()
              : 'FolderKanban',
          color: sanitizeColor(rawWsMeta.color, '#6366f1'),
          description: typeof rawWsMeta.description === 'string' ? rawWsMeta.description : '',
        }
      : undefined;

  const project: Project = {
    id: preservedId,
    workspaceId,
    ...(workspaceMeta ? { workspaceMeta } : {}),
    name: options?.preserveName ? raw.name.trim() : `${raw.name.trim()} (Imported)`,
    description: typeof raw.description === 'string' ? raw.description : '',
    color: sanitizeColor(raw.color, '#6366f1'),
    updatedAt: preservedUpdatedAt,
    boardColumnOrder,
    ...(raw.lockedReadOnly === true ? { lockedReadOnly: true } : {}),
    ...(typeof raw.lockedOriginLabel === 'string' && raw.lockedOriginLabel.trim()
      ? { lockedOriginLabel: raw.lockedOriginLabel.trim() }
      : {}),
    ...(raw.lockedOriginPointer &&
    typeof raw.lockedOriginPointer === 'object' &&
    !Array.isArray(raw.lockedOriginPointer)
      ? { lockedOriginPointer: raw.lockedOriginPointer as Project['lockedOriginPointer'] }
      : {}),
    nodes: sanitizedNodes,
    edges: deduplicateProjectEdges(sanitizedEdges),
  };

  return { ok: true, project };
}
