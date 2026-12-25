import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronsDownUp,
  ChevronsUpDown,
  Columns3,
  Database,
  Eye,
  FileCode2,
  FileJson,
  FolderKanban,
  Image as ImageIcon,
  Kanban,
  Keyboard,
  Link2,
  Maximize,
  Moon,
  Network,
  PanelLeft,
  Pencil,
  Radio,
  Redo2,
  Rows3,
  Search,
  Share2,
  ShieldCheck,
  Sun,
  Undo2,
  X,
} from 'lucide-react';
import {
  CARD_TEMPLATE_LIST,
  getCardTemplate,
  getStatusLabelForCard,
} from '../config/cardTemplates';
import { translateUiString } from '../i18n/bnDictionary';
import { CARD_TYPE_LABELS_I18N, STATUS_LABELS_I18N, useT } from '../i18n/translations';
import { useSharedBookmarksStore } from '../store/useSharedBookmarksStore';
import { useWorkflowStore } from '../store/useWorkflowStore';
import {
  downloadProjectPng,
  downloadProjectSvg,
  slugifyFilename,
} from '../utils/exportDiagram';
import { getEffectivePermissions } from '../utils/shareLink';

interface CommandItem {
  id: string;
  group: string;
  label: string;
  subtitle?: string;
  shortcut?: string;
  Icon: typeof Search;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onToggleSidebar: () => void;
  onOpenShare: () => void;
  onOpenStorageSettings: () => void;
  onOpenSharedBookmark?: (sourceHash: string) => void;
  onToggleFullscreen: () => void;
  onOpenShortcuts: () => void;
}

