import { memo, useContext } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import {
  Calendar,
  CheckCircle2,
  CheckSquare,
  Flag,
  GitBranch,
  Plus,
  Sparkles,
  StickyNote,
  User,
} from 'lucide-react';
import { useWorkflowStore } from '../store/useWorkflowStore';
import type { CardType, TaskPriority, TaskStatus, WorkflowNode } from '../types/workflow';
import { getCardCompletion, getInitials, isOverdue } from '../utils/projectValidation';
import { WorkflowProgressContext } from '../utils/workflowProgressContext';

const STATUS_META: Record<TaskStatus, { label: string; badge: string }> = {
  todo: {
    label: 'To Do',
    badge: 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700',
  },
  in_progress: {
    label: 'In Progress',
    badge: 'bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60',
  },
  review: {
    label: 'In Review',
    badge: 'bg-amber-50 text-amber-700 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-900/60',
  },
  done: {
    label: 'Done',
    badge: 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60',
  },
};

const PRIORITY_DOT: Record<TaskPriority, string> = {
  low: 'bg-slate-400',
  medium: 'bg-sky-500',
  high: 'bg-amber-500',
  urgent: 'bg-rose-500',
};

const TYPE_META: Record<CardType, { label: string; Icon: typeof CheckSquare }> = {
  task: { label: 'Task', Icon: CheckSquare },
  milestone: { label: 'Milestone', Icon: Flag },
  decision: { label: 'Decision', Icon: GitBranch },
  note: { label: 'Note', Icon: StickyNote },
};

function WorkflowCardNodeComponent({ id, data, selected }: NodeProps<WorkflowNode>) {
  const layoutDirection = useWorkflowStore((s) => s.layoutDirection);
  const addConnectedCard = useWorkflowStore((s) => s.addConnectedCard);
  const cycleCardStatus = useWorkflowStore((s) => s.cycleCardStatus);
  const progressCtx = useContext(WorkflowProgressContext);

  const statusInfo = STATUS_META[data.status] ?? STATUS_META.todo;
  const typeInfo = TYPE_META[data.cardType] ?? TYPE_META.task;
  const TypeIcon = typeInfo.Icon;
  const priorityDot = PRIORITY_DOT[data.priority] ?? PRIORITY_DOT.medium;

  const completion = progressCtx.completionByNodeId.get(id) ?? getCardCompletion(data);
  const upstream = progressCtx.upstreamByNodeId.get(id);
  const isComplete = completion.isComplete;
  const isFocusUnlocked = Boolean(upstream?.isFocusUnlocked);
  const totalSubtasks = completion.totalCount;
  const completedSubtasks = completion.doneCount;
  const progressPct = completion.percent;
  const overdue = isOverdue(data.dueDate, data.status);
  const tags = data.tags ?? [];

  return (
    <div
      className={`group relative w-[264px] rounded-2xl border bg-white text-slate-800 shadow-sm transition-[border-color,box-shadow] duration-150 dark:bg-slate-900 dark:text-slate-100 ${
        selected
          ? 'border-indigo-500 ring-4 ring-indigo-500/20 shadow-lg'
          : isFocusUnlocked
          ? 'mizwork-card-focus-glow border-emerald-400/90 dark:border-emerald-500/80'
          : isComplete
          ? 'border-emerald-300/85 hover:border-emerald-400 hover:shadow-md dark:border-emerald-800/80 dark:hover:border-emerald-700'
          : 'border-slate-200/90 hover:border-slate-300 hover:shadow-md dark:border-slate-800 dark:hover:border-slate-700'
      }`}
    >
      {/* Top Color Accent */}
      <div
        className="h-1.5 w-full rounded-t-2xl"
        style={{ backgroundColor: data.color || '#6366f1' }}
      />

      {/* Handles on all 4 sides — all type="source" for React Flow ConnectionMode.Loose */}
      <Handle type="source" position={Position.Left} id="left" />
      <Handle type="source" position={Position.Right} id="right" />
      <Handle type="source" position={Position.Top} id="top" />
      <Handle type="source" position={Position.Bottom} id="bottom" />

      {/* 1-Click Quick-Add Connected Step */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          addConnectedCard(id, 'task');
        }}
        title="Add connected next card"
        aria-label="Add connected next card"
        className={`nodrag nopan absolute z-10 flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-indigo-600 shadow-md transition hover:scale-110 hover:bg-indigo-600 hover:text-white dark:border-slate-700 dark:bg-slate-800 dark:text-indigo-400 dark:hover:bg-indigo-500 dark:hover:text-white ${
          selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
        } ${
          layoutDirection === 'LR'
            ? 'top-3 -right-8'
            : '-bottom-8 right-3'
        }`}
      >
        <Plus className="h-3.5 w-3.5" />
      </button>

      <div className="p-3.5">
        {/* Header Row: Type + Focus/Done Badge + Clickable Status Badge */}
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <TypeIcon className="h-3.5 w-3.5 shrink-0" style={{ color: data.color || '#6366f1' }} />
            <span className="truncate">{typeInfo.label}</span>
            {isFocusUnlocked && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold tracking-normal text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                Focus
              </span>
            )}
            {!isFocusUnlocked && isComplete && (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold tracking-normal text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                <Sparkles className="h-2.5 w-2.5" />
                100%
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              cycleCardStatus(id);
            }}
            title="Click to cycle status"
            className={`nodrag nopan inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold transition active:scale-95 ${statusInfo.badge}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${priorityDot}`} />
            {statusInfo.label}
          </button>
        </div>

        {/* Title */}
        <h3 className="font-display text-[14px] font-bold leading-snug text-slate-900 dark:text-white">
          {data.title || 'Untitled Card'}
        </h3>

        {/* Description */}
        {data.description && (
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {data.description}
          </p>
        )}

        {/* Subtask Progress */}
        {totalSubtasks > 0 && (
          <div className="mt-3">
            <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <CheckCircle2
                  className={`h-3 w-3 ${isComplete ? 'text-emerald-500' : 'text-slate-400'}`}
                />
                Subtasks
              </span>
              <span className={isComplete ? 'font-bold text-emerald-600 dark:text-emerald-400' : ''}>
                {completedSubtasks}/{totalSubtasks} · {progressPct}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full transition-[width,background-color] duration-300"
                style={{
                  width: `${progressPct}%`,
                  backgroundColor: isComplete ? '#10b981' : data.color || '#6366f1',
                }}
              />
            </div>
          </div>
        )}

        {/* Tags */}
        {tags.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1">
            {tags.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
              >
                #{tag}
              </span>
            ))}
            {tags.length > 3 && (
              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                +{tags.length - 3}
              </span>
            )}
          </div>
        )}

        {/* Footer: Assignee & Due Date */}
        {(data.assignee || data.dueDate) && (
          <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <div className="flex items-center gap-1.5 truncate">
              {data.assignee ? (
                <>
                  <span
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
                    style={{ backgroundColor: data.color || '#6366f1' }}
                  >
                    {getInitials(data.assignee)}
                  </span>
                  <span className="truncate font-medium">{data.assignee}</span>
                </>
              ) : (
                <span className="inline-flex items-center gap-1 opacity-60">
                  <User className="h-3 w-3" /> Unassigned
                </span>
              )}
            </div>
            {data.dueDate && (
              <span
                className={`inline-flex shrink-0 items-center gap-1 font-medium ${
                  overdue ? 'font-semibold text-rose-500 dark:text-rose-400' : ''
                }`}
              >
                <Calendar className="h-3 w-3" />
                {data.dueDate}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export const WorkflowCardNode = memo(WorkflowCardNodeComponent);
