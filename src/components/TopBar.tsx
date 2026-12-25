import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type RefObject,
} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookmarkPlus,
  CheckCheck,
  ChevronDown,
  Cloud,
  Command,
  Download,
  Eye,
  FileCode2,
  FileJson,
  HardDrive,
  Image as ImageIcon,
  Kanban,
  Keyboard,
  Languages,
  Lock,
  LogIn,
  Maximize,
  Menu,
  Minimize,
  Moon,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Radio,
  Redo2,
  RefreshCw,
  Search,
  Share2,
  Shield,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Undo2,
  Upload,
  UserCheck,
  WifiOff,
  X,
} from 'lucide-react';
import { CARD_TEMPLATE_LIST, getCardTemplate } from '../config/cardTemplates';
import {
  CARD_TYPE_LABELS_I18N,
  PRIORITY_LABELS_I18N,
  STATUS_LABELS_I18N,
  useT,
} from '../i18n/translations';
import { needsSessionReauth } from '../storage/storageManager';
import { useStorageStore } from '../store/useStorageStore';
import { useWorkflowStore } from '../store/useWorkflowStore';
import { MizWorkLogo } from './MizWorkLogo';
import type { CardTypeFilter, PriorityFilter, TaskStatus } from '../types/workflow';
import {
  downloadProjectPng,
  downloadProjectSvg,
  slugifyFilename,
} from '../utils/exportDiagram';
import { isOverdue } from '../utils/projectValidation';
import {
  getEffectivePermissions,
  PROVIDER_LABELS,
  SHARE_ROLE_LABELS,
} from '../utils/shareLink';

interface TopBarProps {
  onToggleSidebar: () => void;
  onEditActiveProject: () => void;
  onOpenShare: () => void;
  onOpenStorageSettings: () => void;
  onOpenAccountLogin: () => void;
  onRefreshLiveShare?: () => void;
  onExitSharedView: () => void;
  onSaveSharedCopy: () => void;
  onOpenShortcuts: () => void;
  onOpenCommandPalette: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  showInstallAction?: boolean;
  onInstallApp?: () => void;
}

