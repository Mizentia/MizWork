import { useEffect, useMemo, useRef } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  Eye,
  Link2,
  Trash2,
  X,
} from 'lucide-react';
import { translateUiString } from '../i18n/bnDictionary';
import { useT } from '../i18n/translations';
import { useWorkflowStore } from '../store/useWorkflowStore';
import type { EdgeStyleType } from '../types/workflow';
import { getEffectivePermissions } from '../utils/shareLink';

const EDGE_COLOR_SWATCHES = [
  { label: 'Default', value: '' },
  { label: 'Indigo', value: '#6366f1' },
  { label: 'Emerald', value: '#10b981' },
  { label: 'Amber', value: '#f59e0b' },
  { label: 'Rose', value: '#ef4444' },
  { label: 'Sky', value: '#0ea5e9' },
  { label: 'Pink', value: '#ec4899' },
];

let lastHandledEdgeFocusTick = 0;

export function EdgeInspector() {
  const labelInputRef = useRef<HTMLInputElement>(null);
  const { language } = useT();
  const tr = (text: string) => translateUiString(text, language);
  const projects = useWorkflowStore((s) => s.projects);
  const activeProjectId = useWorkflowStore((s) => s.activeProjectId);
  const selectedEdgeId = useWorkflowStore((s) => s.selectedEdgeId);
  const inspectorOpen = useWorkflowStore((s) => s.inspectorOpen);
  const focusTitleTick = useWorkflowStore((s) => s.focusTitleTick);
  const sharedSession = useWorkflowStore((s) => s.sharedSession);
  const viewOnlyMode = useWorkflowStore((s) => s.viewOnlyMode);
  const setSelectedEdgeId = useWorkflowStore((s) => s.setSelectedEdgeId);
  const setSelectedNodeId = useWorkflowStore((s) => s.setSelectedNodeId);
  const updateEdge = useWorkflowStore((s) => s.updateEdge);
  const reverseEdge = useWorkflowStore((s) => s.reverseEdge);
  const deleteEdge = useWorkflowStore((s) => s.deleteEdge);
  const undo = useWorkflowStore((s) => s.undo);
  const addToast = useWorkflowStore((s) => s.addToast);

  const perms = getEffectivePermissions(sharedSession, viewOnlyMode);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId),
    [projects, activeProjectId]
  );

  const selectedEdge = useMemo(
    () => activeProject?.edges.find((e) => e.id === selectedEdgeId) ?? null,
    [activeProject, selectedEdgeId]
  );

  useEffect(() => {
    if (!inspectorOpen || !selectedEdge || !perms.allowEditCards) return;
    if (focusTitleTick <= lastHandledEdgeFocusTick) return;
    lastHandledEdgeFocusTick = focusTitleTick;
    labelInputRef.current?.focus();
    labelInputRef.current?.select();
  }, [focusTitleTick, inspectorOpen, selectedEdge, perms.allowEditCards]);

  if ((!perms.allowInspectDetails && !perms.allowEditCards) || !selectedEdge || !activeProject) {
    return null;
  }

  const sourceNode = activeProject.nodes.find((n) => n.id === selectedEdge.source);
  const targetNode = activeProject.nodes.find((n) => n.id === selectedEdge.target);

  const currentColor =
    typeof selectedEdge.style?.stroke === 'string' ? selectedEdge.style.stroke : '';
  const isDashed = Boolean(selectedEdge.style?.strokeDasharray);
  const currentType = (selectedEdge.type as EdgeStyleType) || 'smoothstep';

  const handleDelete = () => {
    deleteEdge(selectedEdge.id);
    addToast({
      message: 'Connection deleted',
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
        onClick={() => setSelectedEdgeId(null)}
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
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <Link2 className="h-3.5 w-3.5" />
            </span>
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              {perms.allowEditCards
                ? language === 'bn'
                  ? 'সংযোগ এডিট করুন'
                  : 'Edit Connection'
                : language === 'bn'
                ? 'সংযোগের বিস্তারিত'
                : 'Connection Details'}
            </h2>
            {!perms.allowEditCards && (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <Eye className="h-2.5 w-2.5" />
                {language === 'bn' ? 'শুধুমাত্র পড়া যাবে' : 'Read-Only'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            {perms.allowEditCards && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (reverseEdge(selectedEdge.id)) {
                      addToast({ message: 'Connection direction reversed', type: 'info' });
                    }
                  }}
                  title="Reverse direction"
                  className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <ArrowLeftRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleDelete}
                  title="Delete connection"
                  className="rounded-lg p-1.5 text-rose-500 transition hover:bg-rose-50 dark:hover:bg-rose-950/50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setSelectedEdgeId(null)}
              title="Close inspector"
              className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-sm">
          {/* Endpoints */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/50">
            <span className="mb-2 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {tr('Flow Route')}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => sourceNode && setSelectedNodeId(sourceNode.id)}
                className="min-w-0 flex-1 truncate rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-left text-xs font-semibold text-slate-800 transition hover:border-indigo-400 hover:bg-indigo-50/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-indigo-400 dark:hover:bg-slate-800"
                title={sourceNode?.data.title}
              >
                {sourceNode?.data.title ?? (language === 'bn' ? 'উৎস কার্ড' : 'Source Card')}
              </button>
              <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
              <button
                type="button"
                onClick={() => targetNode && setSelectedNodeId(targetNode.id)}
                className="min-w-0 flex-1 truncate rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-left text-xs font-semibold text-slate-800 transition hover:border-indigo-400 hover:bg-indigo-50/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-indigo-400 dark:hover:bg-slate-800"
                title={targetNode?.data.title}
              >
                {targetNode?.data.title ?? (language === 'bn' ? 'লক্ষ্য কার্ড' : 'Target Card')}
              </button>
            </div>
            {perms.allowEditCards && (
              <p className="mt-2 text-[11px] text-slate-400 dark:text-slate-500">
                {language === 'bn'
                  ? 'অন্য কার্ড বা হ্যান্ডেলে যুক্ত করতে ক্যানভাসে লাইনের যেকোনো প্রান্ত ড্র্যাগ করুন।'
                  : 'Drag either line endpoint on the canvas to reconnect to another card or handle.'}
              </p>
            )}
          </div>

          {!perms.allowEditCards ? (
            typeof selectedEdge.label === 'string' && selectedEdge.label ? (
              <div>
                <span className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {tr('Connection Label')}
                </span>
                <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-100">
                  {selectedEdge.label}
                </div>
              </div>
            ) : null
          ) : (
            <>

          {/* Label */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
              {tr('Connection Label')}
            </label>
            <input
              ref={labelInputRef}
              type="text"
              value={typeof selectedEdge.label === 'string' ? selectedEdge.label : ''}
              onChange={(e) => updateEdge(selectedEdge.id, { label: e.target.value })}
              placeholder={tr('e.g., Approved, API Handoff, If Yes...')}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-indigo-400 dark:focus:bg-slate-900"
            />
          </div>

          {/* Line Style */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
              {tr('Line Path Style')}
            </label>
            <select
              value={currentType}
              onChange={(e) =>
                updateEdge(selectedEdge.id, { type: e.target.value as EdgeStyleType })
              }
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-indigo-400"
            >
              <option value="smoothstep">{tr('Smooth Orthogonal')}</option>
              <option value="default">{tr('Curved Bezier')}</option>
              <option value="straight">{tr('Straight Line')}</option>
              <option value="step">{tr('Sharp Step')}</option>
            </select>
          </div>

          {/* Toggles */}
          <div className="space-y-2">
            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-800/60">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {tr('Animated Flow Signal')}
              </span>
              <input
                type="checkbox"
                checked={Boolean(selectedEdge.animated)}
                onChange={(e) => updateEdge(selectedEdge.id, { animated: e.target.checked })}
                className="h-4 w-4 rounded accent-indigo-600"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-800/60">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {language === 'bn' ? 'ড্যাশড সংযোগ লাইন' : 'Dashed Connector'}
              </span>
              <input
                type="checkbox"
                checked={isDashed}
                onChange={(e) => updateEdge(selectedEdge.id, { dashed: e.target.checked })}
                className="h-4 w-4 rounded accent-indigo-600"
              />
            </label>
          </div>

          {/* Line Color */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-500 dark:text-slate-400">
              {tr('Line Color')}
            </label>
            <div className="flex flex-wrap gap-2">
              {EDGE_COLOR_SWATCHES.map((swatch) => {
                const isSelected = currentColor === swatch.value;
                return (
                  <button
                    key={swatch.label}
                    type="button"
                    title={swatch.label}
                    aria-label={`Set connection color to ${swatch.label}`}
                    onClick={() => updateEdge(selectedEdge.id, { color: swatch.value })}
                    className={`flex h-6 w-6 items-center justify-center rounded-full border transition hover:scale-110 ${
                      swatch.value
                        ? 'border-transparent'
                        : 'border-slate-300 bg-slate-400 dark:border-slate-600 dark:bg-slate-500'
                    }`}
                    style={swatch.value ? { backgroundColor: swatch.value } : undefined}
                  >
                    {isSelected && <Check className="h-3.5 w-3.5 text-white" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Reverse & Delete Actions */}
          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                if (reverseEdge(selectedEdge.id)) {
                  addToast({ message: 'Connection direction reversed', type: 'info' });
                }
              }}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              {language === 'bn' ? 'দিক উল্টান' : 'Reverse'}
            </button>
            <button
              type="button"
              onClick={handleDelete}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-50 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-100 dark:bg-rose-950/50 dark:text-rose-400 dark:hover:bg-rose-900/60"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {tr('Delete')}
            </button>
          </div>
            </>
          )}
        </div>
      </aside>
    </>
  );
}
