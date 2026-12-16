import type { Edge, Node } from '@xyflow/react';

export type CardType = 'task' | 'milestone' | 'decision' | 'note';

export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'done';

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export type EdgeStyleType = 'smoothstep' | 'default' | 'straight' | 'step';

export type LayoutDirection = 'LR' | 'TB';

export type PriorityFilter = TaskPriority | 'all';

export type CardTypeFilter = CardType | 'all';

export interface Subtask {
  id: string;
  title: string;
  done: boolean;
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
}

export type WorkflowNode = Node<WorkflowCardData, 'workflowCard'>;
export type WorkflowEdge = Edge;

export interface Project {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  color: string;
  updatedAt: string;
  boardColumnOrder?: TaskStatus[];
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface Workspace {
  id: string;
  name: string;
  icon: string;
  color: string;
  description: string;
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

