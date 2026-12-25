import { useEffect } from 'react';
import { Keyboard, X } from 'lucide-react';
import { translateUiString } from '../i18n/bnDictionary';
import { useT } from '../i18n/translations';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUT_GROUPS: { title: string; items: { keys: string[]; label: string }[] }[] = [
  {
    title: 'Cards & Quick Actions',
    items: [
      {
        keys: ['N', 'R', 'H', 'M', 'G', 'O'],
        label: 'New Task / Research / Organize / Milestone / Decision / Note',
      },
      { keys: ['Shift', 'Enter'], label: 'Add connected next card from selected' },
      { keys: ['Enter', '/', 'E'], label: 'Open edit inspector & focus card/line title' },
      { keys: ['1', '2', '3', '4'], label: 'Set Status (To Do / Progress / Review / Done)' },
      { keys: ['Space'], label: 'Cycle selected card status' },
      { keys: ['Ctrl / ⌘', 'X', 'C', 'V'], label: 'Cut, copy & paste selected card' },
      { keys: ['Ctrl / ⌘', 'D'], label: 'Duplicate selected card' },
      { keys: ['Del / Backspace'], label: 'Delete selected card(s) or connection line' },
    ],
  },
  {
    title: 'Navigation & Layout',
    items: [
      { keys: ['Hover / Click'], label: 'Hover to select for shortcuts · Click to open full edit' },
      { keys: ['Arrow Keys'], label: 'Navigate spatially across cards AND connection lines' },
      { keys: ['[', ']'], label: 'Step forward / back through workflow cards & lines' },
      { keys: ['Shift', 'Arrows'], label: 'Nudge selected card position by 16px' },
      { keys: ['Ctrl / ⌘', 'A'], label: 'Select all cards on canvas' },
      { keys: ['L', '/', 'Shift+L'], label: 'Auto Layout (Shift toggles LR ↔ TB)' },
      { keys: ['0'], label: 'Fit diagram to screen' },
    ],
  },
  {
    title: 'Workspace & Studio',
    items: [
      { keys: ['Ctrl / ⌘', 'K'], label: 'Open Command Palette (Jump & Actions)' },
      { keys: ['Ctrl / ⌘', 'B'], label: 'Hide / Show Sidebar (also \\)' },
      { keys: ['F'], label: 'Toggle Fullscreen mode' },
      { keys: ['P'], label: 'Toggle View-Only ↔ Edit mode (lock cards)' },
      { keys: ['V'], label: 'Switch Diagram ↔ Board view' },
      { keys: ['T'], label: 'Toggle Dark / Light theme' },
      { keys: ['/'], label: 'Focus filter search bar' },
      { keys: ['Ctrl / ⌘', 'Z', '/', 'Y'], label: 'Undo / Redo edits' },
      { keys: ['Right-Click'], label: 'Context menu on card, edge, or empty canvas' },
    ],
  },
];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const { language } = useT();
  const tr = (text: string) => translateUiString(text, language);
  if (!open) return null;

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs dark:bg-slate-950/75"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-slate-900 dark:ring-1 dark:ring-white/5"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <Keyboard className="h-4 w-4" />
            </span>
            <h3
              id="shortcuts-modal-title"
              className="font-display text-base font-bold text-slate-900 dark:text-white"
            >
              {tr('Keyboard Shortcuts & Gestures')}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts dialog"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title}>
              <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {tr(group.title)}
              </h4>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {group.items.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between gap-3 py-1.5 text-xs"
                  >
                    <span className="text-slate-600 dark:text-slate-300">{tr(item.label)}</span>
                    <div className="flex shrink-0 items-center gap-1">
                      {item.keys.map((k, idx) => (
                        <kbd
                          key={`${item.label}-${idx}`}
                          className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          {k}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