export function TopBar({
  onToggleSidebar,
  onEditActiveProject,
  onOpenShare,
  onOpenStorageSettings,
  onOpenAccountLogin,
  onRefreshLiveShare,
  onExitSharedView,
  onSaveSharedCopy,
  onOpenShortcuts,
  onOpenCommandPalette,
  isFullscreen,
  onToggleFullscreen,
  searchInputRef,
  showInstallAction = false,
  onInstallApp,
}: TopBarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const transferMenuRef = useRef<HTMLDivElement>(null);
  const filterToggleRef = useRef<HTMLButtonElement>(null);
  const filterBarRef = useRef<HTMLDivElement>(null);

  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [transferMenuOpen, setTransferMenuOpen] = useState(false);

  const workspaces = useWorkflowStore((s) => s.workspaces);
  const projects = useWorkflowStore((s) => s.projects);
  const activeWorkspaceId = useWorkflowStore((s) => s.activeWorkspaceId);
  const activeProjectId = useWorkflowStore((s) => s.activeProjectId);
  const sharedSession = useWorkflowStore((s) => s.sharedSession);
  const viewOnlyMode = useWorkflowStore((s) => s.viewOnlyMode);
  const sidebarCollapsed = useWorkflowStore((s) => s.sidebarCollapsed);
  const toggleSidebarCollapsed = useWorkflowStore((s) => s.toggleSidebarCollapsed);
  const viewMode = useWorkflowStore((s) => s.viewMode);
  const setViewMode = useWorkflowStore((s) => s.setViewMode);
  const darkMode = useWorkflowStore((s) => s.darkMode);
  const toggleDarkMode = useWorkflowStore((s) => s.toggleDarkMode);
  const toggleLanguage = useWorkflowStore((s) => s.toggleLanguage);
  const { language, t, n } = useT();
  const searchQuery = useWorkflowStore((s) => s.searchQuery);
  const setSearchQuery = useWorkflowStore((s) => s.setSearchQuery);
  const statusFilter = useWorkflowStore((s) => s.statusFilter);
  const setStatusFilter = useWorkflowStore((s) => s.setStatusFilter);
  const priorityFilter = useWorkflowStore((s) => s.priorityFilter);
  const setPriorityFilter = useWorkflowStore((s) => s.setPriorityFilter);
  const cardTypeFilter = useWorkflowStore((s) => s.cardTypeFilter);
  const setCardTypeFilter = useWorkflowStore((s) => s.setCardTypeFilter);
  const clearFilters = useWorkflowStore((s) => s.clearFilters);
  const history = useWorkflowStore((s) => s.history);
  const undo = useWorkflowStore((s) => s.undo);
  const redo = useWorkflowStore((s) => s.redo);
  const exportProjectJson = useWorkflowStore((s) => s.exportProjectJson);
  const importProjectJson = useWorkflowStore((s) => s.importProjectJson);
  const addToast = useWorkflowStore((s) => s.addToast);

  const storageProvider = useStorageStore((s) => s.provider);
  const syncStatus = useStorageStore((s) => s.syncStatus);
  const isOnline = useStorageStore((s) => s.isOnline);
  const pendingOfflineCount = useStorageStore((s) => s.pendingOfflineCount);
  const getStorageConfig = useStorageStore((s) => s.getConfig);
  const sessionReauthRequired = needsSessionReauth(getStorageConfig());

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId),
    [workspaces, activeWorkspaceId]
  );
  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId),
    [projects, activeProjectId]
  );

  const projectStats = useMemo(() => {
    if (!activeProject) return { total: 0, done: 0, pct: 0, overdue: 0 };
    const total = activeProject.nodes.length;
    const done = activeProject.nodes.filter((n) => n.data.status === 'done').length;
    const overdue = activeProject.nodes.filter(
      (n) => getCardTemplate(n.data.cardType).usesDueDate && isOverdue(n.data.dueDate, n.data.status)
    ).length;
    return {
      total,
      done,
      pct: total > 0 ? Math.round((done / total) * 100) : 0,
      overdue,
    };
  }, [activeProject]);

  const projectHistory = history[activeProjectId];
  const canUndo = (projectHistory?.past.length ?? 0) > 0;
  const canRedo = (projectHistory?.future.length ?? 0) > 0;

  const hasActiveFilter =
    searchQuery.trim().length > 0 ||
    statusFilter !== 'all' ||
    priorityFilter !== 'all' ||
    cardTypeFilter !== 'all';

  const perms = getEffectivePermissions(sharedSession, viewOnlyMode);
  const isShared = Boolean(sharedSession);
  const canUndoRedo = perms.allowEditCards || perms.allowInteractiveCheck || perms.allowDragAndDrop;
  const showTransferMenu =
    perms.allowDownloadJson || perms.allowDownloadImage || !isShared;

  useEffect(() => {
    if (!transferMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (transferMenuRef.current && !transferMenuRef.current.contains(e.target as Node)) {
        setTransferMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTransferMenuOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [transferMenuOpen]);

  useEffect(() => {
    if (!mobileFiltersOpen) return;

    const IDLE_AUTO_HIDE_MS = 7000;
    let idleTimer: number | null = null;

    const clearIdleTimer = () => {
      if (idleTimer !== null) {
        window.clearTimeout(idleTimer);
        idleTimer = null;
      }
    };

    const scheduleAutoHide = () => {
      clearIdleTimer();
      idleTimer = window.setTimeout(() => {
        setMobileFiltersOpen(false);
      }, IDLE_AUTO_HIDE_MS);
    };

    const handleOutsidePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (filterBarRef.current?.contains(target) || filterToggleRef.current?.contains(target)) {
        scheduleAutoHide();
        return;
      }
      setMobileFiltersOpen(false);
    };

    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileFiltersOpen(false);
      }
    };

    const barEl = filterBarRef.current;
    const handleBarActivity = () => {
      scheduleAutoHide();
    };

    scheduleAutoHide();
    window.addEventListener('pointerdown', handleOutsidePointerDown, true);
    window.addEventListener('keydown', handleEsc);

    if (barEl) {
      barEl.addEventListener('input', handleBarActivity);
      barEl.addEventListener('change', handleBarActivity);
      barEl.addEventListener('keydown', handleBarActivity);
      barEl.addEventListener('pointermove', handleBarActivity);
      barEl.addEventListener('touchstart', handleBarActivity, { passive: true });
      barEl.addEventListener('scroll', handleBarActivity, true);
      barEl.addEventListener('focusin', handleBarActivity);
    }

    return () => {
      clearIdleTimer();
      window.removeEventListener('pointerdown', handleOutsidePointerDown, true);
      window.removeEventListener('keydown', handleEsc);
      if (barEl) {
        barEl.removeEventListener('input', handleBarActivity);
        barEl.removeEventListener('change', handleBarActivity);
        barEl.removeEventListener('keydown', handleBarActivity);
        barEl.removeEventListener('pointermove', handleBarActivity);
        barEl.removeEventListener('touchstart', handleBarActivity);
        barEl.removeEventListener('scroll', handleBarActivity, true);
        barEl.removeEventListener('focusin', handleBarActivity);
      }
    };
  }, [mobileFiltersOpen]);

  const handleExportJson = () => {
    setTransferMenuOpen(false);
    const json = exportProjectJson();
    if (!json || !activeProject) {
      addToast({ message: 'Select a project to export.', type: 'error' });
      return;
    }
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slugifyFilename(activeProject.name)}-workflow.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    addToast({ message: 'Exported workflow JSON', type: 'success' });
  };

  const handleExportSvg = () => {
    setTransferMenuOpen(false);
    if (!activeProject) {
      addToast({ message: 'Select a project to export.', type: 'error' });
      return;
    }
    downloadProjectSvg(activeProject, darkMode);
    addToast({ message: 'Exported diagram as SVG', type: 'success' });
  };

  const handleExportPng = async () => {
    setTransferMenuOpen(false);
    if (!activeProject) {
      addToast({ message: 'Select a project to export.', type: 'error' });
      return;
    }
    try {
      await downloadProjectPng(activeProject, darkMode);
      addToast({ message: 'Exported diagram as PNG', type: 'success' });
    } catch {
      addToast({ message: 'Could not generate PNG export.', type: 'error' });
    }
  };

  const handleImport = (e: ChangeEvent<HTMLInputElement>) => {
    setTransferMenuOpen(false);
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const res = importProjectJson(reader.result);
        if (res.ok) {
          addToast({
            message: `Imported "${res.projectName ?? 'Project'}"`,
            type: 'success',
          });
        } else {
          addToast({ message: res.error ?? 'Import failed.', type: 'error' });
        }
      }
    };
    reader.onerror = () => {
      addToast({ message: 'Failed to read selected file.', type: 'error' });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="@container/topbar shrink-0 border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <header className="flex h-14 items-center justify-between gap-1.5 px-2 @[540px]/topbar:gap-2 @[540px]/topbar:px-3 @[768px]/topbar:px-4">
        {/* Left: Sidebar Toggle + Brand + Breadcrumb + Progress */}
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden @[540px]/topbar:gap-1.5 @[768px]/topbar:gap-2">
          {!isShared && (
            <>
              <button
                type="button"
                onClick={onToggleSidebar}
                aria-label="Toggle workspaces menu"
                className="shrink-0 rounded-xl p-1.5 text-slate-600 hover:bg-slate-100 @[540px]/topbar:p-2 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Menu className="h-5 w-5" />
              </button>

              <button
                type="button"
                onClick={toggleSidebarCollapsed}
                title={sidebarCollapsed ? 'Show Sidebar (Ctrl+B)' : 'Hide Sidebar (Ctrl+B)'}
                aria-label={sidebarCollapsed ? 'Show sidebar' : 'Hide sidebar'}
                className="hidden shrink-0 rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 lg:flex dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="h-4.5 w-4.5 text-indigo-500" />
                ) : (
                  <PanelLeftClose className="h-4.5 w-4.5" />
                )}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('flowgrid:fit-view'))}
            title="MizWork — Fit Diagram View"
            aria-label="MizWork logo — fit diagram view"
            className={`${!isShared && !sidebarCollapsed ? 'lg:hidden ' : ''}flex shrink-0 items-center rounded-xl py-0.5 pr-0.5 whitespace-nowrap transition hover:opacity-95 @[660px]/topbar:pr-1`}
          >
            <MizWorkLogo
              size="sm"
              showWordmark
              wordmarkClassName="hidden @[660px]/topbar:inline-block"
            />
          </button>

          <span
            className={`${!isShared && !sidebarCollapsed ? 'lg:hidden ' : ''}hidden h-5 w-px shrink-0 bg-slate-200 @[420px]/topbar:block dark:bg-slate-800`}
            aria-hidden="true"
          />

          <div className="min-w-0 flex-1 overflow-hidden">
            <div className="flex items-center gap-1 text-[11px] font-medium text-slate-400">
              <span className="font-display shrink-0 font-bold text-indigo-600 @[660px]/topbar:hidden dark:text-indigo-400">
                MizWork
              </span>
              <span className="shrink-0 @[660px]/topbar:hidden" aria-hidden="true">
                ·
              </span>
              <span className="truncate">{activeWorkspace?.name ?? 'Workspace'}</span>
            </div>
            <div className="flex min-w-0 items-center gap-1">
              <h1 className="font-display min-w-0 truncate text-xs font-bold text-slate-900 @[480px]/topbar:text-sm @[768px]/topbar:text-base dark:text-white">
                {activeProject?.name ?? 'Select a Project'}
              </h1>
              {activeProject && !isShared && (
                <button
                  type="button"
                  onClick={onEditActiveProject}
                  title="Edit project details"
                  aria-label="Edit active project details"
                  className="hidden shrink-0 rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 @[640px]/topbar:inline-flex dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {activeProject && perms.showProgressStats && projectStats.total > 0 && (
            <div className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap @[1320px]/topbar:flex">
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {n(projectStats.done)}/{n(projectStats.total)}{' '}
                {language === 'bn' ? 'সম্পন্ন' : 'done'} · {n(projectStats.pct)}%
              </span>
              {projectStats.overdue > 0 && (
                <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-600 dark:bg-rose-950/60 dark:text-rose-300">
                  {n(projectStats.overdue)} {language === 'bn' ? 'মেয়াদোত্তীর্ণ' : 'overdue'}
                </span>
              )}
            </div>
          )}

          {!isShared && (
            <button
              type="button"
              onClick={onOpenStorageSettings}
              title={
                !isOnline
                  ? language === 'bn'
                    ? 'অফলাইন মোড — সব কাজ লোকালি সেভ হচ্ছে, ইন্টারনেট এলে অটো-সিঙ্ক হবে'
                    : 'Offline mode — all changes save locally and auto-sync when online'
                  : `Storage: ${PROVIDER_LABELS[storageProvider]} — click to configure BYOD cloud sync`
              }
              className={`hidden shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap transition @[980px]/topbar:inline-flex ${
                !isOnline
                  ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300'
                  : storageProvider === 'local'
                  ? 'border-slate-200 bg-slate-50 text-emerald-700 hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-emerald-400 dark:hover:border-indigo-500/70 dark:hover:bg-slate-700/80 dark:hover:text-indigo-300'
                  : syncStatus === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/75'
                  : syncStatus === 'syncing'
                  ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300'
                  : 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-900/75'
              }`}
            >
              {!isOnline ? (
                <>
                  <WifiOff className="h-3 w-3" />
                  <span>
                    {pendingOfflineCount > 0
                      ? language === 'bn'
                        ? `অফলাইন · ${n(pendingOfflineCount)}টি বাকি`
                        : `Offline · ${pendingOfflineCount} pending`
                      : language === 'bn'
                      ? 'অফলাইন · লোকাল'
                      : 'Offline · Local'}
                  </span>
                </>
              ) : storageProvider === 'local' ? (
                <>
                  <HardDrive className="h-3 w-3" />
                  <span className="hidden @[1320px]/topbar:inline">
                    {language === 'bn' ? 'লোকাল ·' : 'Local ·'}
                  </span>
                  <CheckCheck className="h-3 w-3" />
                </>
              ) : syncStatus === 'syncing' ? (
                <>
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  <span>{language === 'bn' ? 'সিঙ্ক হচ্ছে...' : 'Syncing...'}</span>
                </>
              ) : syncStatus === 'error' ? (
                <>
                  <AlertTriangle className="h-3 w-3" />
                  <span>{language === 'bn' ? 'সিঙ্ক ত্রুটি' : 'Sync Error'}</span>
                </>
              ) : (
                <>
                  <Cloud className="h-3 w-3" />
                  <span>
                    {language === 'bn'
                      ? storageProvider === 'firebase'
                        ? 'ফায়ারবেস RTDB'
                        : storageProvider === 'supabase'
                        ? 'সুপাবেস'
                        : storageProvider === 'gdrive'
                        ? 'গুগল ড্রাইভ'
                        : 'কাস্টম API'
                      : PROVIDER_LABELS[storageProvider]}
                  </span>
                </>
              )}
            </button>
          )}
        </div>

        {/* Center: Search & Filters (Desktop) */}
        {perms.showSearchAndFilters && (
          <div className="hidden shrink-0 items-center gap-1.5 @[1060px]/topbar:flex">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={language === 'bn' ? 'কার্ড খুঁজুন ( / )...' : 'Search cards ( / )...'}
              className="w-32 rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-7 pl-8 text-xs text-slate-800 outline-none transition focus:w-44 focus:border-indigo-500 focus:bg-white @[1220px]/topbar:w-36 @[1380px]/topbar:w-44 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-indigo-400 dark:focus:bg-slate-900"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <select
            value={statusFilter}
            aria-label="Filter by status"
            onChange={(e) => setStatusFilter(e.target.value as TaskStatus | 'all')}
            className="rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:focus:border-indigo-400"
          >
            <option value="all">{t('allStatus')}</option>
            <option value="todo">{STATUS_LABELS_I18N[language].todo}</option>
            <option value="in_progress">{STATUS_LABELS_I18N[language].in_progress}</option>
            <option value="review">{STATUS_LABELS_I18N[language].review}</option>
            <option value="done">{STATUS_LABELS_I18N[language].done}</option>
          </select>

          <select
            value={priorityFilter}
            aria-label="Filter by priority"
            onChange={(e) => setPriorityFilter(e.target.value as PriorityFilter)}
            className="hidden rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 @[1380px]/topbar:block dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:focus:border-indigo-400"
          >
            <option value="all">{t('allPriority')}</option>
            <option value="urgent">{PRIORITY_LABELS_I18N[language].urgent}</option>
            <option value="high">{PRIORITY_LABELS_I18N[language].high}</option>
            <option value="medium">{PRIORITY_LABELS_I18N[language].medium}</option>
            <option value="low">{PRIORITY_LABELS_I18N[language].low}</option>
          </select>

          <select
            value={cardTypeFilter}
            aria-label="Filter by card type"
            onChange={(e) => setCardTypeFilter(e.target.value as CardTypeFilter)}
            className="hidden rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 @[1380px]/topbar:block dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:focus:border-indigo-400"
          >
            <option value="all">{t('allTypes')}</option>
            {CARD_TEMPLATE_LIST.map((tpl) => (
              <option key={tpl.type} value={tpl.type}>
                {CARD_TYPE_LABELS_I18N[language][tpl.type]}
              </option>
            ))}
          </select>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={clearFilters}
              className="rounded-lg px-2 py-1 text-[11px] font-semibold text-indigo-600 transition hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/60"
            >
              {language === 'bn' ? 'মুছুন' : 'Clear'}
            </button>
          )}
          </div>
        )}

        {/* Right: Undo/Redo + Share + Commands + View Switcher + Transfer Menu + Fullscreen + Theme */}
        <div className="flex shrink-0 items-center gap-0.5 @[480px]/topbar:gap-1 @[1260px]/topbar:gap-1.5">
          {/* Undo / Redo (Wide header; also in collapsible drawer on compact/mobile) */}
          {canUndoRedo && (
            <div className="hidden items-center @[780px]/topbar:flex">
              <button
                type="button"
                onClick={() => undo()}
                disabled={!canUndo}
                title="Undo (Ctrl+Z)"
                aria-label="Undo"
                className="rounded-xl p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-35 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <Undo2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => redo()}
                disabled={!canRedo}
                title="Redo (Ctrl+Shift+Z)"
                aria-label="Redo"
                className="rounded-xl p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-35 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <Redo2 className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Compact / Mobile Search & Filter Toggle */}
          {perms.showSearchAndFilters && (
            <button
              ref={filterToggleRef}
              type="button"
              onClick={() => setMobileFiltersOpen((v) => !v)}
              title="Search & Filter"
              aria-label="Toggle search and filters"
              className={`relative rounded-xl p-1.5 transition @[540px]/topbar:p-2 @[1060px]/topbar:hidden ${
                mobileFiltersOpen || hasActiveFilter
                  ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300'
                  : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
              {hasActiveFilter && (
                <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-indigo-600" />
              )}
            </button>
          )}

          {/* View Switcher (Icon-only <540px -> Stacked Icon+Label 540..1259px -> Horizontal >=1260px) */}
          {perms.allowedViews === 'both' && (
            <div className="flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => setViewMode('diagram')}
                title={t('diagram')}
                aria-label={t('diagram')}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-lg px-1.5 py-1.5 text-[10px] leading-none font-semibold transition @[540px]/topbar:px-2 @[540px]/topbar:py-1 @[1260px]/topbar:flex-row @[1260px]/topbar:gap-1.5 @[1260px]/topbar:px-2.5 @[1260px]/topbar:py-1.5 @[1260px]/topbar:text-xs ${
                  viewMode === 'diagram'
                    ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Network className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden whitespace-nowrap @[540px]/topbar:inline">
                  {t('diagram')}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('board')}
                title={t('board')}
                aria-label={t('board')}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-lg px-1.5 py-1.5 text-[10px] leading-none font-semibold transition @[540px]/topbar:px-2 @[540px]/topbar:py-1 @[1260px]/topbar:flex-row @[1260px]/topbar:gap-1.5 @[1260px]/topbar:px-2.5 @[1260px]/topbar:py-1.5 @[1260px]/topbar:text-xs ${
                  viewMode === 'board'
                    ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Kanban className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden whitespace-nowrap @[540px]/topbar:inline">
                  {t('board')}
                </span>
              </button>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImport}
            className="hidden"
          />

          {/* Protected Reference Badge (when owner-locked project is kept in local/cloud workspace) */}
          {!isShared && activeProject?.lockedReadOnly && (
            <span
              title={activeProject.lockedOriginLabel || 'Protected read-only reference'}
              className="hidden items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-700 @[860px]/topbar:inline-flex dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300"
            >
              <Lock className="h-3 w-3" />
              <span>{t('protectedBadge')}</span>
            </span>
          )}

          {/* Account / Cloud Login & Device Approval Button */}
          {!isShared && (
            <button
              type="button"
              onClick={onOpenAccountLogin}
              title={
                sessionReauthRequired
                  ? 'Session expired — click to re-authenticate'
                  : storageProvider === 'local'
                  ? 'Login with Cloud Storage or Another Device'
                  : `Signed in (${PROVIDER_LABELS[storageProvider]}) — Approve another device or manage login`
              }
              aria-label={
                sessionReauthRequired
                  ? language === 'bn'
                    ? 'রিলগইন'
                    : 'Re-login'
                  : storageProvider !== 'local'
                  ? language === 'bn'
                    ? 'অ্যাকাউন্ট'
                    : 'Account'
                  : language === 'bn'
                  ? 'লগইন'
                  : 'Login'
              }
              className={`flex flex-col items-center justify-center gap-0.5 rounded-xl border px-1.5 py-1.5 text-[10px] leading-none font-semibold transition @[540px]/topbar:px-2 @[540px]/topbar:py-1 @[1260px]/topbar:flex-row @[1260px]/topbar:gap-1.5 @[1260px]/topbar:px-2.5 @[1260px]/topbar:py-1.5 @[1260px]/topbar:text-xs ${
                sessionReauthRequired
                  ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  : storageProvider !== 'local'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-indigo-500/70 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300'
              }`}
            >
              {sessionReauthRequired ? (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              ) : storageProvider !== 'local' ? (
                <UserCheck className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <LogIn className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="hidden whitespace-nowrap @[540px]/topbar:inline">
                {sessionReauthRequired
                  ? language === 'bn'
                    ? 'রিলগইন'
                    : 'Re-login'
                  : storageProvider !== 'local'
                  ? language === 'bn'
                    ? 'অ্যাকাউন্ট'
                    : 'Account'
                  : language === 'bn'
                  ? 'লগইন'
                  : 'Login'}
              </span>
            </button>
          )}

          {/* Share Project Link Button */}
          {!isShared && activeProject && !activeProject.lockedReadOnly && (
            <button
              type="button"
              onClick={onOpenShare}
              title="Share Project Link & Permissions"
              aria-label="Share project link"
              className="flex flex-col items-center justify-center gap-0.5 rounded-xl bg-indigo-600 px-1.5 py-1.5 text-[10px] leading-none font-semibold text-white shadow-xs transition hover:bg-indigo-700 @[540px]/topbar:px-2 @[540px]/topbar:py-1 @[1260px]/topbar:flex-row @[1260px]/topbar:gap-1.5 @[1260px]/topbar:px-2.5 @[1260px]/topbar:py-1.5 @[1260px]/topbar:text-xs dark:hover:bg-indigo-500"
            >
              <Share2 className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden whitespace-nowrap @[540px]/topbar:inline">{t('share')}</span>
            </button>
          )}

          {/* PWA Install App Pill (when browser install prompt is available or iOS Safari) */}
          {!isShared && showInstallAction && onInstallApp && (
            <button
              type="button"
              onClick={onInstallApp}
              title="Install MizWork App"
              aria-label="Install MizWork App"
              className="flex items-center justify-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 p-1.5 text-[11px] font-semibold text-indigo-600 transition hover:bg-indigo-100 @[540px]/topbar:px-2 @[540px]/topbar:py-1.5 dark:border-indigo-800/80 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
            >
              <Smartphone className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden whitespace-nowrap @[1360px]/topbar:inline">
                {language === 'bn' ? 'ইনস্টল' : 'Install'}
              </span>
            </button>
          )}

          {/* Command Palette Pill */}
          <button
            type="button"
            onClick={onOpenCommandPalette}
            title="Command Palette (Ctrl+K)"
            aria-label="Open command palette"
            className="hidden items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-500 transition hover:border-indigo-300 hover:text-indigo-600 @[1260px]/topbar:flex dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-indigo-500/70 dark:hover:bg-slate-700/80 dark:hover:text-indigo-300"
          >
            <Command className="h-3 w-3" />
            <span>K</span>
          </button>

          {/* Unified Import / Export Menu */}
          {showTransferMenu && (
            <div ref={transferMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setTransferMenuOpen((v) => !v)}
                title={isShared ? 'Download Project' : 'Import or Export Workflow'}
                aria-label="Import or export project"
                className="flex items-center gap-0.5 rounded-xl p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 @[540px]/topbar:p-2 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <Download className="h-4 w-4 shrink-0" />
                <ChevronDown className="hidden h-3 w-3 @[820px]/topbar:block" />
              </button>

              {transferMenuOpen && (
                <div
                  data-dismissible-popup="true"
                  className="absolute right-0 z-50 mt-2 w-52 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-800 dark:bg-slate-900"
                >
                  {perms.allowDownloadJson && (
                    <button
                      type="button"
                      onClick={handleExportJson}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <FileJson className="h-4 w-4 text-indigo-500" />
                      {language === 'bn' ? 'প্রজেক্ট JSON এক্সপোর্ট' : 'Export Project JSON'}
                    </button>
                  )}
                  {perms.allowDownloadImage && (
                    <>
                      <button
                        type="button"
                        onClick={handleExportSvg}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <FileCode2 className="h-4 w-4 text-emerald-500" />
                        {language === 'bn' ? 'ডায়াগ্রাম SVG এক্সপোর্ট' : 'Export Diagram SVG'}
                      </button>
                      <button
                        type="button"
                        onClick={handleExportPng}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <ImageIcon className="h-4 w-4 text-sky-500" />
                        {language === 'bn' ? 'ডায়াগ্রাম PNG এক্সপোর্ট' : 'Export Diagram PNG'}
                      </button>
                    </>
                  )}

                  {!isShared && (
                    <>
                      {(perms.allowDownloadJson || perms.allowDownloadImage) && (
                        <div className="my-1 h-px bg-slate-100 dark:bg-slate-800" />
                      )}
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Upload className="h-4 w-4 text-amber-500" />
                        {language === 'bn' ? 'প্রজেক্ট JSON ইমপোর্ট' : 'Import Project JSON'}
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onToggleFullscreen}
            title={isFullscreen ? 'Exit Fullscreen (F)' : 'Enter Fullscreen (F)'}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            className="hidden rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 @[820px]/topbar:flex dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            {isFullscreen ? (
              <Minimize className="h-4 w-4 text-indigo-500" />
            ) : (
              <Maximize className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenShortcuts}
            title="Keyboard Shortcuts (?)"
            aria-label="Show keyboard shortcuts"
            className="hidden rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 @[880px]/topbar:flex dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <Keyboard className="h-4 w-4" />
          </button>

          {(!isShared || perms.languageMode === 'user') && (
            <button
              type="button"
              onClick={toggleLanguage}
              title={t('languageSwitchHint')}
              aria-label={t('languageSwitchHint')}
              className="inline-flex flex-col items-center justify-center gap-0.5 rounded-xl border border-slate-200 bg-slate-50 px-1.5 py-1.5 text-[10px] leading-none font-bold text-slate-600 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 @[540px]/topbar:px-2 @[540px]/topbar:py-1 @[1260px]/topbar:flex-row @[1260px]/topbar:gap-1 @[1260px]/topbar:px-2 @[1260px]/topbar:py-1.5 @[1260px]/topbar:text-[11px] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-indigo-500/70 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300"
            >
              <Languages className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
              <span className="hidden whitespace-nowrap @[540px]/topbar:inline">
                {language === 'bn' ? 'বাংলা' : 'EN'}
              </span>
            </button>
          )}

          {perms.themeMode === 'user' && (
            <button
              type="button"
              onClick={toggleDarkMode}
              title={darkMode ? 'Switch to Light Mode (T)' : 'Switch to Dark Mode (T)'}
              aria-label={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="rounded-xl p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 @[540px]/topbar:p-2 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              {darkMode ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
            </button>
          )}
        </div>
      </header>

      {/* Shared Link Status & Permissions Banner */}
      {isShared && sharedSession && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-indigo-100 bg-indigo-50/75 px-3 py-1.5 text-xs dark:border-indigo-900/50 dark:bg-indigo-950/35 sm:px-4">
          <div className="flex flex-wrap items-center gap-1.5 text-slate-700 dark:text-slate-200">
            {sharedSession.mode === 'live' && sharedSession.livePointer && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                <Radio className="h-2.5 w-2.5 animate-pulse" />
                Live · {PROVIDER_LABELS[sharedSession.livePointer.p]}
              </span>
            )}
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white">
              {perms.allowEditCards ? (
                <Shield className="h-2.5 w-2.5" />
              ) : (
                <Eye className="h-2.5 w-2.5" />
              )}
              {SHARE_ROLE_LABELS[perms.role]}
            </span>
            {sharedSession.meta.shareLabel && (
              <span className="font-semibold text-slate-800 dark:text-white">
                {sharedSession.meta.shareLabel}
              </span>
            )}
            <span className="hidden rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 sm:inline dark:bg-slate-900/70 dark:text-slate-300">
              {sharedSession.mode === 'live' && sharedSession.liveSupportsWriteBack && perms.allowLiveWriteBack
                ? 'Live Edits Sync'
                : perms.allowEditCards
                ? 'Sandbox Edits ON'
                : perms.allowInteractiveCheck
                ? 'Checklists & Status ON'
                : 'Read-Only'}
            </span>
            {sharedSession.mode === 'live' && sharedSession.liveSyncState === 'syncing' && (
              <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                Saving...
              </span>
            )}
            {sharedSession.mode === 'live' && sharedSession.liveSyncState === 'error' && (
              <span
                title={sharedSession.liveSyncError}
                className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-900/50 dark:text-rose-200"
              >
                Sync Failed
              </span>
            )}
            <span className="hidden rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 sm:inline dark:bg-slate-900/70 dark:text-slate-300">
              {perms.allowDragAndDrop ? 'Drag ON' : 'Drag Locked'}
            </span>
            {perms.allowExpandedCards && (
              <span className="hidden rounded-md bg-indigo-100/80 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 sm:inline dark:bg-indigo-900/50 dark:text-indigo-200">
                {language === 'bn' ? 'বিস্তারিত কার্ড চালু' : 'Full Cards ON'}
              </span>
            )}
            {perms.themeMode !== 'user' && (
              <span className="hidden rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 md:inline dark:bg-slate-900/70 dark:text-slate-300">
                {perms.themeMode === 'dark' ? 'Dark Locked' : 'Light Locked'}
              </span>
            )}
            {sharedSession.meta.expiresAt && (
              <span className="hidden rounded-md bg-amber-100/80 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 md:inline dark:bg-amber-900/50 dark:text-amber-200">
                Expires {sharedSession.meta.expiresAt.slice(0, 10)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {sharedSession.mode === 'live' && onRefreshLiveShare && (
              <button
                type="button"
                onClick={onRefreshLiveShare}
                title="Refresh live project and permissions"
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950/60"
              >
                <RefreshCw className="h-3 w-3" />
                <span className="hidden sm:inline">Refresh</span>
              </button>
            )}
            {perms.allowImportCopy && (
              <button
                type="button"
                onClick={onSaveSharedCopy}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-emerald-700 dark:hover:bg-emerald-500"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                <span>
                  {perms.importMode === 'readonly_copy'
                    ? t('saveProtectedBtn')
                    : t('saveCopyBtn')}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={onExitSharedView}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{language === 'bn' ? 'শেয়ার ভিউ থেকে বের হন' : 'Exit Shared View'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Mobile / Compact Single-Line Search & Filter Bar */}
      {perms.showSearchAndFilters && mobileFiltersOpen && (
        <div
          ref={filterBarRef}
          className="border-t border-slate-200/80 bg-slate-50/85 px-2 py-1.5 @[540px]/topbar:px-3 @[768px]/topbar:px-4 @[1060px]/topbar:hidden dark:border-slate-800 dark:bg-slate-900/95"
        >
          <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {/* Compact Search Input */}
            <div className="relative w-36 shrink-0 @[480px]/topbar:w-44 @[768px]/topbar:w-52">
              <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={language === 'bn' ? 'কার্ড খুঁজুন...' : 'Search cards...'}
                className="h-7 w-full rounded-lg border border-slate-200/90 bg-white pr-6 pl-7 text-[11px] text-slate-800 shadow-2xs outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 dark:border-slate-700/80 dark:bg-slate-800/90 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:ring-indigo-400/20"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-slate-400 transition hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* Compact Filter Selects */}
            <select
              value={statusFilter}
              aria-label="Mobile status filter"
              onChange={(e) => setStatusFilter(e.target.value as TaskStatus | 'all')}
              className={`h-7 shrink-0 rounded-lg border px-2 text-[11px] font-medium outline-none transition ${
                statusFilter !== 'all'
                  ? 'border-indigo-300 bg-indigo-50/90 text-indigo-700 dark:border-indigo-500/60 dark:bg-indigo-950/60 dark:text-indigo-300'
                  : 'border-slate-200/90 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700/80 dark:bg-slate-800/90 dark:text-slate-200 dark:hover:border-slate-600'
              }`}
            >
              <option value="all">{t('allStatus')}</option>
              <option value="todo">{STATUS_LABELS_I18N[language].todo}</option>
              <option value="in_progress">{STATUS_LABELS_I18N[language].in_progress}</option>
              <option value="review">{STATUS_LABELS_I18N[language].review}</option>
              <option value="done">{STATUS_LABELS_I18N[language].done}</option>
            </select>

            <select
              value={priorityFilter}
              aria-label="Mobile priority filter"
              onChange={(e) => setPriorityFilter(e.target.value as PriorityFilter)}
              className={`h-7 shrink-0 rounded-lg border px-2 text-[11px] font-medium outline-none transition ${
                priorityFilter !== 'all'
                  ? 'border-indigo-300 bg-indigo-50/90 text-indigo-700 dark:border-indigo-500/60 dark:bg-indigo-950/60 dark:text-indigo-300'
                  : 'border-slate-200/90 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700/80 dark:bg-slate-800/90 dark:text-slate-200 dark:hover:border-slate-600'
              }`}
            >
              <option value="all">{t('allPriority')}</option>
              <option value="urgent">{PRIORITY_LABELS_I18N[language].urgent}</option>
              <option value="high">{PRIORITY_LABELS_I18N[language].high}</option>
              <option value="medium">{PRIORITY_LABELS_I18N[language].medium}</option>
              <option value="low">{PRIORITY_LABELS_I18N[language].low}</option>
            </select>

            <select
              value={cardTypeFilter}
              aria-label="Mobile card type filter"
              onChange={(e) => setCardTypeFilter(e.target.value as CardTypeFilter)}
              className={`h-7 shrink-0 rounded-lg border px-2 text-[11px] font-medium outline-none transition ${
                cardTypeFilter !== 'all'
                  ? 'border-indigo-300 bg-indigo-50/90 text-indigo-700 dark:border-indigo-500/60 dark:bg-indigo-950/60 dark:text-indigo-300'
                  : 'border-slate-200/90 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700/80 dark:bg-slate-800/90 dark:text-slate-200 dark:hover:border-slate-600'
              }`}
            >
              <option value="all">{t('allTypes')}</option>
              {CARD_TEMPLATE_LIST.map((tpl) => (
                <option key={tpl.type} value={tpl.type}>
                  {CARD_TYPE_LABELS_I18N[language][tpl.type]}
                </option>
              ))}
            </select>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={clearFilters}
                title={language === 'bn' ? 'সব ফিল্টার রিসেট করুন' : 'Reset all filters'}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 text-[11px] font-semibold whitespace-nowrap text-indigo-600 transition hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/70"
              >
                <X className="h-3 w-3" />
                <span>{language === 'bn' ? 'রিসেট' : 'Reset'}</span>
              </button>
            )}

            {/* Compact Quick Actions (only showing controls hidden from the top bar) */}
            <div className="ml-auto flex shrink-0 items-center gap-1 pl-1">
              <span
                className="mr-0.5 h-4 w-px shrink-0 bg-slate-200 dark:bg-slate-700/80"
                aria-hidden="true"
              />
              {canUndoRedo && (
                <>
                  <button
                    type="button"
                    onClick={() => undo()}
                    disabled={!canUndo}
                    title="Undo (Ctrl+Z)"
                    aria-label="Undo"
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200/90 bg-white text-slate-600 transition hover:border-indigo-300 hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-35 @[780px]/topbar:hidden dark:border-slate-700/80 dark:bg-slate-800/90 dark:text-slate-300 dark:hover:border-indigo-500/70 dark:hover:text-indigo-300"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => redo()}
                    disabled={!canRedo}
                    title="Redo (Ctrl+Shift+Z)"
                    aria-label="Redo"
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200/90 bg-white text-slate-600 transition hover:border-indigo-300 hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-35 @[780px]/topbar:hidden dark:border-slate-700/80 dark:bg-slate-800/90 dark:text-slate-300 dark:hover:border-indigo-500/70 dark:hover:text-indigo-300"
                  >
                    <Redo2 className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileFiltersOpen(false);
                  onOpenCommandPalette();
                }}
                title="Command Palette (Ctrl+K)"
                aria-label="Open command palette"
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-slate-200/90 bg-white px-2 text-[11px] font-semibold whitespace-nowrap text-slate-600 transition hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700/80 dark:bg-slate-800/90 dark:text-slate-300 dark:hover:border-indigo-500/70 dark:hover:text-indigo-300"
              >
                <Command className="h-3 w-3" />
                <span>K</span>
              </button>
              <button
                type="button"
                onClick={onToggleFullscreen}
                title={isFullscreen ? 'Exit Fullscreen (F)' : 'Enter Fullscreen (F)'}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200/90 bg-white text-slate-600 transition hover:border-indigo-300 hover:text-indigo-600 @[820px]/topbar:hidden dark:border-slate-700/80 dark:bg-slate-800/90 dark:text-slate-300 dark:hover:border-indigo-500/70 dark:hover:text-indigo-300"
              >
                {isFullscreen ? (
                  <Minimize className="h-3.5 w-3.5 text-indigo-500" />
                ) : (
                  <Maximize className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
