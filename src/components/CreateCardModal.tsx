import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowRight, X } from 'lucide-react';
import {
  CARD_TEMPLATE_LIST,
  getCardTemplate,
  getDefaultCardData,
  getTypeSpecificDefaults,
} from '../config/cardTemplates';
import { translateUiString } from '../i18n/bnDictionary';
import { CARD_TYPE_LABELS_I18N, useT } from '../i18n/translations';
import { useWorkflowStore } from '../store/useWorkflowStore';
import type { CardType, WorkflowCardData } from '../types/workflow';
import { CardCategoryFields } from './CardCategoryFields';

export function CreateCardModal() {
  const createCardModal = useWorkflowStore((s) => s.createCardModal);
  const closeCreateCardModal = useWorkflowStore((s) => s.closeCreateCardModal);
  const { language } = useT();
  const tr = (text: string) => translateUiString(text, language);
  const addCard = useWorkflowStore((s) => s.addCard);
  const addConnectedCard = useWorkflowStore((s) => s.addConnectedCard);
  const addToast = useWorkflowStore((s) => s.addToast);
  const projects = useWorkflowStore((s) => s.projects);
  const activeProjectId = useWorkflowStore((s) => s.activeProjectId);

  const [draft, setDraft] = useState<WorkflowCardData>(() => getDefaultCardData('task'));
  const [customColorPicked, setCustomColorPicked] = useState(false);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId),
    [projects, activeProjectId]
  );

  const sourceNode = useMemo(() => {
    if (!createCardModal?.connectFromNodeId || !activeProject) return null;
    return activeProject.nodes.find((n) => n.id === createCardModal.connectFromNodeId) ?? null;
  }, [createCardModal?.connectFromNodeId, activeProject]);

  useEffect(() => {
    if (!createCardModal) return;
    const initialType: CardType = createCardModal.cardType ?? 'task';
    setDraft(
      getDefaultCardData(initialType, {
        title: '',
        ...(createCardModal.status ? { status: createCardModal.status } : {}),
      })
    );
    setCustomColorPicked(false);
  }, [createCardModal]);

  useEffect(() => {
    if (!createCardModal) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeCreateCardModal();
      }
    };
    window.addEventListener('keydown', handleKey, { capture: true });
    return () => window.removeEventListener('keydown', handleKey, { capture: true });
  }, [createCardModal, closeCreateCardModal]);

  if (!createCardModal) return null;

  const activeTpl = getCardTemplate(draft.cardType);

  const handleSelectType = (nextType: CardType) => {
    if (nextType === draft.cardType) return;
    const nextTpl = getCardTemplate(nextType);
    const nextDefaults = getTypeSpecificDefaults(nextType);
    setDraft((prev) => ({
      ...prev,
      cardType: nextType,
      color: customColorPicked ? prev.color : nextTpl.defaultColor,
      ...(nextType === 'decision' &&
      (!prev.decisionOptions || prev.decisionOptions.length === 0)
        ? { decisionOptions: [...(nextDefaults.decisionOptions ?? ['Approve', 'Revise'])] }
        : {}),
      ...(nextType === 'decision' && !prev.decisionImpact
        ? { decisionImpact: 'medium' }
        : {}),
      ...(nextType === 'research' && !prev.confidence ? { confidence: 'medium' } : {}),
      ...(nextType === 'organize' && !prev.hubCategory
        ? { hubCategory: 'Resources' }
        : {}),
      ...(nextType === 'note' && !prev.noteTone ? { noteTone: 'info' } : {}),
    }));
  };

  const handlePatch = (patch: Partial<WorkflowCardData>) => {
    if (patch.color !== undefined) {
      setCustomColorPicked(true);
    }
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const finalData: WorkflowCardData = {
      ...draft,
      title: draft.title.trim() || activeTpl.defaultTitle,
    };

    if (createCardModal.connectFromNodeId) {
      addConnectedCard(createCardModal.connectFromNodeId, draft.cardType, finalData);
      addToast({ message: `Added connected ${activeTpl.shortLabel}`, type: 'success' });
    } else {
      addCard({
        cardType: draft.cardType,
        status: draft.status,
        position: createCardModal.position,
        initialData: finalData,
      });
      addToast({ message: `Created ${activeTpl.shortLabel} card`, type: 'success' });
    }
    closeCreateCardModal();
  };

  return (
    <div
      onClick={closeCreateCardModal}
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-card-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 backdrop-blur-xs sm:p-4 dark:bg-slate-950/75"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-slate-900 dark:ring-1 dark:ring-white/5"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="h-3 w-3 shrink-0 rounded-full"
                style={{ backgroundColor: draft.color || activeTpl.defaultColor }}
              />
              <h3
                id="create-card-modal-title"
                className="font-display text-base font-bold text-slate-900 dark:text-white"
              >
                {sourceNode ? tr('Add Connected Next Card') : tr('Create Workflow Card')}
              </h3>
              {sourceNode && (
                <span className="inline-flex max-w-[200px] items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
                  <ArrowRight className="h-3 w-3 shrink-0" />
                  <span className="truncate">{sourceNode.data.title || 'Card'}</span>
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={closeCreateCardModal}
            aria-label="Close card creator"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {/* 6-Category Template Picker */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {tr('Card Category & Style')}
                </label>
                <span className="text-[11px] font-medium text-slate-400">
                  {tr('Tailors fields & card layout')}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {CARD_TEMPLATE_LIST.map((tpl) => {
                  const Icon = tpl.Icon;
                  const active = draft.cardType === tpl.type;
                  return (
                    <button
                      key={tpl.type}
                      type="button"
                      onClick={() => handleSelectType(tpl.type)}
                      className={`flex items-start gap-2 rounded-xl border p-2.5 text-left transition ${
                        active
                          ? 'border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-500/20 dark:border-indigo-400 dark:bg-indigo-950/50 dark:ring-indigo-400/25'
                          : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-slate-100/70 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:border-slate-700 dark:hover:bg-slate-800/90'
                      }`}
                    >
                      <span
                        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white shadow-xs"
                        style={{ backgroundColor: tpl.defaultColor }}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                            {CARD_TYPE_LABELS_I18N[language][tpl.type]}
                          </span>
                          <kbd className="hidden rounded bg-white/80 px-1 text-[9px] font-semibold text-slate-400 sm:inline dark:bg-slate-900 dark:text-slate-400">
                            {tpl.shortcut}
                          </kbd>
                        </div>
                        <span className="block truncate text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          {tr(tpl.categoryBadge)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div
                className="mt-2 flex items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300"
              >
                <activeTpl.Icon
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: activeTpl.defaultColor }}
                />
                <span>{tr(activeTpl.tagline)}</span>
              </div>
            </div>

            <div className="h-px bg-slate-100 dark:bg-slate-800" />

            {/* Category-Tailored Inputs & Settings */}
            <CardCategoryFields
              data={draft}
              onPatch={handlePatch}
              mode="create"
              autoFocusTitle
              resetKey="create-modal"
            />
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/80">
            <button
              type="button"
              onClick={closeCreateCardModal}
              className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {tr('Cancel')}
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-95"
              style={{ backgroundColor: draft.color || activeTpl.defaultColor }}
            >
              <activeTpl.Icon className="h-3.5 w-3.5" />
              <span>{tr(`Create ${activeTpl.shortLabel}`)}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
