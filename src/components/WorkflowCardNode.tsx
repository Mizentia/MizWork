import { memo, useContext } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FileText,
  Info,
  Lightbulb,
  Link2,
  Pin,
  Plus,
  Sparkles,
  Target,
  User,
} from 'lucide-react';
import {
  getCardTemplate,
  getStatusLabelForCard,
  NOTE_TONE_META,
} from '../config/cardTemplates';
import { translateUiString } from '../i18n/bnDictionary';
import { CARD_TYPE_LABELS_I18N, STATUS_LABELS_I18N, useT } from '../i18n/translations';
import { useWorkflowStore } from '../store/useWorkflowStore';
import type { NoteTone, TaskPriority, TaskStatus, WorkflowNode } from '../types/workflow';
import { getCardCompletion, getInitials, isOverdue } from '../utils/projectValidation';
import { getEffectivePermissions } from '../utils/shareLink';
import { WorkflowProgressContext } from '../utils/workflowProgressContext';

const STATUS_BADGE_STYLES: Record<TaskStatus, string> = {
  todo: 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700',
  in_progress:
    'bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60',
  review:
    'bg-amber-50 text-amber-700 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-900/60',
  done: 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60',
};

const PRIORITY_DOT: Record<TaskPriority, string> = {
  low: 'bg-slate-400',
  medium: 'bg-sky-500',
  high: 'bg-amber-500',
  urgent: 'bg-rose-500',
};

const NOTE_TONE_ICONS: Record<NoteTone, typeof Info> = {
  info: Info,
  tip: Lightbulb,
  warning: AlertTriangle,
  spec: FileText,
};

const LEVEL_BADGE_STYLE = {
  low: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  medium: 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
  high: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
} as const;

