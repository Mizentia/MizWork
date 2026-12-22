import { useEffect, useState, type RefObject } from 'react';
import {
  AlertTriangle,
  Check,
  ExternalLink,
  FileText,
  Info,
  Lightbulb,
  Link2,
  Pin,
  Plus,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import {
  COLOR_SWATCHES,
  DECISION_OPTION_PRESETS,
  getCardTemplate,
  HUB_CATEGORY_PRESETS,
  NOTE_TONE_META,
  normalizeExternalUrl,
} from '../config/cardTemplates';
import { translateUiString } from '../i18n/bnDictionary';
import { PRIORITY_LABELS_I18N, STATUS_LABELS_I18N, useT } from '../i18n/translations';
import type {
  CardLink,
  LevelScale,
  NoteTone,
  OrganizedItem,
  TaskPriority,
  TaskStatus,
  WorkflowCardData,
} from '../types/workflow';
import { getCardCompletion } from '../utils/projectValidation';

const STATUS_KEYS: TaskStatus[] = ['todo', 'in_progress', 'review', 'done'];
const LEVEL_KEYS: { value: LevelScale; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

const NOTE_TONE_ICONS: Record<NoteTone, typeof Info> = {
  info: Info,
  tip: Lightbulb,
  warning: AlertTriangle,
  spec: FileText,
};

const makeLocalId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

interface CardCategoryFieldsProps {
  data: WorkflowCardData;
  onPatch: (patch: Partial<WorkflowCardData>) => void;
  mode: 'create' | 'edit';
  resetKey?: string;
  titleInputRef?: RefObject<HTMLInputElement | null>;
  autoFocusTitle?: boolean;
  onAddSubtask?: (title: string) => void;
  onToggleSubtask?: (subtaskId: string) => void;
  onDeleteSubtask?: (subtaskId: string) => void;
}

export function CardCategoryFields({
  data,
  onPatch,
  mode,
  resetKey,
  titleInputRef,
  autoFocusTitle = false,
  onAddSubtask,
  onToggleSubtask,
  onDeleteSubtask,
}: CardCategoryFieldsProps) {
  const tpl = getCardTemplate(data.cardType);
  const { language, n } = useT();
  const tr = (text: string) => translateUiString(text, language);

  const [newSubtask, setNewSubtask] = useState('');
  const [newTag, setNewTag] = useState('');
  const [newFinding, setNewFinding] = useState('');
  const [newOrgLabel, setNewOrgLabel] = useState('');
  const [newOrgDetail, setNewOrgDetail] = useState('');
  const [newOrgGroup, setNewOrgGroup] = useState('');
  const [newDecisionOpt, setNewDecisionOpt] = useState('');
  const [newLinkLabel, setNewLinkLabel] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [linkError, setLinkError] = useState('');

  useEffect(() => {
    setNewSubtask('');
    setNewTag('');
    setNewFinding('');
    setNewOrgLabel('');
    setNewOrgDetail('');
    setNewOrgGroup('');
    setNewDecisionOpt('');
    setNewLinkLabel('');
    setNewLinkUrl('');
    setLinkError('');
  }, [resetKey, data.cardType]);

  const handleAddChecklistItem = () => {
    const trimmed = newSubtask.trim();
    if (!trimmed) return;
    if (onAddSubtask) {
      onAddSubtask(trimmed);
    } else {
      onPatch({
        subtasks: [...(data.subtasks ?? []), { id: makeLocalId('sub'), title: trimmed, done: false }],
      });
    }
    setNewSubtask('');
  };

  const handleToggleChecklistItem = (subtaskId: string) => {
    if (onToggleSubtask) {
      onToggleSubtask(subtaskId);
    } else {
      onPatch({
        subtasks: (data.subtasks ?? []).map((st) =>
          st.id === subtaskId ? { ...st, done: !st.done } : st
        ),
      });
    }
  };

  const handleDeleteChecklistItem = (subtaskId: string) => {
    if (onDeleteSubtask) {
      onDeleteSubtask(subtaskId);
    } else {
      onPatch({
        subtasks: (data.subtasks ?? []).filter((st) => st.id !== subtaskId),
      });
    }
  };

  const handleAddTag = () => {
    const clean = newTag.trim().replace(/^#/, '');
    if (!clean || (data.tags ?? []).includes(clean)) {
      setNewTag('');
      return;
    }
    onPatch({ tags: [...(data.tags ?? []), clean] });
    setNewTag('');
  };

  const handleRemoveTag = (tag: string) => {
    onPatch({ tags: (data.tags ?? []).filter((t) => t !== tag) });
  };

  const handleAddFinding = () => {
    const clean = newFinding.trim();
    if (!clean) return;
    onPatch({ keyFindings: [...(data.keyFindings ?? []), clean] });
    setNewFinding('');
  };

  const handleRemoveFinding = (idx: number) => {
    onPatch({ keyFindings: (data.keyFindings ?? []).filter((_, i) => i !== idx) });
  };

  const handleAddOrganizedItem = () => {
    const label = newOrgLabel.trim();
    if (!label) return;
    const item: OrganizedItem = {
      id: makeLocalId('org'),
      label,
      detail: newOrgDetail.trim(),
      ...(newOrgGroup.trim() ? { group: newOrgGroup.trim() } : {}),
    };
    onPatch({ organizedItems: [...(data.organizedItems ?? []), item] });
    setNewOrgLabel('');
    setNewOrgDetail('');
  };

  const handleRemoveOrganizedItem = (itemId: string) => {
    onPatch({
      organizedItems: (data.organizedItems ?? []).filter((it) => it.id !== itemId),
    });
  };

  const handleAddDecisionOption = () => {
    const clean = newDecisionOpt.trim();
    const existing = data.decisionOptions ?? [];
    if (!clean || existing.includes(clean)) {
      setNewDecisionOpt('');
      return;
    }
    onPatch({ decisionOptions: [...existing, clean] });
    setNewDecisionOpt('');
  };

  const handleRemoveDecisionOption = (opt: string) => {
    const nextOptions = (data.decisionOptions ?? []).filter((o) => o !== opt);
    onPatch({
      decisionOptions: nextOptions,
      ...(data.decisionOutcome === opt ? { decisionOutcome: '' } : {}),
    });
  };

  const handleAddLink = () => {
    const normalized = normalizeExternalUrl(newLinkUrl);
    if (!normalized) {
      setLinkError('Enter a valid http(s) URL');
      return;
    }
    const label = newLinkLabel.trim() || normalized.replace(/^https?:\/\//i, '').split('/')[0];
    const nextLink: CardLink = {
      id: makeLocalId('lnk'),
      label,
      url: normalized,
    };
    onPatch({ links: [...(data.links ?? []), nextLink] });
    setNewLinkLabel('');
    setNewLinkUrl('');
    setLinkError('');
  };

  const handleRemoveLink = (linkId: string) => {
    onPatch({ links: (data.links ?? []).filter((lk) => lk.id !== linkId) });
  };

  const statusSelect = (label: string) => (
    <div className="min-w-0">
      <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
        {tr(label)}
      </label>
      <select
        value={data.status}
        onChange={(e) => onPatch({ status: e.target.value as TaskStatus })}
        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-indigo-400"
      >
        {STATUS_KEYS.map((statusKey) => (
          <option key={statusKey} value={statusKey}>
            {language === 'bn' ? STATUS_LABELS_I18N.bn[statusKey] : tpl.statusLabels[statusKey]}
          </option>
        ))}
      </select>
    </div>
  );

  const prioritySelect = (
    <div className="min-w-0">
      <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
        {tr('Priority')}
      </label>
      <select
        value={data.priority}
        onChange={(e) => onPatch({ priority: e.target.value as TaskPriority })}
        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-indigo-400"
      >
        <option value="low">{PRIORITY_LABELS_I18N[language].low}</option>
        <option value="medium">{PRIORITY_LABELS_I18N[language].medium}</option>
        <option value="high">{PRIORITY_LABELS_I18N[language].high}</option>
        <option value="urgent">{PRIORITY_LABELS_I18N[language].urgent}</option>
      </select>
    </div>
  );

  const dueDateInput = (
    <div className="min-w-0">
      <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
        {tr(tpl.dueDateLabel)}
      </label>
      <input
        type="date"
        value={data.dueDate}
        onChange={(e) => onPatch({ dueDate: e.target.value })}
        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-indigo-400"
      />
    </div>
  );

  const levelSelector = (
    label: string,
    currentValue: LevelScale | undefined,
    onSelect: (val: LevelScale) => void
  ) => (
    <div className="min-w-0">
      <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
        {tr(label)}
      </label>
      <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800">
        {LEVEL_KEYS.map((lvl) => {
          const active = (currentValue ?? 'medium') === lvl.value;
          return (
            <button
              key={lvl.value}
              type="button"
              onClick={() => onSelect(lvl.value)}
              className={`rounded-lg py-1 text-[11px] font-semibold transition ${
                active
                  ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-300'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {tr(lvl.label)}
            </button>
          );
        })}
      </div>
    </div>
  );

  const descriptionField = (rows: number) => (
    <div>
      <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
        {tr(tpl.descriptionLabel)}
      </label>
      <textarea
        rows={rows}
        value={data.description}
        onChange={(e) => onPatch({ description: e.target.value })}
        placeholder={tpl.descriptionPlaceholder}
        className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-800 outline-none transition focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-indigo-400 dark:focus:bg-slate-900"
      />
    </div>
  );

  const completion = getCardCompletion(data);
  const categoryAccent = data.color || tpl.defaultColor;
  const subtasks = data.subtasks ?? [];
  const keyFindings = data.keyFindings ?? [];
  const organizedItems = data.organizedItems ?? [];
  const decisionOptions = data.decisionOptions ?? [];
  const links = data.links ?? [];
  const tags = data.tags ?? [];

  return (
    <div className="space-y-4">
      {/* Title */}
      <div>
        <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
          {tr(tpl.titleLabel)}
        </label>
        <input
          ref={titleInputRef}
          type="text"
          autoFocus={autoFocusTitle}
          value={data.title}
          onChange={(e) => onPatch({ title: e.target.value })}
          placeholder={mode === 'create' ? tpl.defaultTitle : tpl.titlePlaceholder}
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-indigo-400 dark:focus:bg-slate-900"
        />
      </div>

      {/* Category-Specific Primary Inputs */}
      {data.cardType === 'research' && (
        <>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
              {tr('Core Question / Hypothesis')}
            </label>
            <input
              type="text"
              value={data.researchQuestion ?? ''}
              onChange={(e) => onPatch({ researchQuestion: e.target.value })}
              placeholder={tr('What do we need to understand or validate?')}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-violet-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-violet-400 dark:focus:bg-slate-900"
            />
          </div>
          {descriptionField(3)}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            {statusSelect('Research Stage')}
            {levelSelector('Confidence', data.confidence, (confidence) =>
              onPatch({ confidence })
            )}
          </div>
          {dueDateInput}
        </>
      )}

      {data.cardType === 'organize' && (
        <>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
              {tr('Hub Category')}
            </label>
            <input
              type="text"
              value={data.hubCategory ?? ''}
              onChange={(e) => onPatch({ hubCategory: e.target.value })}
              placeholder={tr('e.g., Assets, Tools & Stack, Team & Roles...')}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-teal-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-teal-400 dark:focus:bg-slate-900"
            />
            <div className="mt-1.5 flex flex-wrap gap-1">
              {HUB_CATEGORY_PRESETS.map((preset) => {
                const active = (data.hubCategory ?? '') === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onPatch({ hubCategory: preset })}
                    className={`rounded-lg px-2 py-0.5 text-[10px] font-semibold transition ${
                      active
                        ? 'bg-teal-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>
          {descriptionField(2)}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            {statusSelect('Organization Stage')}
            {dueDateInput}
          </div>
        </>
      )}

      {data.cardType === 'milestone' && (
        <>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
                {tr('Phase / Release Label')}
              </label>
              <input
                type="text"
                value={data.phaseLabel ?? ''}
                onChange={(e) => onPatch({ phaseLabel: e.target.value })}
                placeholder={tr('e.g., Phase 1, v1.0...')}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-800 outline-none focus:border-emerald-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-emerald-400 dark:focus:bg-slate-900"
              />
            </div>
            {dueDateInput}
          </div>
          <div>
            <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <Target className="h-3.5 w-3.5 text-emerald-500" />
              {tr('Success Metric / Goal KPI')}
            </label>
            <input
              type="text"
              value={data.milestoneMetric ?? ''}
              onChange={(e) => onPatch({ milestoneMetric: e.target.value })}
              placeholder={tr('e.g., 99.9% uptime, 500 beta signups...')}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-emerald-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-emerald-400 dark:focus:bg-slate-900"
            />
          </div>
          {descriptionField(2)}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            {statusSelect('Milestone Stage')}
            {prioritySelect}
          </div>
        </>
      )}

      {data.cardType === 'decision' && (
        <>
          {descriptionField(3)}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            {statusSelect('Gate Status')}
            {levelSelector('Impact Level', data.decisionImpact, (decisionImpact) =>
              onPatch({ decisionImpact })
            )}
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            {prioritySelect}
            {dueDateInput}
          </div>
        </>
      )}

      {data.cardType === 'note' && (
        <>
          <div className="@container/notetone">
            <label className="mb-1.5 block text-xs font-semibold text-slate-500 dark:text-slate-400">
              {tr('Note Tone / Style')}
            </label>
            <div className="grid grid-cols-5 gap-1.5">
              {(['info', 'tip', 'warning', 'spec'] as NoteTone[]).map((tone) => {
                const meta = NOTE_TONE_META[tone];
                const ToneIcon = NOTE_TONE_ICONS[tone];
                const active = (data.noteTone ?? 'info') === tone;
                return (
                  <button
                    key={tone}
                    type="button"
                    onClick={() => onPatch({ noteTone: tone })}
                    title={tr(meta.label)}
                    className={`flex min-w-0 flex-col items-center justify-center gap-0.5 overflow-hidden rounded-xl border px-1 py-1.5 text-[10px] leading-tight font-semibold transition @[420px]/notetone:flex-row @[420px]/notetone:gap-1 @[420px]/notetone:px-2 @[420px]/notetone:text-[11px] ${
                      active
                        ? `${meta.badge} border-current shadow-xs`
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    <ToneIcon className="h-3.5 w-3.5 shrink-0 @[420px]/notetone:h-3 @[420px]/notetone:w-3" />
                    <span className="max-w-full truncate">{tr(meta.label)}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => onPatch({ pinned: !data.pinned })}
                title={data.pinned ? tr('Pinned') : tr('Pin')}
                className={`flex min-w-0 flex-col items-center justify-center gap-0.5 overflow-hidden rounded-xl border px-1 py-1.5 text-[10px] leading-tight font-semibold transition @[420px]/notetone:flex-row @[420px]/notetone:gap-1 @[420px]/notetone:px-2 @[420px]/notetone:text-[11px] ${
                  data.pinned
                    ? 'border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                <Pin className="h-3.5 w-3.5 shrink-0 @[420px]/notetone:h-3 @[420px]/notetone:w-3" />
                <span className="max-w-full truncate">
                  {data.pinned ? tr('Pinned') : tr('Pin')}
                </span>
              </button>
            </div>
          </div>
          {descriptionField(5)}
          {statusSelect('Doc Status')}
        </>
      )}

      {data.cardType === 'task' && (
        <>
          {descriptionField(3)}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            {statusSelect('Status')}
            {prioritySelect}
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            {dueDateInput}
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
                {tr('Time Estimate')}
              </label>
              <input
                type="text"
                value={data.estimate ?? ''}
                onChange={(e) => onPatch({ estimate: e.target.value })}
                placeholder={tr('e.g., 2h, 3d, 1w')}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400"
              />
            </div>
          </div>
        </>
      )}

      {/* Owner / Assignee */}
      <div>
        <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
          {tr(tpl.assigneeLabel)}
        </label>
        <input
          type="text"
          value={data.assignee}
          onChange={(e) => onPatch({ assignee: e.target.value })}
          placeholder={tpl.assigneePlaceholder}
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400"
        />
      </div>

      {/* Research: Key Findings (No Checkboxes) */}
      {data.cardType === 'research' && (
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-500 dark:text-slate-400">
            {tr('Key Findings & Insights')} ({n(keyFindings.length)})
          </label>
          <div className="space-y-1.5">
            {keyFindings.map((finding, idx) => (
              <div
                key={`${idx}-${finding}`}
                className="flex items-start gap-2 rounded-xl border border-violet-100 bg-violet-50/50 px-2.5 py-1.5 dark:border-violet-900/40 dark:bg-violet-950/20"
              >
                <span
                  className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: data.color || '#8b5cf6' }}
                />
                <span className="flex-1 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                  {finding}
                </span>
                <button
                  type="button"
                  onClick={() => handleRemoveFinding(idx)}
                  aria-label="Remove finding"
                  className="text-slate-400 transition hover:text-rose-500 dark:hover:text-rose-400"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
          <div className="mt-2 flex gap-1.5">
            <input
              type="text"
              value={newFinding}
              onChange={(e) => setNewFinding(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddFinding();
                }
              }}
              placeholder={tr('Add an insight or observation...')}
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-violet-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-violet-400"
            />
            <button
              type="button"
              onClick={handleAddFinding}
              aria-label="Add finding"
              className="flex items-center justify-center rounded-xl bg-violet-600 px-2.5 text-white transition hover:bg-violet-700 dark:hover:bg-violet-500"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Organize: Structured Inventory / Managed Items (No Checkboxes) */}
      {data.cardType === 'organize' && (
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-500 dark:text-slate-400">
            {tr('Organized Items / Inventory')} ({n(organizedItems.length)})
          </label>
          <div className="space-y-1.5">
            {organizedItems.map((item) => (
              <div
                key={item.id}
                className="flex items-start gap-2 rounded-xl border border-teal-100 bg-teal-50/50 px-2.5 py-1.5 dark:border-teal-900/40 dark:bg-teal-950/20"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                      {item.label}
                    </span>
                    {item.group && (
                      <span className="shrink-0 rounded bg-teal-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-teal-700 dark:bg-teal-900/60 dark:text-teal-300">
                        {item.group}
                      </span>
                    )}
                  </div>
                  {item.detail && (
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {item.detail}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveOrganizedItem(item.id)}
                  aria-label={`Remove ${item.label}`}
                  className="text-slate-400 transition hover:text-rose-500 dark:hover:text-rose-400"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
          <div className="mt-2 space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/80 p-2 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="text"
                value={newOrgLabel}
                onChange={(e) => setNewOrgLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddOrganizedItem();
                  }
                }}
                placeholder={tr('Item name (e.g., Figma Kit)')}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-teal-400"
              />
              <input
                type="text"
                value={newOrgGroup}
                onChange={(e) => setNewOrgGroup(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddOrganizedItem();
                  }
                }}
                placeholder={tr('Group (optional)')}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-teal-400"
              />
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={newOrgDetail}
                onChange={(e) => setNewOrgDetail(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddOrganizedItem();
                  }
                }}
                placeholder={tr('Detail, owner, or location...')}
                className="flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-teal-400"
              />
              <button
                type="button"
                onClick={handleAddOrganizedItem}
                className="flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-700 dark:hover:bg-teal-500"
              >
                <Plus className="h-3.5 w-3.5" />
                {tr('Add')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Decision: Options & Outcome */}
      {data.cardType === 'decision' && (
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
              {tr('Decision Options & Chosen Outcome')}
            </label>
            {data.decisionOutcome && data.status !== 'done' && (
              <button
                type="button"
                onClick={() => onPatch({ status: 'done' })}
                className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 transition hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/75"
              >
                <Sparkles className="h-2.5 w-2.5" />
                {tr('Mark Decided')}
              </button>
            )}
          </div>

          <div className="mb-2 flex flex-wrap gap-1">
            {DECISION_OPTION_PRESETS.map((preset) => (
              <button
                key={preset.join('/')}
                type="button"
                onClick={() => onPatch({ decisionOptions: [...preset] })}
                className="rounded-lg bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 transition hover:bg-amber-50 hover:text-amber-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-amber-950/50 dark:hover:text-amber-300"
              >
                {preset.join(' / ')}
              </button>
            ))}
          </div>

          <div className="mb-2 flex flex-wrap gap-1.5">
            {decisionOptions.map((opt) => {
              const selected = data.decisionOutcome === opt;
              return (
                <div
                  key={opt}
                  className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1 text-xs font-semibold transition ${
                    selected
                      ? 'border-amber-500 bg-amber-50 text-amber-800 dark:border-amber-500/80 dark:bg-amber-950/60 dark:text-amber-200'
                      : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      onPatch({ decisionOutcome: selected ? '' : opt })
                    }
                    className="inline-flex items-center gap-1"
                    title={selected ? 'Clear chosen outcome' : `Choose "${opt}"`}
                  >
                    {selected && <Check className="h-3 w-3 text-amber-600 dark:text-amber-300" />}
                    <span>{opt}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveDecisionOption(opt)}
                    aria-label={`Remove option ${opt}`}
                    className="text-slate-400 transition hover:text-rose-500 dark:hover:text-rose-400"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="flex gap-1.5">
            <input
              type="text"
              value={newDecisionOpt}
              onChange={(e) => setNewDecisionOpt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddDecisionOption();
                }
              }}
              placeholder={tr('Add custom option (e.g., Defer to Q2)...')}
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-amber-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-amber-400"
            />
            <button
              type="button"
              onClick={handleAddDecisionOption}
              aria-label="Add decision option"
              className="rounded-xl bg-amber-500 px-2.5 text-white transition hover:bg-amber-600 dark:hover:bg-amber-400"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Target & Progress Checklist Section (Tailored for all 6 card categories) */}
      {tpl.usesSubtasks && (
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <Target className="h-3.5 w-3.5 shrink-0" style={{ color: categoryAccent }} />
              <span>
                {tr(tpl.subtasksLabel)} ({n(subtasks.filter((s) => s.done).length)}/
                {n(subtasks.length)}
                {subtasks.length > 0 ? ` · ${n(completion.percent)}%` : ''})
              </span>
            </label>
            {completion.hasSubtasks && completion.isComplete && (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                {tr('100% Complete')}
              </span>
            )}
          </div>
          {subtasks.length > 0 && (
            <div className="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full transition-[width,background-color] duration-300"
                style={{
                  width: `${completion.percent}%`,
                  backgroundColor: completion.isComplete ? '#10b981' : categoryAccent,
                }}
              />
            </div>
          )}
          <div className="space-y-1.5">
            {subtasks.map((st) => (
              <div
                key={st.id}
                className="flex items-center gap-2 rounded-xl border border-slate-100 bg-slate-50 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-800/60"
              >
                <input
                  type="checkbox"
                  checked={st.done}
                  onChange={() => handleToggleChecklistItem(st.id)}
                  style={{ accentColor: completion.isComplete ? '#10b981' : categoryAccent }}
                  className="h-3.5 w-3.5 rounded"
                />
                <span
                  className={`flex-1 text-xs ${
                    st.done ? 'text-slate-400 line-through' : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {st.title}
                </span>
                <button
                  type="button"
                  onClick={() => handleDeleteChecklistItem(st.id)}
                  aria-label={`Delete item ${st.title}`}
                  className="text-slate-400 transition hover:text-rose-500 dark:hover:text-rose-400"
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
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddChecklistItem();
                }
              }}
              placeholder={tr(tpl.subtasksPlaceholder)}
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-indigo-400"
            />
            <button
              type="button"
              onClick={handleAddChecklistItem}
              aria-label={`Add ${tpl.subtasksLabel}`}
              style={{ backgroundColor: categoryAccent }}
              className="flex items-center justify-center rounded-xl px-2.5 text-white transition hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Reference Links (Research, Organize, Milestone, Note) */}
      {tpl.usesLinks && (
        <div>
          <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <Link2 className="h-3.5 w-3.5" />
            {tr('Reference Links')} ({n(links.length)})
          </label>
          {links.length > 0 && (
            <div className="mb-2 space-y-1.5">
              {links.map((lk) => (
                <div
                  key={lk.id}
                  className="flex items-center gap-1.5 rounded-xl border border-slate-100 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-800/60"
                >
                  <a
                    href={lk.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-w-0 flex-1 items-center gap-1.5 font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    <ExternalLink className="h-3 w-3 shrink-0" />
                    <span className="truncate">{lk.label}</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => handleRemoveLink(lk.id)}
                    aria-label={`Remove link ${lk.label}`}
                    className="text-slate-400 transition hover:text-rose-500 dark:hover:text-rose-400"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-800/40">
            <input
              type="text"
              value={newLinkLabel}
              onChange={(e) => setNewLinkLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddLink();
                }
              }}
              placeholder={tr('Link title (e.g., Figma Spec, Drive Folder)')}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-indigo-400"
            />
            <div className="flex gap-1.5">
              <input
                type="text"
                value={newLinkUrl}
                onChange={(e) => {
                  setNewLinkUrl(e.target.value);
                  if (linkError) setLinkError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddLink();
                  }
                }}
                placeholder="https://..."
                className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-indigo-400"
              />
              <button
                type="button"
                onClick={handleAddLink}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {tr('Add')}
              </button>
            </div>
            {linkError && <p className="text-[11px] font-medium text-rose-500">{linkError}</p>}
          </div>
        </div>
      )}

      {/* Tags */}
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-slate-500 dark:text-slate-400">
          {tr('Tags')}
        </label>
        {tags.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
              >
                #{tag}
                <button
                  type="button"
                  onClick={() => handleRemoveTag(tag)}
                  aria-label={`Remove tag ${tag}`}
                  className="hover:text-rose-500 dark:hover:text-rose-400"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="flex gap-1.5">
          <input
            type="text"
            value={newTag}
            onChange={(e) => setNewTag(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddTag();
              }
            }}
            placeholder={tr('Add tag & press Enter')}
            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-indigo-400"
          />
          <button
            type="button"
            onClick={handleAddTag}
            className="rounded-xl border border-slate-200 px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {tr('Add')}
          </button>
        </div>
      </div>

      {/* Accent Color */}
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-slate-500 dark:text-slate-400">
          {tr('Card Accent Color')}
        </label>
        <div className="flex flex-wrap gap-2">
          {COLOR_SWATCHES.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Set card color ${c}`}
              onClick={() => onPatch({ color: c })}
              className="flex h-6 w-6 items-center justify-center rounded-full transition hover:scale-110"
              style={{ backgroundColor: c }}
            >
              {data.color === c && <Check className="h-3.5 w-3.5 text-white" />}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