export function CommandPalette({
  open,
  onClose,
  onToggleSidebar,
  onOpenShare,
  onOpenStorageSettings,
  onOpenSharedBookmark,
  onToggleFullscreen,
  onOpenShortcuts,
}: CommandPaletteProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const { language, n } = useT();
  const tr = (text: string) => translateUiString(text, language);

  const workspaces = useWorkflowStore((s) => s.workspaces);
  const projects = useWorkflowStore((s) => s.projects);
  const activeProjectId = useWorkflowStore((s) => s.activeProjectId);
  const sharedSession = useWorkflowStore((s) => s.sharedSession);
  const viewOnlyMode = useWorkflowStore((s) => s.viewOnlyMode);
  const toggleViewOnlyMode = useWorkflowStore((s) => s.toggleViewOnlyMode);
  const viewMode = useWorkflowStore((s) => s.viewMode);
  const darkMode = useWorkflowStore((s) => s.darkMode);
  const sidebarCollapsed = useWorkflowStore((s) => s.sidebarCollapsed);
  const preventOverlap = useWorkflowStore((s) => s.preventOverlap);
  const expandAllCards = useWorkflowStore((s) => s.expandAllCards);
  const toggleExpandAllCards = useWorkflowStore((s) => s.toggleExpandAllCards);
  const sharedBookmarks = useSharedBookmarksStore((s) => s.bookmarks);
  const setActiveProject = useWorkflowStore((s) => s.setActiveProject);
  const setSelectedNodeId = useWorkflowStore((s) => s.setSelectedNodeId);
  const requestPanToSelected = useWorkflowStore((s) => s.requestPanToSelected);
  const openCreateCardModal = useWorkflowStore((s) => s.openCreateCardModal);
  const autoLayout = useWorkflowStore((s) => s.autoLayout);
  const fixAllOverlaps = useWorkflowStore((s) => s.fixAllOverlaps);
  const toggleDarkMode = useWorkflowStore((s) => s.toggleDarkMode);
  const togglePreventOverlap = useWorkflowStore((s) => s.togglePreventOverlap);
  const setViewMode = useWorkflowStore((s) => s.setViewMode);
  const undo = useWorkflowStore((s) => s.undo);
  const redo = useWorkflowStore((s) => s.redo);
  const exportProjectJson = useWorkflowStore((s) => s.exportProjectJson);
  const addToast = useWorkflowStore((s) => s.addToast);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId),
    [projects, activeProjectId]
  );

  const perms = getEffectivePermissions(sharedSession, viewOnlyMode);
  const isShared = Boolean(sharedSession);
  const canInspect = perms.allowInspectDetails || perms.allowEditCards;
  const canExpandCards = !isShared || Boolean(perms.allowExpandedCards);
  const canUndoRedo = perms.allowEditCards || perms.allowInteractiveCheck || perms.allowDragAndDrop;

  const items = useMemo<CommandItem[]>(() => {
    const actions: CommandItem[] = [
      ...(!isShared && activeProject
        ? [
            {
              id: 'act-share-project',
              group: 'Actions',
              label: 'Share Project Link & Permissions',
              subtitle: 'Generate custom role/view/theme share link',
              Icon: Share2,
              run: () => onOpenShare(),
            },
          ]
        : []),
      ...(perms.allowEditCards
        ? CARD_TEMPLATE_LIST.map((tpl) => ({
            id: `act-add-${tpl.type}`,
            group: 'Actions',
            label:
              language === 'bn'
                ? `নতুন ${CARD_TYPE_LABELS_I18N.bn[tpl.type]} কার্ড`
                : `New ${tpl.label} Card`,
            subtitle: tr(tpl.tagline),
            shortcut: tpl.shortcut,
            Icon: tpl.Icon,
            run: () => openCreateCardModal({ cardType: tpl.type }),
          }))
        : []),
      ...(!isShared
        ? [
            {
              id: 'act-storage-settings',
              group: 'Workspace & View',
              label: 'Connect Your Storage / Database (BYOD)',
              subtitle: 'Configure Supabase, Firebase, Google Drive, or Custom REST API',
              Icon: Database,
              run: () => onOpenStorageSettings(),
            },
            {
              id: 'act-sidebar',
              group: 'Workspace & View',
              label: sidebarCollapsed ? 'Show Sidebar' : 'Hide Sidebar (More Space)',
              shortcut: 'Ctrl+B',
              Icon: PanelLeft,
              run: () => onToggleSidebar(),
            },
          ]
        : []),
      ...(!isShared
        ? [
            {
              id: 'act-toggle-view-only-mode',
              group: 'Workspace & View',
              label: viewOnlyMode
                ? language === 'bn'
                  ? 'এডিট মোডে ফিরে যান'
                  : 'Switch to Edit Mode'
                : language === 'bn'
                ? 'ভিউ মোড চালু করুন (কার্ড লক থাকবে)'
                : 'Switch to View-Only Mode (Lock Cards)',
              subtitle:
                language === 'bn'
                  ? 'অসাবধানতাবশত কার্ড নড়াচড়া ও অপ্রয়োজনীয় সিঙ্ক বন্ধ রাখে'
                  : 'Prevents accidental card drags while panning or zooming',
              shortcut: 'P',
              Icon: viewOnlyMode ? Pencil : Eye,
              run: () => toggleViewOnlyMode(),
            },
          ]
        : []),
      ...(canExpandCards
        ? [
            {
              id: 'act-toggle-expand-cards',
              group: 'Workspace & View',
              label: expandAllCards
                ? language === 'bn'
                  ? 'সব কার্ড ডিফল্ট সাইজে ফিরিয়ে আনুন'
                  : 'Collapse All Cards to Default Size'
                : language === 'bn'
                ? 'সব কার্ড এক্সপ্যান্ড করে পূর্ণ তথ্য দেখুন'
                : 'Expand All Cards to Full Height',
              subtitle:
                language === 'bn'
                  ? 'কার্ড না খুলেই সব চেকবক্স, ট্যাগ ও বিবরণ দেখুন'
                  : 'Show all checkboxes, tags & full details directly on cards',
              Icon: expandAllCards ? ChevronsDownUp : ChevronsUpDown,
              run: () => toggleExpandAllCards(),
            },
          ]
        : []),
      {
        id: 'act-fullscreen',
        group: 'Workspace & View',
        label: 'Toggle Fullscreen Mode',
        shortcut: 'F',
        Icon: Maximize,
        run: () => onToggleFullscreen(),
      },
      ...(perms.allowedViews === 'both'
        ? [
            {
              id: 'act-view',
              group: 'Workspace & View',
              label: viewMode === 'diagram' ? 'Switch to Board View' : 'Switch to Diagram View',
              shortcut: 'V',
              Icon: viewMode === 'diagram' ? Kanban : Network,
              run: () => setViewMode(viewMode === 'diagram' ? 'board' : 'diagram'),
            },
          ]
        : []),
      ...(perms.allowEditCards
        ? [
            {
              id: 'act-layout-lr',
              group: 'Layout',
              label: 'Auto Layout: Left to Right',
              shortcut: 'L',
              Icon: Columns3,
              run: () => {
                autoLayout('LR');
                window.dispatchEvent(new CustomEvent('flowgrid:fit-view', { detail: { delay: 45 } }));
                addToast({ message: 'Arranged left-to-right', type: 'info' });
              },
            },
            {
              id: 'act-layout-tb',
              group: 'Layout',
              label: 'Auto Layout: Top to Bottom',
              Icon: Rows3,
              run: () => {
                autoLayout('TB');
                window.dispatchEvent(new CustomEvent('flowgrid:fit-view', { detail: { delay: 45 } }));
                addToast({ message: 'Arranged top-to-bottom', type: 'info' });
              },
            },
            {
              id: 'act-fix-overlaps',
              group: 'Layout',
              label: 'Fix Overlapping Cards Now',
              Icon: ShieldCheck,
              run: () => {
                const count = fixAllOverlaps();
                addToast({
                  message:
                    count > 0
                      ? `Separated ${count} overlapping card(s)`
                      : 'No overlapping cards found',
                  type: count > 0 ? 'success' : 'info',
                });
              },
            },
            {
              id: 'act-toggle-overlap',
              group: 'Layout',
              label: preventOverlap ? 'Disable Auto Overlap Guard' : 'Enable Auto Overlap Guard',
              Icon: ShieldCheck,
              run: () => togglePreventOverlap(),
            },
          ]
        : []),
      ...(perms.themeMode === 'user'
        ? [
            {
              id: 'act-theme',
              group: 'Workspace & View',
              label: darkMode ? 'Switch to Light Theme' : 'Switch to Dark Theme',
              shortcut: 'T',
              Icon: darkMode ? Sun : Moon,
              run: () => toggleDarkMode(),
            },
          ]
        : []),
      ...(canUndoRedo
        ? [
            {
              id: 'act-undo',
              group: 'History',
              label: 'Undo Last Change',
              shortcut: 'Ctrl+Z',
              Icon: Undo2,
              run: () => {
                undo();
              },
            },
            {
              id: 'act-redo',
              group: 'History',
              label: 'Redo Change',
              shortcut: 'Ctrl+Y',
              Icon: Redo2,
              run: () => {
                redo();
              },
            },
          ]
        : []),
      ...(perms.allowDownloadJson
        ? [
            {
              id: 'act-export-json',
              group: 'Export',
              label: 'Export Project JSON',
              Icon: FileJson,
              run: () => {
                const json = exportProjectJson();
                if (!json || !activeProject) return;
                const blob = new Blob([json], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${slugifyFilename(activeProject.name)}-workflow.json`;
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                addToast({ message: 'Exported workflow JSON', type: 'success' });
              },
            },
          ]
        : []),
      ...(perms.allowDownloadImage
        ? [
            {
              id: 'act-export-svg',
              group: 'Export',
              label: 'Export Diagram as SVG',
              Icon: FileCode2,
              run: () => {
                if (!activeProject) return;
                downloadProjectSvg(activeProject, darkMode);
                addToast({ message: 'Exported diagram as SVG', type: 'success' });
              },
            },
            {
              id: 'act-export-png',
              group: 'Export',
              label: 'Export Diagram as PNG',
              Icon: ImageIcon,
              run: () => {
                if (!activeProject) return;
                downloadProjectPng(activeProject, darkMode)
                  .then(() => addToast({ message: 'Exported diagram as PNG', type: 'success' }))
                  .catch(() => addToast({ message: 'Failed to export PNG', type: 'error' }));
              },
            },
          ]
        : []),
      {
        id: 'act-shortcuts',
        group: 'Help',
        label: 'View All Keyboard Shortcuts',
        shortcut: '?',
        Icon: Keyboard,
        run: () => onOpenShortcuts(),
      },
    ];

    const projectItems: CommandItem[] = isShared
      ? []
      : projects.map((p) => {
          const ws = workspaces.find((w) => w.id === p.workspaceId);
          return {
            id: `proj-${p.id}`,
            group: 'Projects',
            label: p.name,
            subtitle:
              language === 'bn'
                ? `${ws?.name ?? 'ওয়ার্কস্পেস'} · ${n(p.nodes.length)}টি কার্ড`
                : `${ws?.name ?? 'Workspace'} · ${p.nodes.length} cards`,
            Icon: FolderKanban,
            run: () => setActiveProject(p.id),
          };
        });

    const cardItems: CommandItem[] = !canInspect
      ? []
      : projects.flatMap((p) =>
          p.nodes.map((node) => {
            const tpl = getCardTemplate(node.data.cardType);
            return {
              id: `card-${p.id}-${node.id}`,
              group: 'Jump to Card',
              label: node.data.title || (language === 'bn' ? 'শিরোনামহীন কার্ড' : 'Untitled Card'),
              subtitle: `${p.name} · ${CARD_TYPE_LABELS_I18N[language][node.data.cardType]} · ${
                language === 'bn'
                  ? STATUS_LABELS_I18N.bn[node.data.status]
                  : getStatusLabelForCard(node.data.cardType, node.data.status)
              }${node.data.assignee ? ` · ${node.data.assignee}` : ''}`,
              Icon: tpl.Icon,
              run: () => {
                if (p.id !== activeProjectId) {
                  setActiveProject(p.id);
                }
                setTimeout(() => {
                  setSelectedNodeId(node.id);
                  requestPanToSelected();
                }, 25);
              },
            };
          })
        );

    const sharedBookmarkItems: CommandItem[] =
      isShared || !onOpenSharedBookmark
        ? []
        : sharedBookmarks.map((bm) => ({
            id: `shared-bm-${bm.id}`,
            group: 'Shared With Me',
            label: bm.projectName,
            subtitle:
              language === 'bn'
                ? `${bm.mode === 'live' ? 'লাইভ শেয়ার' : 'স্ন্যাপশট'} · ${n(bm.cardCount)}টি কার্ড · মূল লিংকে খুলবে`
                : `${bm.mode === 'live' ? 'Live Share' : 'Snapshot'} · ${bm.cardCount} cards · Opens via share link`,
            Icon: bm.mode === 'live' ? Radio : Link2,
            run: () => onOpenSharedBookmark(bm.sourceHash),
          }));

    return [...actions, ...projectItems, ...sharedBookmarkItems, ...cardItems];
  }, [
    workspaces,
    projects,
    sharedBookmarks,
    activeProject,
    activeProjectId,
    isShared,
    perms,
    canInspect,
    canExpandCards,
    canUndoRedo,
    viewMode,
    darkMode,
    sidebarCollapsed,
    preventOverlap,
    expandAllCards,
    toggleExpandAllCards,
    viewOnlyMode,
    toggleViewOnlyMode,
    openCreateCardModal,
    onOpenShare,
    onOpenStorageSettings,
    onOpenSharedBookmark,
    autoLayout,
    fixAllOverlaps,
    onToggleSidebar,
    onToggleFullscreen,
    toggleDarkMode,
    togglePreventOverlap,
    setViewMode,
    undo,
    redo,
    exportProjectJson,
    setActiveProject,
    setSelectedNodeId,
    requestPanToSelected,
    onOpenShortcuts,
    addToast,
    language,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 18);
    return items
      .filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          (item.subtitle ?? '').toLowerCase().includes(q) ||
          item.group.toLowerCase().includes(q)
      )
      .slice(0, 20);
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) =>
          filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0
        );
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        const chosen = filtered[activeIndex];
        onClose();
        chosen.run();
      }
    };
    window.addEventListener('keydown', handleKey, { capture: true });
    return () => window.removeEventListener('keydown', handleKey, { capture: true });
  }, [open, filtered, activeIndex, onClose]);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 px-4 pt-[12vh] backdrop-blur-xs dark:bg-slate-950/75"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-slate-900 dark:ring-1 dark:ring-white/5"
      >
        {/* Search Input */}
        <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <Search className="h-4 w-4 shrink-0 text-indigo-500" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr('Type a command, card title, or project name...')}
            className="flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-white dark:placeholder:text-slate-500"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="rounded p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <kbd className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
            Esc
          </kbd>
        </div>

        {/* Results */}
        <div className="max-h-[56vh] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-400">
              {tr('No matching commands, projects, or cards found.')}
            </p>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.Icon;
              const active = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onClose();
                    item.run();
                  }}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-xs transition ${
                    active
                      ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-200'
                      : 'text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-semibold">{tr(item.label)}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:bg-slate-800 dark:text-slate-300">
                        {tr(item.group)}
                      </span>
                    </div>
                    {item.subtitle && (
                      <p className="truncate text-[11px] text-slate-400">{tr(item.subtitle)}</p>
                    )}
                  </div>
                  {item.shortcut && (
                    <kbd className="shrink-0 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                      {item.shortcut}
                    </kbd>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