function WorkflowCardNodeComponent({ id, data, selected }: NodeProps<WorkflowNode>) {
  const layoutDirection = useWorkflowStore((s) => s.layoutDirection);
  const sharedSession = useWorkflowStore((s) => s.sharedSession);
  const viewOnlyMode = useWorkflowStore((s) => s.viewOnlyMode);
  const expandAllCards = useWorkflowStore((s) => s.expandAllCards);
  const cardExpandOverride = useWorkflowStore((s) => s.expandedCardIds[id]);
  const toggleCardExpanded = useWorkflowStore((s) => s.toggleCardExpanded);
  const openCreateCardModal = useWorkflowStore((s) => s.openCreateCardModal);
  const cycleCardStatus = useWorkflowStore((s) => s.cycleCardStatus);
  const toggleSubtask = useWorkflowStore((s) => s.toggleSubtask);
  const updateCardData = useWorkflowStore((s) => s.updateCardData);
  const progressCtx = useContext(WorkflowProgressContext);

  const perms = getEffectivePermissions(sharedSession, viewOnlyMode);
  const canInteractive = perms.allowEditCards || perms.allowInteractiveCheck;
  const canExpandCards = !sharedSession || Boolean(perms.allowExpandedCards);
  const isExpanded =
    canExpandCards &&
    (typeof cardExpandOverride === 'boolean' ? cardExpandOverride : expandAllCards);

  const tpl = getCardTemplate(data.cardType);
  const { language, n } = useT();
  const tr = (text: string) => translateUiString(text, language);
  const TypeIcon = tpl.Icon;
  const accentColor = data.color || tpl.defaultColor;
  const statusBadgeStyle = STATUS_BADGE_STYLES[data.status] ?? STATUS_BADGE_STYLES.todo;
  const statusLabel =
    language === 'bn'
      ? STATUS_LABELS_I18N.bn[data.status]
      : getStatusLabelForCard(data.cardType, data.status);
  const priorityDot = PRIORITY_DOT[data.priority] ?? PRIORITY_DOT.medium;

  const completion = progressCtx.completionByNodeId.get(id) ?? getCardCompletion(data);
  const upstream = progressCtx.upstreamByNodeId.get(id);
  const isComplete = completion.isComplete;
  const isFocusUnlocked = Boolean(upstream?.isFocusUnlocked);
  const totalSubtasks = completion.totalCount;
  const completedSubtasks = completion.doneCount;
  const progressPct = completion.percent;
  const overdue = tpl.usesDueDate && isOverdue(data.dueDate, data.status);

  const tags = data.tags ?? [];
  const subtasks = data.subtasks ?? [];
  const keyFindings = data.keyFindings ?? [];
  const organizedItems = data.organizedItems ?? [];
  const decisionOptions = data.decisionOptions ?? [];
  const links = data.links ?? [];

  const isNote = data.cardType === 'note';
  const isResearch = data.cardType === 'research';
  const isOrganize = data.cardType === 'organize';
  const isMilestone = data.cardType === 'milestone';
  const isDecision = data.cardType === 'decision';
  const isTask = data.cardType === 'task' || !isNote && !isResearch && !isOrganize && !isMilestone && !isDecision;

  const hasExpandableDetails =
    subtasks.length > 3 ||
    tags.length > 3 ||
    keyFindings.length > 3 ||
    organizedItems.length > 3 ||
    decisionOptions.length > 4 ||
    (isNote ? links.length > 2 : links.length > 0) ||
    (data.description?.trim().length ?? 0) > (isNote ? 130 : 70) ||
    (data.milestoneMetric?.trim().length ?? 0) > 55 ||
    subtasks.some((st) => st.title.length > 26) ||
    organizedItems.some((item) => item.label.length > 24 || (item.detail?.length ?? 0) > 26);

  const visibleFindings = isExpanded ? keyFindings : keyFindings.slice(0, 3);
  const visibleOrganizedItems = isExpanded ? organizedItems : organizedItems.slice(0, 3);
  const visibleDecisionOptions = isExpanded ? decisionOptions : decisionOptions.slice(0, 4);
  const visibleSubtasks = isExpanded ? subtasks : subtasks.slice(0, 3);
  const visibleNoteLinks = isExpanded ? links : links.slice(0, 2);
  const visibleTags = isExpanded ? tags : tags.slice(0, 3);

  const noteTone = data.noteTone ?? 'info';
  const noteMeta = NOTE_TONE_META[noteTone];
  const NoteToneIcon = NOTE_TONE_ICONS[noteTone];

  const surfaceClass = isNote
    ? `${noteMeta.surface} ${selected ? '' : noteMeta.border}`
    : 'bg-white dark:bg-slate-900';

  const frameBorderClass = selected
    ? 'border-indigo-500 ring-4 ring-indigo-500/20 shadow-lg'
    : isFocusUnlocked
    ? 'mizwork-card-focus-glow border-emerald-400/90 dark:border-emerald-500/80'
    : isComplete
    ? 'border-emerald-300/85 hover:border-emerald-400 hover:shadow-md dark:border-emerald-800/80 dark:hover:border-emerald-700'
    : isDecision
    ? 'border-2 border-dashed border-amber-300/90 hover:border-amber-400 hover:shadow-md dark:border-amber-700/70 dark:hover:border-amber-600'
    : isNote
    ? `${noteMeta.border} hover:shadow-md`
    : 'border-slate-200/90 hover:border-slate-300 hover:shadow-md dark:border-slate-800 dark:hover:border-slate-700';

  const leftStripeStyle =
    isResearch || isNote
      ? { borderLeftWidth: '4px', borderLeftColor: accentColor }
      : undefined;

  return (
    <div
      style={leftStripeStyle}
      className={`group relative w-[264px] rounded-2xl border text-slate-800 shadow-sm transition-[border-color,box-shadow] duration-150 dark:text-slate-100 ${surfaceClass} ${frameBorderClass}`}
    >
      {/* Top Color Accent (for Task, Organize, Milestone, Decision — omitted for left-striped Research & Note) */}
      {!isResearch && !isNote && (
        <div
          className={`${isMilestone ? 'h-2' : 'h-1.5'} w-full rounded-t-2xl`}
          style={{ backgroundColor: accentColor }}
        />
      )}

      {/* Handles on all 4 sides — all type="source" for React Flow ConnectionMode.Loose */}
      <Handle type="source" position={Position.Left} id="left" isConnectable={perms.allowEditCards} />
      <Handle type="source" position={Position.Right} id="right" isConnectable={perms.allowEditCards} />
      <Handle type="source" position={Position.Top} id="top" isConnectable={perms.allowEditCards} />
      <Handle type="source" position={Position.Bottom} id="bottom" isConnectable={perms.allowEditCards} />

      {/* 1-Click Quick-Add Connected Step (opens Category-Aware Card Creator) */}
      {perms.allowEditCards && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openCreateCardModal({ connectFromNodeId: id });
          }}
          title="Add connected next card"
          aria-label="Add connected next card"
          className={`nodrag nopan absolute z-10 flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-indigo-600 shadow-md transition hover:scale-110 hover:bg-indigo-600 hover:text-white dark:border-slate-700 dark:bg-slate-800 dark:text-indigo-400 dark:hover:bg-indigo-500 dark:hover:text-white ${
            selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          } ${layoutDirection === 'LR' ? 'top-3 -right-8' : '-bottom-8 right-3'}`}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      )}

      {/* Subtle Category Header Tint */}
      <div
        className={`p-3.5 ${
          isResearch
            ? 'rounded-r-2xl bg-gradient-to-b from-violet-50/60 via-transparent to-transparent dark:from-violet-950/25'
            : isOrganize
            ? 'bg-gradient-to-b from-teal-50/55 via-transparent to-transparent dark:from-teal-950/20'
            : isMilestone
            ? 'bg-gradient-to-b from-emerald-50/60 via-transparent to-transparent dark:from-emerald-950/25'
            : isDecision
            ? 'bg-gradient-to-b from-amber-50/55 via-transparent to-transparent dark:from-amber-950/20'
            : ''
        }`}
      >
        {/* Header Row: Type + Category Badge + Focus/Done + Clickable Status Badge */}
        <div className="mb-2 flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {isNote ? (
              <NoteToneIcon className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} />
            ) : (
              <TypeIcon className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} />
            )}

            <span className="truncate">
              {isMilestone && data.phaseLabel
                ? data.phaseLabel
                : isNote
                ? tr(noteMeta.label)
                : CARD_TYPE_LABELS_I18N[language][data.cardType]}
            </span>

            {isNote && data.pinned && (
              <span
                title="Pinned note"
                className="inline-flex shrink-0 items-center rounded-full bg-amber-100 px-1 py-0.5 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300"
              >
                <Pin className="h-2.5 w-2.5" />
              </span>
            )}

            {isFocusUnlocked && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold tracking-normal text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                {tr('Focus')}
              </span>
            )}

            {!isFocusUnlocked && isComplete && (!isNote || completion.hasSubtasks) && (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold tracking-normal text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                <Sparkles className="h-2.5 w-2.5" />
                {n(100)}%
              </span>
            )}
          </div>

          {canInteractive ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                cycleCardStatus(id);
              }}
              title="Click to cycle status"
              className={`nodrag nopan inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold transition active:scale-95 ${statusBadgeStyle}`}
            >
              {tpl.usesPriority && <span className={`h-1.5 w-1.5 rounded-full ${priorityDot}`} />}
              {statusLabel}
            </button>
          ) : (
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${statusBadgeStyle}`}
            >
              {tpl.usesPriority && <span className={`h-1.5 w-1.5 rounded-full ${priorityDot}`} />}
              {statusLabel}
            </span>
          )}
        </div>

        {/* Category Meta Chips Row (Research Confidence, Organize Hub Category, Decision Impact, Task Estimate) */}
        {(isResearch && data.confidence) ||
        (isOrganize && data.hubCategory) ||
        (isDecision && data.decisionImpact) ||
        (isTask && data.estimate) ? (
          <div className="mb-1.5 flex flex-wrap items-center gap-1">
            {isResearch && data.confidence && (
              <span
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold capitalize ${
                  LEVEL_BADGE_STYLE[data.confidence]
                }`}
              >
                {language === 'bn'
                  ? `${tr(data.confidence[0].toUpperCase() + data.confidence.slice(1))} নিশ্চয়তা`
                  : `${data.confidence} confidence`}
              </span>
            )}
            {isOrganize && data.hubCategory && (
              <span className="rounded-md bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                {data.hubCategory}
              </span>
            )}
            {isDecision && data.decisionImpact && (
              <span
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold capitalize ${
                  LEVEL_BADGE_STYLE[data.decisionImpact]
                }`}
              >
                {language === 'bn'
                  ? `${tr(data.decisionImpact[0].toUpperCase() + data.decisionImpact.slice(1))} প্রভাব`
                  : `${data.decisionImpact} impact`}
              </span>
            )}
            {isTask && data.estimate && (
              <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <Clock className="h-2.5 w-2.5" />
                {data.estimate}
              </span>
            )}
          </div>
        ) : null}

        {/* Title */}
        <h3 className="font-display text-[14px] font-bold leading-snug text-slate-900 dark:text-white">
          {data.title || (language === 'bn' ? 'শিরোনামহীন কার্ড' : 'Untitled Card')}
        </h3>

        {/* Research Question Callout */}
        {isResearch && data.researchQuestion && (
          <div className="mt-2 rounded-xl border border-violet-200/70 bg-violet-50/70 px-2.5 py-1.5 text-[11px] italic leading-snug text-violet-900 dark:border-violet-800/60 dark:bg-violet-950/35 dark:text-violet-200">
            “{data.researchQuestion}”
          </div>
        )}

        {/* Milestone Target KPI Callout */}
        {isMilestone && data.milestoneMetric && (
          <div className="mt-2 flex items-start gap-1.5 rounded-xl border border-emerald-200/80 bg-emerald-50/75 px-2.5 py-1.5 text-[11px] font-semibold leading-snug text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-200">
            <Target className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span className={isExpanded ? 'whitespace-pre-wrap break-words' : 'line-clamp-2'}>
              {data.milestoneMetric}
            </span>
          </div>
        )}

        {/* Description (4 lines for Note, 2 lines for others; full height when expanded) */}
        {data.description && (
          <p
            className={`mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300 ${
              isExpanded
                ? 'whitespace-pre-wrap break-words'
                : isNote
                ? 'line-clamp-4'
                : 'line-clamp-2 text-slate-500 dark:text-slate-400'
            }`}
          >
            {data.description}
          </p>
        )}

        {/* RESEARCH: Key Findings Bullets */}
        {isResearch && keyFindings.length > 0 && (
          <div className="mt-2.5 space-y-1">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {language === 'bn' ? 'মূল ফাইন্ডিংস' : 'Key Findings'}
            </span>
            {visibleFindings.map((finding, idx) => (
              <div
                key={`${idx}-${finding}`}
                className="flex items-start gap-1.5 text-[11px] leading-snug text-slate-600 dark:text-slate-300"
              >
                <span
                  className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: accentColor }}
                />
                <span className={isExpanded ? 'whitespace-pre-wrap break-words' : 'line-clamp-2'}>
                  {finding}
                </span>
              </div>
            ))}
            {!isExpanded && keyFindings.length > 3 && (
              canExpandCards ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleCardExpanded(id);
                  }}
                  className="nodrag nopan text-[10px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  +{n(keyFindings.length - 3)} {language === 'bn' ? 'আরও তথ্য দেখুন' : 'more findings'}
                </button>
              ) : (
                <p className="text-[10px] font-medium text-slate-400">
                  +{n(keyFindings.length - 3)} {language === 'bn' ? 'আরও তথ্য' : 'more findings'}
                </p>
              )
            )}
          </div>
        )}

        {/* ORGANIZE: Structured Hub Items */}
        {isOrganize && organizedItems.length > 0 && (
          <div className="mt-2.5 space-y-1">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {language === 'bn' ? 'গোছানো আইটেম' : 'Organized Items'} ({n(organizedItems.length)})
            </span>
            {visibleOrganizedItems.map((item) => (
              <div
                key={item.id}
                className="flex items-start justify-between gap-2 rounded-lg bg-slate-50 px-2 py-1 text-[11px] dark:bg-slate-800/70"
              >
                <div className="min-w-0 flex-1">
                  <span
                    className={`block font-semibold text-slate-700 dark:text-slate-200 ${
                      isExpanded ? 'break-words' : 'truncate'
                    }`}
                  >
                    {item.label}
                  </span>
                  {item.detail && (
                    <span
                      className={`block text-[10px] text-slate-400 ${
                        isExpanded ? 'whitespace-pre-wrap break-words' : 'truncate'
                      }`}
                    >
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
            {!isExpanded && organizedItems.length > 3 && (
              canExpandCards ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleCardExpanded(id);
                  }}
                  className="nodrag nopan px-1 text-[10px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  +{n(organizedItems.length - 3)} {language === 'bn' ? 'আরও আইটেম দেখুন' : 'more items'}
                </button>
              ) : (
                <p className="px-1 text-[10px] font-medium text-slate-400">
                  +{n(organizedItems.length - 3)} {language === 'bn' ? 'আরও আইটেম' : 'more items'}
                </p>
              )
            )}
          </div>
        )}

        {/* DECISION: Interactive Option Chips */}
        {isDecision && decisionOptions.length > 0 && (
          <div className="mt-2.5">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {data.decisionOutcome
                ? language === 'bn'
                  ? 'নির্বাচিত সিদ্ধান্ত'
                  : 'Chosen Outcome'
                : language === 'bn'
                ? 'সিদ্ধান্ত বেছে নিন'
                : 'Select Outcome'}
            </span>
            <div className="flex flex-wrap gap-1">
              {visibleDecisionOptions.map((opt) => {
                const chosen = data.decisionOutcome === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={!canInteractive}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (canInteractive) {
                        updateCardData(id, { decisionOutcome: chosen ? '' : opt });
                      }
                    }}
                    className={`nodrag nopan inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10.5px] font-semibold transition ${
                      chosen
                        ? 'border-amber-500 bg-amber-500 text-white shadow-xs'
                        : canInteractive
                        ? 'border-slate-200 bg-slate-50 text-slate-600 hover:border-amber-300 hover:bg-amber-50/70 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-amber-500/80 dark:hover:bg-amber-950/60 dark:hover:text-amber-200'
                        : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {chosen && <Check className="h-2.5 w-2.5 shrink-0" />}
                    <span className={isExpanded ? 'break-words text-left' : 'max-w-[110px] truncate'}>
                      {opt}
                    </span>
                  </button>
                );
              })}
              {!isExpanded && decisionOptions.length > 4 && (
                canExpandCards ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleCardExpanded(id);
                    }}
                    className="nodrag nopan rounded-lg bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600 hover:bg-indigo-50 dark:bg-slate-800 dark:text-indigo-400"
                  >
                    +{n(decisionOptions.length - 4)}
                  </button>
                ) : (
                  <span className="rounded-lg bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    +{n(decisionOptions.length - 4)}
                  </span>
                )
              )}
            </div>
          </div>
        )}

        {/* ALL 6 CATEGORIES: Category-Tailored Interactive Targets & Progress Bar */}
        {totalSubtasks > 0 && (
          <div className="mt-2.5">
            <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <span className="inline-flex min-w-0 items-center gap-1">
                {isComplete ? (
                  <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-500" />
                ) : (
                  <Target className="h-3 w-3 shrink-0" style={{ color: accentColor }} />
                )}
                <span className="truncate">{tr(tpl.subtasksLabel)}</span>
              </span>
              <span
                className={`shrink-0 ${
                  isComplete ? 'font-bold text-emerald-600 dark:text-emerald-400' : ''
                }`}
              >
                {n(completedSubtasks)}/{n(totalSubtasks)} · {n(progressPct)}%
              </span>
            </div>
            <div className="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full transition-[width,background-color] duration-300"
                style={{
                  width: `${progressPct}%`,
                  backgroundColor: isComplete ? '#10b981' : accentColor,
                }}
              />
            </div>
            <div className="space-y-1">
              {visibleSubtasks.map((st) => (
                <label
                  key={st.id}
                  onClick={(e) => e.stopPropagation()}
                  className={`nodrag nopan flex gap-1.5 rounded-lg px-2 py-1 text-[11px] transition ${
                    isExpanded ? 'items-start' : 'items-center'
                  } ${
                    isNote
                      ? 'bg-white/75 dark:bg-slate-900/55'
                      : 'bg-slate-50/85 dark:bg-slate-800/60'
                  } ${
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
                      if (canInteractive) toggleSubtask(id, st.id);
                    }}
                    style={{ accentColor: isComplete ? '#10b981' : accentColor }}
                    className={`h-3 w-3 shrink-0 rounded disabled:cursor-default ${
                      isExpanded ? 'mt-0.5' : ''
                    }`}
                  />
                  <span
                    className={`${isExpanded ? 'break-words leading-snug' : 'truncate'} ${
                      st.done ? 'text-slate-400 line-through' : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {st.title}
                  </span>
                </label>
              ))}
              {!isExpanded && subtasks.length > 3 && (
                canExpandCards ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleCardExpanded(id);
                    }}
                    className="nodrag nopan px-1 text-[10px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    +{n(subtasks.length - 3)} {language === 'bn' ? 'আরও টার্গেট দেখুন' : 'more targets'}
                  </button>
                ) : (
                  <p className="px-1 text-[10px] font-medium text-slate-400">
                    +{n(subtasks.length - 3)} {language === 'bn' ? 'আরও টার্গেট' : 'more targets'}
                  </p>
                )
              )}
            </div>
          </div>
        )}

        {/* NOTE: Clickable Reference Link Chips */}
        {isNote && links.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1">
            {visibleNoteLinks.map((lk) => (
              <a
                key={lk.id}
                href={lk.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className={`nodrag nopan inline-flex items-center gap-1 rounded-lg bg-white/90 px-2 py-0.5 text-[10.5px] font-semibold text-indigo-600 shadow-2xs ring-1 ring-slate-200/80 transition hover:bg-indigo-50 dark:bg-slate-900/80 dark:text-indigo-300 dark:ring-slate-700 dark:hover:bg-indigo-950/80 dark:hover:ring-indigo-700 ${
                  isExpanded ? 'max-w-full' : 'max-w-[118px]'
                }`}
              >
                <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                <span className={isExpanded ? 'break-all' : 'truncate'}>{lk.label}</span>
              </a>
            ))}
            {!isExpanded && links.length > 2 && (
              canExpandCards ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleCardExpanded(id);
                  }}
                  className="nodrag nopan rounded-lg bg-white/80 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600 hover:bg-indigo-50 dark:bg-slate-900/70 dark:text-indigo-300"
                >
                  +{n(links.length - 2)}
                </button>
              ) : (
                <span className="rounded-lg bg-white/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-900/70 dark:text-slate-300">
                  +{n(links.length - 2)}
                </span>
              )
            )}
          </div>
        )}

        {/* Non-Note Reference Links (Count pill when compact; full clickable list when expanded) */}
        {!isNote && links.length > 0 && (
          isExpanded ? (
            <div className="mt-2.5 space-y-1">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {language === 'bn'
                  ? isResearch
                    ? 'সোর্স লিংকসমূহ'
                    : 'রিসোর্স লিংকসমূহ'
                  : isResearch
                  ? 'Sources'
                  : 'Reference Links'}
              </span>
              <div className="flex flex-wrap gap-1">
                {links.map((lk) => (
                  <a
                    key={lk.id}
                    href={lk.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="nodrag nopan inline-flex max-w-full items-center gap-1 rounded-lg bg-indigo-50/80 px-2 py-0.5 text-[10.5px] font-semibold text-indigo-600 transition hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/70"
                  >
                    <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                    <span className="break-all">{lk.label || lk.url}</span>
                  </a>
                ))}
              </div>
            </div>
          ) : (
            <div className="mt-2 flex items-center gap-1 text-[10.5px] font-medium text-indigo-600 dark:text-indigo-400">
              <Link2 className="h-3 w-3 shrink-0" />
              {canExpandCards ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleCardExpanded(id);
                  }}
                  className="nodrag nopan hover:underline"
                >
                  {language === 'bn'
                    ? `${n(links.length)}টি ${isResearch ? 'সোর্স' : 'রিসোর্স'} সংযুক্ত`
                    : `${links.length} ${isResearch ? 'source' : 'resource'}${links.length > 1 ? 's' : ''} attached`}
                </button>
              ) : (
                <span>
                  {language === 'bn'
                    ? `${n(links.length)}টি ${isResearch ? 'সোর্স' : 'রিসোর্স'} সংযুক্ত`
                    : `${links.length} ${isResearch ? 'source' : 'resource'}${links.length > 1 ? 's' : ''} attached`}
                </span>
              )}
            </div>
          )
        )}

        {/* Tags */}
        {tags.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1">
            {visibleTags.map((tag) => (
              <span
                key={tag}
                className="rounded-md bg-slate-100/90 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
              >
                #{tag}
              </span>
            ))}
            {!isExpanded && tags.length > 3 && (
              canExpandCards ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleCardExpanded(id);
                  }}
                  className="nodrag nopan rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300"
                >
                  +{n(tags.length - 3)}
                </button>
              ) : (
                <span className="rounded-md bg-slate-100/90 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                  +{n(tags.length - 3)}
                </span>
              )
            )}
          </div>
        )}

        {/* Per-Card Expand / Default Size Toggle */}
        {canExpandCards && (hasExpandableDetails || isExpanded) && (
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleCardExpanded(id);
              }}
              title={
                isExpanded
                  ? language === 'bn'
                    ? 'ডিফল্ট সাইজে ফিরিয়ে আনুন'
                    : 'Return card to default size'
                  : language === 'bn'
                  ? 'কার্ডের সম্পূর্ণ তথ্য দেখুন'
                  : 'Expand card to show all details'
              }
              className={`nodrag nopan inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-semibold transition ${
                isExpanded
                  ? 'bg-indigo-50 text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/70'
                  : 'bg-slate-100/80 text-slate-500 hover:bg-indigo-50 hover:text-indigo-600 dark:bg-slate-800/80 dark:text-slate-400 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300'
              }`}
            >
              {isExpanded ? (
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

        {/* Footer: Owner & Due Date (Notes show compact author only) */}
        {isNote ? (
          data.assignee ? (
            <div className="mt-2.5 flex items-center gap-1.5 border-t border-slate-200/60 pt-2 text-[11px] text-slate-500 dark:border-slate-700/60 dark:text-slate-400">
              <span
                className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white"
                style={{ backgroundColor: accentColor }}
              >
                {getInitials(data.assignee)}
              </span>
              <span className="truncate font-medium">{data.assignee}</span>
            </div>
          ) : null
        ) : (
          (data.assignee || data.dueDate) && (
            <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <div className="flex items-center gap-1.5 truncate">
                {data.assignee ? (
                  <>
                    <span
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
                      style={{ backgroundColor: accentColor }}
                    >
                      {getInitials(data.assignee)}
                    </span>
                    <span className="truncate font-medium">{data.assignee}</span>
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1 opacity-60">
                    <User className="h-3 w-3" /> {language === 'bn' ? 'দায়িত্বপ্রাপ্ত নেই' : 'Unassigned'}
                  </span>
                )}
              </div>
              {data.dueDate && (
                <span
                  className={`inline-flex shrink-0 items-center gap-1 font-medium ${
                    overdue
                      ? 'font-semibold text-rose-500 dark:text-rose-400'
                      : isMilestone
                      ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                      : ''
                  }`}
                >
                  <Calendar className="h-3 w-3" />
                  {data.dueDate}
                </span>
              )}
            </div>
          )
        )}
      </div>
    </div>
  );
}

export const WorkflowCardNode = memo(WorkflowCardNodeComponent);
