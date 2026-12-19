import { useEffect, useState, type FormEvent } from 'react';
import {
  Briefcase,
  Check,
  Code2,
  Globe,
  Layers,
  Megaphone,
  Palette,
  Rocket,
  ShieldCheck,
  X,
} from 'lucide-react';
import { translateUiString } from '../i18n/bnDictionary';
import { useT } from '../i18n/translations';

const COLORS = ['#6366f1', '#ec4899', '#10b981', '#0ea5e9', '#f59e0b', '#8b5cf6', '#ef4444'];

export const WORKSPACE_ICON_MAP = {
  Layers,
  Megaphone,
  Briefcase,
  Code2,
  Rocket,
  Palette,
  ShieldCheck,
  Globe,
} as const;

export type WorkspaceIconName = keyof typeof WORKSPACE_ICON_MAP;
const WORKSPACE_ICON_KEYS = Object.keys(WORKSPACE_ICON_MAP) as WorkspaceIconName[];

export interface ModalState {
  action: 'create' | 'edit';
  entity: 'workspace' | 'project';
  targetId?: string;
  initialData?: {
    name: string;
    description: string;
    color: string;
    icon?: string;
  };
}

interface CreateModalProps {
  state: ModalState | null;
  onClose: () => void;
  onSubmit: (data: { name: string; description: string; color: string; icon: string }) => void;
}

export function CreateModal({ state, onClose, onSubmit }: CreateModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(COLORS[0]);
  const [icon, setIcon] = useState<string>('Layers');

  useEffect(() => {
    if (!state) return;
    setName(state.initialData?.name ?? '');
    setDescription(state.initialData?.description ?? '');
    setColor(state.initialData?.color ?? COLORS[0]);
    setIcon(state.initialData?.icon ?? 'Layers');
  }, [state]);

  useEffect(() => {
    if (!state) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [state, onClose]);

  const { language } = useT();
  const tr = (text: string) => translateUiString(text, language);

  if (!state) return null;

  const isWorkspace = state.entity === 'workspace';
  const isEdit = state.action === 'edit';

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSubmit({
      name: name.trim(),
      description: description.trim(),
      color,
      icon,
    });
    onClose();
  };

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="entity-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs dark:bg-slate-950/75"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700/80 dark:bg-slate-900 dark:ring-1 dark:ring-white/5"
      >
        <div className="mb-4 flex items-center justify-between">
          <h3
            id="entity-modal-title"
            className="font-display text-base font-bold text-slate-900 dark:text-white"
          >
            {isEdit
              ? isWorkspace
                ? tr('Edit Workspace')
                : tr('Edit Project')
              : isWorkspace
              ? tr('Create New Workspace')
              : tr('Create New Project')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isWorkspace ? tr('Workspace Name') : tr('Project Name')}
            </label>
            <input
              type="text"
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                isWorkspace ? 'e.g., Design Studio, Sales Ops...' : 'e.g., Mobile App v2 Workflow...'
              }
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-indigo-400 dark:focus:bg-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400">
              {tr('Description (Optional)')}
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short summary of goals or scope..."
              className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-indigo-400 dark:focus:bg-slate-900"
            />
          </div>

          {isWorkspace && (
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-500 dark:text-slate-400">
                {tr('Workspace Icon')}
              </label>
              <div className="flex flex-wrap gap-2">
                {WORKSPACE_ICON_KEYS.map((iconKey) => {
                  const IconComp = WORKSPACE_ICON_MAP[iconKey];
                  const selected = icon === iconKey;
                  return (
                    <button
                      key={iconKey}
                      type="button"
                      onClick={() => setIcon(iconKey)}
                      title={iconKey}
                      aria-label={`Select ${iconKey} icon`}
                      className={`flex h-8 w-8 items-center justify-center rounded-xl border transition ${
                        selected
                          ? 'border-indigo-500 bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300'
                          : 'border-slate-200 bg-slate-50 text-slate-500 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:border-slate-600 dark:hover:bg-slate-700/80'
                      }`}
                    >
                      <IconComp className="h-4 w-4" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-500 dark:text-slate-400">
              {tr('Accent Color')}
            </label>
            <div className="flex gap-2">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  aria-label={`Select color ${c}`}
                  className="flex h-7 w-7 items-center justify-center rounded-full transition hover:scale-110"
                  style={{ backgroundColor: c }}
                >
                  {color === c && <Check className="h-3.5 w-3.5 text-white" />}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {tr('Cancel')}
            </button>
            <button
              type="submit"
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 dark:hover:bg-indigo-500"
            >
              {isEdit
                ? tr('Save Changes')
                : isWorkspace
                ? tr('Create Workspace')
                : tr('Create Project')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
