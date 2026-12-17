import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type RefObject,
} from 'react';
import {
  CheckCheck,
  ChevronDown,
  Command,
  Download,
  FileCode2,
  FileJson,
  Image as ImageIcon,
  Kanban,
  Keyboard,
  Maximize,
  Menu,
  Minimize,
  Moon,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Redo2,
  Search,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { useWorkflowStore } from '../store/useWorkflowStore';
import { MizWorkLogo } from './MizWorkLogo';
import type { CardTypeFilter, PriorityFilter, TaskStatus } from '../types/workflow';
import {
  downloadProjectPng,
  downloadProjectSvg,
  slugifyFilename,
} from '../utils/exportDiagram';
import { isOverdue } from '../utils/projectValidation';

interface TopBarProps {
  onToggleSidebar: () => void;
  onEditActiveProject: () => void;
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

  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [transferMenuOpen, setTransferMenuOpen] = useState(false);

  const workspaces = useWorkflowStore((s) => s.workspaces);
  const projects = useWorkflowStore((s) => s.projects);
  const activeWorkspaceId = useWorkflowStore((s) => s.activeWorkspaceId);
  const activeProjectId = useWorkflowStore((s) => s.activeProjectId);
  const sidebarCollapsed = useWorkflowStore((s) => s.sidebarCollapsed);
  const toggleSidebarCollapsed = useWorkflowStore((s) => s.toggleSidebarCollapsed);
  const viewMode = useWorkflowStore((s) => s.viewMode);
  const setViewMode = useWorkflowStore((s) => s.setViewMode);
  const darkMode = useWorkflowStore((s) => s.darkMode);
  const toggleDarkMode = useWorkflowStore((s) => s.toggleDarkMode);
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
    const overdue = activeProject.nodes.filter((n) =>
      isOverdue(n.data.dueDate, n.data.status)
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
    <div className="shrink-0 border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <header className="flex h-14 items-center justify-between gap-1.5 px-2.5 sm:gap-2 sm:px-4">
        {/* Left: Sidebar Toggle + Brand + Breadcrumb + Progress */}
        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label="Toggle workspaces menu"
            className="rounded-xl p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Menu className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            title={sidebarCollapsed ? 'Show Sidebar (Ctrl+B)' : 'Hide Sidebar (Ctrl+B)'}
            aria-label={sidebarCollapsed ? 'Show sidebar' : 'Hide sidebar'}
            className="hidden rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 lg:flex dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4.5 w-4.5 text-indigo-500" />
            ) : (
              <PanelLeftClose className="h-4.5 w-4.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('flowgrid:fit-view'))}
            title="MizWork — Fit Diagram View"
            aria-label="MizWork logo — fit diagram view"
            className="flex shrink-0 items-center rounded-xl py-0.5 pr-1 whitespace-nowrap transition hover:opacity-95"
          >
            <MizWorkLogo size="sm" showWordmark wordmarkClassName="hidden sm:inline-block" />
          </button>

          <span className="h-5 w-px shrink-0 bg-slate-200 dark:bg-slate-800" aria-hidden="true" />

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 text-[11px] font-medium text-slate-400">
              <span className="font-display shrink-0 font-bold text-indigo-600 sm:hidden dark:text-indigo-400">
                MizWork
              </span>
              <span className="shrink-0 sm:hidden" aria-hidden="true">
                ·
              </span>
              <span className="truncate">{activeWorkspace?.name ?? 'Workspace'}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <h1 className="font-display truncate text-sm font-bold text-slate-900 sm:text-base dark:text-white">
                {activeProject?.name ?? 'Select a Project'}
              </h1>
              {activeProject && (
                <button
                  type="button"
                  onClick={onEditActiveProject}
                  title="Edit project details"
                  aria-label="Edit active project details"
                  className="hidden shrink-0 rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 sm:inline-flex dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {activeProject && projectStats.total > 0 && (
            <div className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap 2xl:flex">
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {projectStats.done}/{projectStats.total} done · {projectStats.pct}%
              </span>
              {projectStats.overdue > 0 && (
                <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-600 dark:bg-rose-950/60 dark:text-rose-300">
                  {projectStats.overdue} overdue
                </span>
              )}
            </div>
          )}

          <span
            title="Changes auto-saved locally"
            className="hidden shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-medium text-emerald-600 2xl:flex dark:text-emerald-400"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            Saved
          </span>
        </div>

        {/* Center: Search & Filters (Desktop) */}
        <div className="hidden shrink-0 items-center gap-1.5 md:flex">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search cards ( / )..."
              className="w-32 rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-7 pl-8 text-xs text-slate-800 outline-none transition focus:w-44 focus:border-indigo-500 focus:bg-white lg:w-36 2xl:w-44 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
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
            className="rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="all">All Status</option>
            <option value="todo">To Do</option>
            <option value="in_progress">In Progress</option>
            <option value="review">In Review</option>
            <option value="done">Done</option>
          </select>

          <select
            value={priorityFilter}
            aria-label="Filter by priority"
            onChange={(e) => setPriorityFilter(e.target.value as PriorityFilter)}
            className="hidden rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 2xl:block dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="all">All Priority</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>

          <select
            value={cardTypeFilter}
            aria-label="Filter by card type"
            onChange={(e) => setCardTypeFilter(e.target.value as CardTypeFilter)}
            className="hidden rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 2xl:block dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="all">All Types</option>
            <option value="task">Task</option>
            <option value="milestone">Milestone</option>
            <option value="decision">Decision</option>
            <option value="note">Note</option>
          </select>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={clearFilters}
              className="rounded-lg px-2 py-1 text-[11px] font-semibold text-indigo-600 transition hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/60"
            >
              Clear
            </button>
          )}
        </div>

        {/* Right: Undo/Redo + Commands + View Switcher + Transfer Menu + Fullscreen + Theme */}
        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          {/* Undo / Redo (Desktop/Tablet header; also in mobile drawer on phones) */}
          <div className="hidden items-center sm:flex">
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

          {/* Mobile Search & Filter Toggle */}
          <button
            type="button"
            onClick={() => setMobileFiltersOpen((v) => !v)}
            title="Search & Filter"
            aria-label="Toggle search and filters"
            className={`relative rounded-xl p-2 transition md:hidden ${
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

          {/* View Switcher */}
          <div className="flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => setViewMode('diagram')}
              className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold transition sm:px-2.5 ${
                viewMode === 'diagram'
                  ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              <Network className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Diagram</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('board')}
              className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold transition sm:px-2.5 ${
                viewMode === 'board'
                  ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              <Kanban className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Board</span>
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImport}
            className="hidden"
          />

          {/* PWA Install App Pill (when browser install prompt is available or iOS Safari) */}
          {showInstallAction && onInstallApp && (
            <button
              type="button"
              onClick={onInstallApp}
              title="Install MizWork App"
              aria-label="Install MizWork App"
              className="flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2 py-1.5 text-[11px] font-semibold text-indigo-600 transition hover:bg-indigo-100 dark:border-indigo-800/80 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span className="hidden 2xl:inline">Install</span>
            </button>
          )}

          {/* Command Palette Pill */}
          <button
            type="button"
            onClick={onOpenCommandPalette}
            title="Command Palette (Ctrl+K)"
            aria-label="Open command palette"
            className="hidden items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-500 transition hover:border-indigo-300 hover:text-indigo-600 lg:flex dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
          >
            <Command className="h-3 w-3" />
            <span>K</span>
          </button>

          {/* Unified Import / Export Menu */}
          <div ref={transferMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setTransferMenuOpen((v) => !v)}
              title="Import or Export Workflow"
              aria-label="Import or export project"
              className="flex items-center gap-1 rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <Download className="h-4 w-4" />
              <ChevronDown className="hidden h-3 w-3 sm:block" />
            </button>

            {transferMenuOpen && (
              <div
                data-dismissible-popup="true"
                className="absolute right-0 z-50 mt-2 w-52 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-800 dark:bg-slate-900"
              >
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <FileJson className="h-4 w-4 text-indigo-500" />
                  Export Project JSON
                </button>
                <button
                  type="button"
                  onClick={handleExportSvg}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <FileCode2 className="h-4 w-4 text-emerald-500" />
                  Export Diagram SVG
                </button>
                <button
                  type="button"
                  onClick={handleExportPng}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <ImageIcon className="h-4 w-4 text-sky-500" />
                  Export Diagram PNG
                </button>

                <div className="my-1 h-px bg-slate-100 dark:bg-slate-800" />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Upload className="h-4 w-4 text-amber-500" />
                  Import Project JSON
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleFullscreen}
            title={isFullscreen ? 'Exit Fullscreen (F)' : 'Enter Fullscreen (F)'}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            className="hidden rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 sm:flex dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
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
            className="hidden rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 sm:flex dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <Keyboard className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={toggleDarkMode}
            title={darkMode ? 'Switch to Light Mode (T)' : 'Switch to Dark Mode (T)'}
            aria-label={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            {darkMode ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Mobile Collapsible Search & Filter Bar */}
      {mobileFiltersOpen && (
        <div className="space-y-2 border-t border-slate-100 px-3 py-2.5 md:hidden dark:border-slate-800">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search cards, subtasks, tags..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-8 pl-8 text-xs text-slate-800 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <select
              value={statusFilter}
              aria-label="Mobile status filter"
              onChange={(e) => setStatusFilter(e.target.value as TaskStatus | 'all')}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-medium text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">All Status</option>
              <option value="todo">To Do</option>
              <option value="in_progress">In Progress</option>
              <option value="review">In Review</option>
              <option value="done">Done</option>
            </select>

            <select
              value={priorityFilter}
              aria-label="Mobile priority filter"
              onChange={(e) => setPriorityFilter(e.target.value as PriorityFilter)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-medium text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">All Priority</option>
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>

            <select
              value={cardTypeFilter}
              aria-label="Mobile card type filter"
              onChange={(e) => setCardTypeFilter(e.target.value as CardTypeFilter)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-medium text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">All Types</option>
              <option value="task">Task</option>
              <option value="milestone">Milestone</option>
              <option value="decision">Decision</option>
              <option value="note">Note</option>
            </select>
          </div>

          {hasActiveFilter && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={clearFilters}
                className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400"
              >
                Reset all filters
              </button>
            </div>
          )}

          {/* Mobile Quick Actions (Undo / Redo / Command Palette / Fullscreen) */}
          <div className="grid grid-cols-4 gap-1.5 border-t border-slate-100 pt-2 sm:hidden dark:border-slate-800">
            <button
              type="button"
              onClick={() => undo()}
              disabled={!canUndo}
              className="flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 py-1.5 text-[11px] font-semibold text-slate-600 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <Undo2 className="h-3.5 w-3.5" />
              <span>Undo</span>
            </button>
            <button
              type="button"
              onClick={() => redo()}
              disabled={!canRedo}
              className="flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 py-1.5 text-[11px] font-semibold text-slate-600 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <Redo2 className="h-3.5 w-3.5" />
              <span>Redo</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileFiltersOpen(false);
                onOpenCommandPalette();
              }}
              className="flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 py-1.5 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <Command className="h-3.5 w-3.5" />
              <span>Menu</span>
            </button>
            <button
              type="button"
              onClick={onToggleFullscreen}
              className="flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 py-1.5 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              {isFullscreen ? (
                <Minimize className="h-3.5 w-3.5 text-indigo-500" />
              ) : (
                <Maximize className="h-3.5 w-3.5" />
              )}
              <span>{isFullscreen ? 'Exit' : 'Full'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
