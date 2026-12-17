import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Link2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useWorkflowStore } from '../store/useWorkflowStore';
import type { CardType, TaskPriority, TaskStatus } from '../types/workflow';
import { getCardCompletion } from '../utils/projectValidation';
import { EdgeInspector } from './EdgeInspector';

const COLOR_SWATCHES = [
  '#6366f1',
  '#8b5cf6',
  '#ec4899',
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#64748b',
];

export function CardInspector() {
  const titleInputRef = useRef<HTMLInputElement>(null);

  const projects = useWorkflowStore((s) => s.projects);
  const activeProjectId = useWorkflowStore((s) => s.activeProjectId);
  const selectedNodeId = useWorkflowStore((s) => s.selectedNodeId);
  const selectedEdgeId = useWorkflowStore((s) => s.selectedEdgeId);
  const focusTitleTick = useWorkflowStore((s) => s.focusTitleTick);
  const lastFocusTickRef = useRef(focusTitleTick);
  const setSelectedNodeId = useWorkflowStore((s) => s.setSelectedNodeId);
  const setSelectedEdgeId = useWorkflowStore((s) => s.setSelectedEdgeId);
  const updateCardData = useWorkflowStore((s) => s.updateCardData);
  const duplicateCard = useWorkflowStore((s) => s.duplicateCard);
  const deleteCard = useWorkflowStore((s) => s.deleteCard);
  const addConnectedCard = useWorkflowStore((s) => s.addConnectedCard);
  const connectNodes = useWorkflowStore((s) => s.connectNodes);
  const deleteEdge = useWorkflowStore((s) => s.deleteEdge);
  const addSubtask = useWorkflowStore((s) => s.addSubtask);
  const toggleSubtask = useWorkflowStore((s) => s.toggleSubtask);
  const deleteSubtask = useWorkflowStore((s) => s.deleteSubtask);
  const undo = useWorkflowStore((s) => s.undo);
  const addToast = useWorkflowStore((s) => s.addToast);

  const [newSubtask, setNewSubtask] = useState('');
  const [newTag, setNewTag] = useState('');
  const [connectTargetId, setConnectTargetId] = useState('');
  const [connectLabel, setConnectLabel] = useState('');

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId),
    [projects, activeProjectId]
  );

  const selectedNode = useMemo(() => {
    if (!selectedNodeId || !activeProject) return null;
    return activeProject.nodes.find((n) => n.id === selectedNodeId) ?? null;
  }, [activeProject, selectedNodeId]);

  useEffect(() => {
    setNewSubtask('');
    setNewTag('');
    setConnectTargetId('');
    setConnectLabel('');
  }, [selectedNodeId]);

  useEffect(() => {
    if (focusTitleTick <= lastFocusTickRef.current) return;
    lastFocusTickRef.current = focusTitleTick;
    if (selectedNode) {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    }
  }, [focusTitleTick, selectedNode]);

  if (!selectedNode && selectedEdgeId) {
    return <EdgeInspector />;
  }

  if (!selectedNode || !activeProject) return null;

  const { data } = selectedNode;

  const incomingEdges = activeProject.edges.filter((e) => e.target === selectedNode.id);
  const outgoingEdges = activeProject.edges.filter((e) => e.source === selectedNode.id);
  const otherCards = activeProject.nodes.filter((n) => n.id !== selectedNode.id);

  const handleAddSubtask = () => {
    if (!newSubtask.trim()) return;
    addSubtask(selectedNode.id, newSubtask);
    setNewSubtask('');
  };

  const handleAddTag = () => {
    const clean = newTag.trim().replace(/^#/, '');
    if (!clean || data.tags.includes(clean)) {
      setNewTag('');
      return;
    }
    updateCardData(selectedNode.id, { tags: [...data.tags, clean] });
    setNewTag('');
  };

  const handleRemoveTag = (tag: string) => {
    updateCardData(selectedNode.id, { tags: data.tags.filter((t) => t !== tag) });
  };

  const handleConnect = () => {
    if (!connectTargetId) return;
    const created = connectNodes(selectedNode.id, connectTargetId, connectLabel);
    if (created) {
      setConnectTargetId('');
      setConnectLabel('');
      addToast({ message: 'Connected workflow cards', type: 'success' });
    }
  };

  const handleDeleteCard = () => {
    const cardTitle = data.title || 'Card';
    deleteCard(selectedNode.id);
    addToast({
      message: `Deleted "${cardTitle}"`,
      type: 'info',
      actionLabel: 'Undo',
      onAction: () => {
        undo();
      },
    });
  };

  return (
    <>
      {/* Mobile Backdrop */}
      <div
        onClick={() => setSelectedNodeId(null)}
        className="fixed inset-0 z-30 bg-slate-900/40 backdrop-blur-[2px] md:hidden"
      />

      <aside className="fixed inset-x-0 bottom-0 z-40 flex max-h-[85dvh] flex-col rounded-t-3xl border-t border-slate-200 bg-white shadow-2xl md:static md:z-10 md:h-full md:max-h-none md:w-[340px] md:shrink-0 md:rounded-none md:border-t-0 md:border-l dark:border-slate-800 dark:bg-slate-900">
        {/* Mobile drag handle indicator */}
        <div className="flex justify-center pt-2.5 md:hidden">
          <div className="h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <span
              className="h-3 w-3 rounded-full"
              style={{ backgroundColor: data.color || '#6366f1' }}
            />
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Edit Workflow Card
            </h2>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => addConnectedCard(selectedNode.id, 'task')}
              title="Add connected next card"
              aria-label="Add connected next card"
              className="rounded-lg p-1.5 text-indigo-600 transition hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/60"
            >
              <Plus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => duplicateCard(selectedNode.id)}
              title="Duplicate card (Ctrl+D)"
              aria-label="Duplicate card"
              className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <Copy className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleDeleteCard}
              title="Delete card"
              aria-label="Delete card"
              className="rounded-lg p-1.5 text-rose-500 transition hover:bg-rose-50 dark:hover:bg-rose-950/50"
            >
              <Trash2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setSelectedNodeId(null)}
              title="Close inspector"
              aria-label="Close inspector"
              className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Form Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-sm">
          {/* Title */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
              Card Title
            </label>
            <input
              ref={titleInputRef}
              type="text"
              value={data.title}
              onChange={(e) => updateCardData(selectedNode.id, { title: e.target.value })}
              placeholder="Enter task or step title..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-indigo-400"
            />
          </div>

          {/* Description */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
              Description
            </label>
            <textarea
              rows={3}
              value={data.description}
              onChange={(e) => updateCardData(selectedNode.id, { description: e.target.value })}
              placeholder="Add details, acceptance criteria, or notes..."
              className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-800 outline-none transition focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          {/* Type & Status Grid */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
                Card Type
              </label>
              <select
                value={data.cardType}
                onChange={(e) =>
                  updateCardData(selectedNode.id, { cardType: e.target.value as CardType })
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="task">Task</option>
                <option value="milestone">Milestone</option>
                <option value="decision">Decision Gate</option>
                <option value="note">Note</option>
              </select>
            </div>

            <div className="min-w-0">
              <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
                Status
              </label>
              <select
                value={data.status}
                onChange={(e) =>
                  updateCardData(selectedNode.id, { status: e.target.value as TaskStatus })
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="todo">To Do</option>
                <option value="in_progress">In Progress</option>
                <option value="review">In Review</option>
                <option value="done">Done</option>
              </select>
            </div>
          </div>

          {/* Priority & Due Date */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
                Priority
              </label>
              <select
                value={data.priority}
                onChange={(e) =>
                  updateCardData(selectedNode.id, { priority: e.target.value as TaskPriority })
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>

            <div className="min-w-0">
              <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
                Due Date
              </label>
              <input
                type="date"
                value={data.dueDate}
                onChange={(e) => updateCardData(selectedNode.id, { dueDate: e.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>

          {/* Assignee */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
              Assignee
            </label>
            <input
              type="text"
              value={data.assignee}
              onChange={(e) => updateCardData(selectedNode.id, { assignee: e.target.value })}
              placeholder="e.g., Arafat, Design Team..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          {/* Accent Color */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-500 dark:text-slate-400">
              Card Color
            </label>
            <div className="flex flex-wrap gap-2">
              {COLOR_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Set card color ${c}`}
                  onClick={() => updateCardData(selectedNode.id, { color: c })}
                  className="flex h-6 w-6 items-center justify-center rounded-full transition hover:scale-110"
                  style={{ backgroundColor: c }}
                >
                  {data.color === c && <Check className="h-3.5 w-3.5 text-white" />}
                </button>
              ))}
            </div>
          </div>

          {/* Subtasks Checklist */}
          <div>
            {(() => {
              const completion = getCardCompletion(data);
              return (
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Subtasks ({data.subtasks.filter((s) => s.done).length}/{data.subtasks.length}
                    {data.subtasks.length > 0 ? ` · ${completion.percent}%` : ''})
                  </label>
                  {completion.hasSubtasks && completion.isComplete && (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                      100% Complete
                    </span>
                  )}
                </div>
              );
            })()}
            <div className="space-y-1.5">
              {data.subtasks.map((st) => (
                <div
                  key={st.id}
                  className="flex items-center gap-2 rounded-xl border border-slate-100 bg-slate-50 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-800/60"
                >
                  <input
                    type="checkbox"
                    checked={st.done}
                    onChange={() => toggleSubtask(selectedNode.id, st.id)}
                    className="h-3.5 w-3.5 rounded accent-indigo-600"
                  />
                  <span
                    className={`flex-1 text-xs ${
                      st.done
                        ? 'text-slate-400 line-through'
                        : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {st.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => deleteSubtask(selectedNode.id, st.id)}
                    aria-label={`Delete subtask ${st.title}`}
                    className="text-slate-400 hover:text-rose-500"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-1.5">
              <input
                type="text"
                value={newSubtask}
                onChange={(e) => setNewSubtask(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddSubtask()}
                placeholder="Add a subtask..."
                className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <button
                type="button"
                onClick={handleAddSubtask}
                aria-label="Add subtask"
                className="flex items-center justify-center rounded-xl bg-indigo-600 px-2.5 text-white transition hover:bg-indigo-700"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Tags */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-500 dark:text-slate-400">
              Tags
            </label>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {data.tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                >
                  #{tag}
                  <button
                    type="button"
                    onClick={() => handleRemoveTag(tag)}
                    aria-label={`Remove tag ${tag}`}
                    className="hover:text-rose-500"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddTag()}
                placeholder="Add tag & press Enter"
                className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <button
                type="button"
                onClick={handleAddTag}
                className="rounded-xl border border-slate-200 px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Add
              </button>
            </div>
          </div>

          {/* Connections / Dependencies */}
          <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="mb-2 flex items-center justify-between">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <Link2 className="h-3.5 w-3.5" />
                Connections ({incomingEdges.length + outgoingEdges.length})
              </label>
            </div>

            {(incomingEdges.length > 0 || outgoingEdges.length > 0) && (
              <div className="mb-3 space-y-1.5">
                {incomingEdges.map((edge) => {
                  const peer = activeProject.nodes.find((n) => n.id === edge.source);
                  return (
                    <div
                      key={edge.id}
                      className="flex items-center gap-1.5 rounded-xl border border-slate-100 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-800/60"
                    >
                      <span className="shrink-0 text-[10px] font-semibold uppercase text-slate-400">
                        From
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedEdgeId(edge.id)}
                        className="min-w-0 flex-1 truncate text-left font-medium text-slate-700 hover:text-indigo-600 dark:text-slate-200 dark:hover:text-indigo-300"
                        title="Click to edit connection"
                      >
                        {peer?.data.title ?? 'Card'}
                        {typeof edge.label === 'string' && edge.label ? ` · ${edge.label}` : ''}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteEdge(edge.id)}
                        aria-label="Remove incoming connection"
                        className="text-slate-400 hover:text-rose-500"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}

                {outgoingEdges.map((edge) => {
                  const peer = activeProject.nodes.find((n) => n.id === edge.target);
                  return (
                    <div
                      key={edge.id}
                      className="flex items-center gap-1.5 rounded-xl border border-slate-100 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-800/60"
                    >
                      <ArrowRight className="h-3 w-3 shrink-0 text-indigo-500" />
                      <button
                        type="button"
                        onClick={() => setSelectedEdgeId(edge.id)}
                        className="min-w-0 flex-1 truncate text-left font-medium text-slate-700 hover:text-indigo-600 dark:text-slate-200 dark:hover:text-indigo-300"
                        title="Click to edit connection"
                      >
                        {peer?.data.title ?? 'Card'}
                        {typeof edge.label === 'string' && edge.label ? ` · ${edge.label}` : ''}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteEdge(edge.id)}
                        aria-label="Remove outgoing connection"
                        className="text-slate-400 hover:text-rose-500"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {otherCards.length > 0 && (
              <div className="space-y-1.5">
                <select
                  value={connectTargetId}
                  aria-label="Select card to connect to"
                  onChange={(e) => setConnectTargetId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="">Connect to another card...</option>
                  {otherCards.map((card) => (
                    <option key={card.id} value={card.id}>
                      {card.data.title || 'Untitled Card'}
                    </option>
                  ))}
                </select>
                {connectTargetId && (
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={connectLabel}
                      onChange={(e) => setConnectLabel(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleConnect()}
                      placeholder="Optional label (e.g., Next)"
                      className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={handleConnect}
                      className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700"
                    >
                      Link
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </aside>
    </>
  );
}
