import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  Link2,
  Pin,
  Plus,
  Target,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  CARD_TEMPLATE_LIST,
  getCardTemplate,
  getStatusLabelForCard,
  NOTE_TONE_META,
} from '../config/cardTemplates';
import { translateUiString } from '../i18n/bnDictionary';
import { CARD_TYPE_LABELS_I18N, useT } from '../i18n/translations';
import { useWorkflowStore } from '../store/useWorkflowStore';
import type { TaskStatus } from '../types/workflow';
import { getCardCompletion, isOverdue } from '../utils/projectValidation';
import { getEffectivePermissions } from '../utils/shareLink';
import { CardCategoryFields } from './CardCategoryFields';
import { EdgeInspector } from './EdgeInspector';

const STATUS_KEYS: TaskStatus[] = ['todo', 'in_progress', 'review', 'done'];

export function CardInspector() {
  const titleInputRef = useRef<HTMLInputElement>(null);
  const { language, n } = useT();
  const tr = (text: string) => translateUiString(text, language);

  const projects = useWorkflowStore((s) => s.projects);
  const activeProjectId = useWorkflowStore((s) => s.activeProjectId);
  const selectedNodeId = useWorkflowStore((s) => s.selectedNodeId);
  const selectedEdgeId = useWorkflowStore((s) => s.selectedEdgeId);
  const inspectorOpen = useWorkflowStore((s) => s.inspectorOpen);
  const sharedSession = useWorkflowStore((s) => s.sharedSession);
  const viewOnlyMode = useWorkflowStore((s) => s.viewOnlyMode);
  const focusTitleTick = useWorkflowStore((s) => s.focusTitleTick);
  const lastFocusTickRef = useRef(focusTitleTick);
  const setSelectedNodeId = useWorkflowStore((s) => s.setSelectedNodeId);
  const setSelectedEdgeId = useWorkflowStore((s) => s.setSelectedEdgeId);
  const updateCardData = useWorkflowStore((s) => s.updateCardData);
  const duplicateCard = useWorkflowStore((s) => s.duplicateCard);
  const deleteCard = useWorkflowStore((s) => s.deleteCard);
  const openCreateCardModal = useWorkflowStore((s) => s.openCreateCardModal);
  const connectNodes = useWorkflowStore((s) => s.connectNodes);
  const deleteEdge = useWorkflowStore((s) => s.deleteEdge);
  const addSubtask = useWorkflowStore((s) => s.addSubtask);
  const toggleSubtask = useWorkflowStore((s) => s.toggleSubtask);
  const deleteSubtask = useWorkflowStore((s) => s.deleteSubtask);
  const undo = useWorkflowStore((s) => s.undo);
  const addToast = useWorkflowStore((s) => s.addToast);

  const [connectTargetId, setConnectTargetId] = useState('');
  const [connectLabel, setConnectLabel] = useState('');

  const perms = getEffectivePermissions(sharedSession, viewOnlyMode);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId),
    [projects, activeProjectId]
  );

  const selectedNode = useMemo(() => {
    if (!selectedNodeId || !activeProject) return null;
    return activeProject.nodes.find((n) => n.id === selectedNodeId) ?? null;
  }, [activeProject, selectedNodeId]);

  useEffect(() => {
    setConnectTargetId('');
    setConnectLabel('');
  }, [selectedNodeId]);

  useEffect(() => {
    if (!inspectorOpen) return;
    if (focusTitleTick <= lastFocusTickRef.current) return;
    lastFocusTickRef.current = focusTitleTick;
    if (selectedNode && perms.allowEditCards) {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    }
  }, [focusTitleTick, inspectorOpen, selectedNode, perms.allowEditCards]);

  if ((!perms.allowInspectDetails && !perms.allowEditCards) || !inspectorOpen) {
    return null;
  }

  if (!selectedNode && selectedEdgeId) {
    return <EdgeInspector />;
  }

  if (!selectedNode || !activeProject) return null;

  const { data } = selectedNode;
  const activeTpl = getCardTemplate(data.cardType);
  const TypeIcon = activeTpl.Icon;

  const incomingEdges = activeProject.edges.filter((e) => e.target === selectedNode.id);
  const outgoingEdges = activeProject.edges.filter((e) => e.source === selectedNode.id);
  const otherCards = activeProject.nodes.filter((n) => n.id !== selectedNode.id);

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

  if (!perms.allowEditCards) {
    const canInteractive = perms.allowInteractiveCheck;
    const completion = getCardCompletion(data);
    const noteMeta = NOTE_TONE_META[data.noteTone ?? 'info'];
    const overdue = activeTpl.usesDueDate && isOverdue(data.dueDate, data.status);
    const subtasks = data.subtasks ?? [];
    const keyFindings = data.keyFindings ?? [];
    const organizedItems = data.organizedItems ?? [];
    const decisionOptions = data.decisionOptions ?? [];
    const links = data.links ?? [];
    const tags = data.tags ?? [];

    return (
      <>
        <div
          onClick={() => setSelectedNodeId(null)}
          className="fixed inset-0 z-30 bg-slate-900/40 backdrop-blur-[2px] md:hidden"
        />

        <aside className="fixed inset-x-0 bottom-0 z-40 flex max-h-[85dvh] flex-col rounded-t-3xl border-t border-slate-200 bg-white shadow-2xl md:static md:z-10 md:h-full md:max-h-none md:w-[348px] md:shrink-0 md:rounded-none md:border-t-0 md:border-l dark:border-slate-800 dark:bg-slate-900">
          <div className="flex justify-center pt-2.5 md:hidden">
            <div className="h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
          </div>

          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
            <div className="flex min-w-0 items-center gap-2">
              <TypeIcon
                className="h-4 w-4 shrink-0"
                style={{ color: data.color || activeTpl.defaultColor }}
              />
              <h2 className="font-display truncate text-sm font-bold text-slate-900 dark:text-white">
                {activeTpl.label} Details
              </h2>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <Eye className="h-2.5 w-2.5" />
                {canInteractive ? 'Review' : 'Read-Only'}
              </span>
            </div>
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

          <div className="flex-1 space-y-4 overflow-y-auto p-4 text-sm">
            <div>
              <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {data.cardType === 'milestone' && data.phaseLabel
                    ? data.phaseLabel
                    : activeTpl.shortLabel}
                </span>
                {data.cardType === 'note' && (
                  <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${noteMeta.badge}`}>
                    {noteMeta.label}
                  </span>
                )}
                {data.cardType === 'note' && data.pinned && (
                  <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-900/60 dark:text-amber-300">
                    <Pin className="h-2.5 w-2.5" />
                    Pinned
                  </span>
                )}
                {activeTpl.usesPriority && (
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold capitalize text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {data.priority} priority
                  </span>
                )}
                {data.cardType === 'task' && data.estimate && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <Clock className="h-2.5 w-2.5" />
                    {data.estimate}
                  </span>
                )}
                {data.cardType === 'research' && data.confidence && (
                  <span className="rounded-md bg-violet-50 px-2 py-0.5 text-[10px] font-semibold capitalize text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                    {data.confidence} confidence
                  </span>
                )}
                {data.cardType === 'organize' && data.hubCategory && (
                  <span className="rounded-md bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                    {data.hubCategory}
                  </span>
                )}
                {data.cardType === 'decision' && data.decisionImpact && (
                  <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-semibold capitalize text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                    {data.decisionImpact} impact
                  </span>
                )}
              </div>

              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {data.title || 'Untitled Card'}
              </h3>
            </div>

            {/* Status */}
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
                Status
              </label>
              {canInteractive ? (
                <select
                  value={data.status}
                  onChange={(e) =>
                    updateCardData(selectedNode.id, { status: e.target.value as TaskStatus })
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-indigo-400"
                >
                  {STATUS_KEYS.map((statusKey) => (
                    <option key={statusKey} value={statusKey}>
                      {activeTpl.statusLabels[statusKey]}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-200">
                  {getStatusLabelForCard(data.cardType, data.status)}
                </div>
              )}
            </div>

            {data.cardType === 'research' && data.researchQuestion && (
              <div className="rounded-xl border border-violet-200/70 bg-violet-50/70 px-3 py-2 text-xs italic leading-relaxed text-violet-900 dark:border-violet-800/60 dark:bg-violet-950/35 dark:text-violet-200">
                “{data.researchQuestion}”
              </div>
            )}

            {data.cardType === 'milestone' && data.milestoneMetric && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/75 px-3 py-2 text-xs font-semibold text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-200">
                <Target className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>{data.milestoneMetric}</span>
              </div>
            )}

            {data.description && (
              <div>
                <span className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {activeTpl.descriptionLabel}
                </span>
                <p className="whitespace-pre-wrap rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-200">
                  {data.description}
                </p>
              </div>
            )}

            {/* Owner & Due Date */}
            {(data.assignee || (activeTpl.usesDueDate && data.dueDate)) && (
              <div className="grid grid-cols-2 gap-2.5">
                {data.assignee && (
                  <div className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/50">
                    <span className="mb-0.5 block text-[10px] font-semibold uppercase text-slate-400">
                      {activeTpl.assigneeLabel}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                      <User className="h-3 w-3 text-slate-400" />
                      {data.assignee}
                    </span>
                  </div>
                )}
                {activeTpl.usesDueDate && data.dueDate && (
                  <div className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/50">
                    <span className="mb-0.5 block text-[10px] font-semibold uppercase text-slate-400">
                      {activeTpl.dueDateLabel}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                        overdue
                          ? 'text-rose-500 dark:text-rose-400'
                          : 'text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      <Calendar className="h-3 w-3" />
                      {data.dueDate}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Research Findings */}
            {data.cardType === 'research' && keyFindings.length > 0 && (
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Key Findings ({keyFindings.length})
                </span>
                <div className="space-y-1.5">
                  {keyFindings.map((finding, idx) => (
                    <div
                      key={`${idx}-${finding}`}
                      className="flex items-start gap-2 rounded-xl border border-violet-100 bg-violet-50/50 px-2.5 py-1.5 text-xs text-slate-700 dark:border-violet-900/40 dark:bg-violet-950/20 dark:text-slate-200"
                    >
                      <span
                        className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: data.color || '#8b5cf6' }}
                      />
                      <span>{finding}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Organize Items */}
            {data.cardType === 'organize' && organizedItems.length > 0 && (
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Organized Items ({organizedItems.length})
                </span>
                <div className="space-y-1.5">
                  {organizedItems.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-teal-100 bg-teal-50/50 px-2.5 py-1.5 dark:border-teal-900/40 dark:bg-teal-950/20"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                          {item.label}
                        </span>
                        {item.group && (
                          <span className="rounded bg-teal-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-teal-700 dark:bg-teal-900/60 dark:text-teal-300">
                            {item.group}
                          </span>
                        )}
                      </div>
                      {item.detail && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {item.detail}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Decision Options */}
            {data.cardType === 'decision' && decisionOptions.length > 0 && (
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Decision Options {data.decisionOutcome ? `· Chosen: ${data.decisionOutcome}` : ''}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {decisionOptions.map((opt) => {
                    const selected = data.decisionOutcome === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        disabled={!canInteractive}
                        onClick={() => {
                          if (canInteractive) {
                            updateCardData(selectedNode.id, {
                              decisionOutcome: selected ? '' : opt,
                            });
                          }
                        }}
                        className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-semibold transition ${
                          selected
                            ? 'border-amber-500 bg-amber-500 text-white'
                            : canInteractive
                            ? 'border-slate-200 bg-slate-50 text-slate-700 hover:border-amber-400 hover:bg-amber-50/70 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-amber-500 dark:hover:bg-amber-950/50'
                            : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {selected && <Check className="h-3 w-3" />}
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Checklist (Task / Milestone / Decision) */}
            {activeTpl.usesSubtasks && subtasks.length > 0 && (
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                    {activeTpl.subtasksLabel} ({completion.doneCount}/{completion.totalCount} ·{' '}
                    {completion.percent}%)
                  </span>
                </div>
                <div className="space-y-1.5">
                  {subtasks.map((st) => (
                    <label
                      key={st.id}
                      className={`flex items-center gap-2 rounded-xl border border-slate-100 bg-slate-50 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-800/60 ${
                        canInteractive ? 'cursor-pointer' : 'cursor-default'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={st.done}
                        disabled={!canInteractive}
                        onChange={() => {
                          if (canInteractive) toggleSubtask(selectedNode.id, st.id);
                        }}
                        className="h-3.5 w-3.5 rounded accent-indigo-600 disabled:cursor-default"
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
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Links */}
            {activeTpl.usesLinks && links.length > 0 && (
              <div>
                <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <Link2 className="h-3.5 w-3.5" />
                  Reference Links ({links.length})
                </span>
                <div className="space-y-1.5">
                  {links.map((lk) => (
                    <a
                      key={lk.id}
                      href={lk.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1.5 rounded-xl border border-slate-100 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-indigo-600 transition hover:bg-indigo-50 dark:border-slate-800 dark:bg-slate-800/60 dark:text-indigo-400 dark:hover:border-indigo-800/70 dark:hover:bg-indigo-950/60"
                    >
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{lk.label}</span>
                    </a>
                  ))}
                </div>
              </div>
            )}

            {/* Tags */}
            {tags.length > 0 && (
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Tags
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-lg bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Connections (Jump only, no edit/delete) */}
            {(incomingEdges.length > 0 || outgoingEdges.length > 0) && (
              <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                <span className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <Link2 className="h-3.5 w-3.5" />
                  {tr('Connections')} ({n(incomingEdges.length + outgoingEdges.length)})
                </span>
                <div className="space-y-1.5">
                  {incomingEdges.map((edge) => {
                    const peer = activeProject.nodes.find((n) => n.id === edge.source);
                    return (
                      <button
                        key={edge.id}
                        type="button"
                        onClick={() => peer && setSelectedNodeId(peer.id)}
                        className="flex w-full items-center gap-1.5 rounded-xl border border-slate-100 bg-slate-50 px-2.5 py-1.5 text-left text-xs transition hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-800/60 dark:hover:border-indigo-500/70 dark:hover:bg-slate-800"
                      >
                        <span className="shrink-0 text-[10px] font-semibold uppercase text-slate-400">
                          {language === 'bn' ? 'থেকে' : 'From'}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-medium text-slate-700 dark:text-slate-200">
                          {peer?.data.title ?? 'Card'}
                          {typeof edge.label === 'string' && edge.label ? ` · ${edge.label}` : ''}
                        </span>
                      </button>
                    );
                  })}
                  {outgoingEdges.map((edge) => {
                    const peer = activeProject.nodes.find((n) => n.id === edge.target);
                    return (
                      <button
                        key={edge.id}
                        type="button"
                        onClick={() => peer && setSelectedNodeId(peer.id)}
                        className="flex w-full items-center gap-1.5 rounded-xl border border-slate-100 bg-slate-50 px-2.5 py-1.5 text-left text-xs transition hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-800/60 dark:hover:border-indigo-500/70 dark:hover:bg-slate-800"
                      >
                        <ArrowRight className="h-3 w-3 shrink-0 text-indigo-500" />
                        <span className="min-w-0 flex-1 truncate font-medium text-slate-700 dark:text-slate-200">
                          {peer?.data.title ?? 'Card'}
                          {typeof edge.label === 'string' && edge.label ? ` · ${edge.label}` : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </aside>
      </>
    );
  }

  return (
    <>
      {/* Mobile Backdrop */}
      <div
        onClick={() => setSelectedNodeId(null)}
        className="fixed inset-0 z-30 bg-slate-900/40 backdrop-blur-[2px] md:hidden"
      />

      <aside className="fixed inset-x-0 bottom-0 z-40 flex max-h-[85dvh] flex-col rounded-t-3xl border-t border-slate-200 bg-white shadow-2xl md:static md:z-10 md:h-full md:max-h-none md:w-[348px] md:shrink-0 md:rounded-none md:border-t-0 md:border-l dark:border-slate-800 dark:bg-slate-900">
        {/* Mobile drag handle indicator */}
        <div className="flex justify-center pt-2.5 md:hidden">
          <div className="h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="h-3 w-3 shrink-0 rounded-full"
              style={{ backgroundColor: data.color || activeTpl.defaultColor }}
            />
            <h2 className="font-display truncate text-sm font-bold text-slate-900 dark:text-white">
              {language === 'bn'
                ? `${CARD_TYPE_LABELS_I18N.bn[data.cardType]} এডিট করুন`
                : `Edit ${activeTpl.label}`}
            </h2>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => openCreateCardModal({ connectFromNodeId: selectedNode.id })}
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
          {/* 6-Category Template Switcher */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-500 dark:text-slate-400">
              {tr('Card Category')}
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {CARD_TEMPLATE_LIST.map((tpl) => {
                const Icon = tpl.Icon;
                const active = data.cardType === tpl.type;
                return (
                  <button
                    key={tpl.type}
                    type="button"
                    onClick={() => updateCardData(selectedNode.id, { cardType: tpl.type })}
                    className={`flex flex-col items-center gap-1 rounded-xl border px-1.5 py-2 text-[11px] font-semibold transition ${
                      active
                        ? 'border-indigo-500 bg-indigo-50/70 text-indigo-700 ring-1 ring-indigo-500/30 dark:border-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-200'
                        : 'border-slate-200/80 bg-slate-50/70 text-slate-600 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:border-slate-700 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" style={{ color: tpl.defaultColor }} />
                    <span className="truncate">{CARD_TYPE_LABELS_I18N[language][tpl.type]}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-[11px] leading-snug text-slate-400 dark:text-slate-500">
              {tr(activeTpl.tagline)}
            </p>
          </div>

          <div className="h-px bg-slate-100 dark:bg-slate-800" />

          {/* Category-Tailored Inputs & Settings */}
          <CardCategoryFields
            data={data}
            onPatch={(patch) => updateCardData(selectedNode.id, patch)}
            mode="edit"
            resetKey={selectedNode.id}
            titleInputRef={titleInputRef}
            onAddSubtask={(title) => addSubtask(selectedNode.id, title)}
            onToggleSubtask={(subtaskId) => toggleSubtask(selectedNode.id, subtaskId)}
            onDeleteSubtask={(subtaskId) => deleteSubtask(selectedNode.id, subtaskId)}
          />

          {/* Connections / Dependencies */}
          <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="mb-2 flex items-center justify-between">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <Link2 className="h-3.5 w-3.5" />
                {tr('Connections')} ({n(incomingEdges.length + outgoingEdges.length)})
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
                        {language === 'bn' ? 'থেকে' : 'From'}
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
                        className="text-slate-400 transition hover:text-rose-500 dark:hover:text-rose-400"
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
                        className="text-slate-400 transition hover:text-rose-500 dark:hover:text-rose-400"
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
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:focus:border-indigo-400"
                >
                  <option value="">{tr('Connect to another card...')}</option>
                  {otherCards.map((card) => (
                    <option key={card.id} value={card.id}>
                      {card.data.title || (language === 'bn' ? 'শিরোনামহীন কার্ড' : 'Untitled Card')}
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
                      placeholder={
                        language === 'bn'
                          ? 'ঐচ্ছিক লেবেল (যেমন: পরবর্তী)'
                          : 'Optional label (e.g., Next)'
                      }
                      className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-indigo-400"
                    />
                    <button
                      type="button"
                      onClick={handleConnect}
                      className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700 dark:hover:bg-indigo-500"
                    >
                      {tr('Link')}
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
