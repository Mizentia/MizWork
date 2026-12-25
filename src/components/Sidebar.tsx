import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Cloud,
  Copy,
  DownloadCloud,
  ExternalLink,
  FolderKanban,
  HardDrive,
  Languages,
  Layers,
  Link2,
  Loader2,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  Radio,
  ShieldCheck,
  Smartphone,
  Trash2,
  UploadCloud,
  WifiOff,
  X,
} from 'lucide-react';
import { useT } from '../i18n/translations';
import {
  formatProviderError,
  getStorageAdapter,
  isProviderConfigured,
} from '../storage/storageManager';
import { useSharedBookmarksStore } from '../store/useSharedBookmarksStore';
import { useStorageStore } from '../store/useStorageStore';
import { useWorkflowStore } from '../store/useWorkflowStore';
import { PROVIDER_LABELS, SHARE_ROLE_LABELS } from '../utils/shareLink';
import { WORKSPACE_ICON_MAP, type ModalState } from './CreateModal';
import { MizWorkLogo } from './MizWorkLogo';

interface ConfirmRequest {
  title: string;
  description: string;
  confirmLabel: string;
  variant?: 'danger' | 'warning';
  onConfirm: () => void;
}

interface SidebarProps {
  open: boolean;
  onClose: () => void;
  onOpenModal: (modal: ModalState) => void;
  onRequestConfirm: (req: ConfirmRequest) => void;
  onOpenStorageSettings: () => void;
  onOpenSharedBookmark: (sourceHash: string) => void;
  showInstallAction?: boolean;
  onInstallApp?: () => void;
}

export function Sidebar({
  open,
  onClose,
  onOpenModal,
  onRequestConfirm,
  onOpenStorageSettings,
  onOpenSharedBookmark,
  showInstallAction = false,
  onInstallApp,
}: SidebarProps) {
  const workspaces = useWorkflowStore((s) => s.workspaces);
  const projects = useWorkflowStore((s) => s.projects);
  const activeWorkspaceId = useWorkflowStore((s) => s.activeWorkspaceId);
  const activeProjectId = useWorkflowStore((s) => s.activeProjectId);
  const sidebarCollapsed = useWorkflowStore((s) => s.sidebarCollapsed);
  const setActiveWorkspace = useWorkflowStore((s) => s.setActiveWorkspace);
  const deleteWorkspace = useWorkflowStore((s) => s.deleteWorkspace);
  const setActiveProject = useWorkflowStore((s) => s.setActiveProject);
  const duplicateProject = useWorkflowStore((s) => s.duplicateProject);
  const deleteProject = useWorkflowStore((s) => s.deleteProject);
  const markSyncedToCloud = useWorkflowStore((s) => s.markSyncedToCloud);
  const saveCloudProjectAsLocal = useWorkflowStore((s) => s.saveCloudProjectAsLocal);
  const saveCloudWorkspaceAsLocal = useWorkflowStore((s) => s.saveCloudWorkspaceAsLocal);
  const toggleLanguage = useWorkflowStore((s) => s.toggleLanguage);
  const addToast = useWorkflowStore((s) => s.addToast);
  const storageProvider = useStorageStore((s) => s.provider);
  const isOnline = useStorageStore((s) => s.isOnline);
  const pendingOfflineCount = useStorageStore((s) => s.pendingOfflineCount);
  const getStorageConfig = useStorageStore((s) => s.getConfig);
  const setSyncState = useStorageStore((s) => s.setSyncState);
  const sharedBookmarks = useSharedBookmarksStore((s) => s.bookmarks);
  const removeSharedBookmark = useSharedBookmarksStore((s) => s.removeBookmark);
  const { language, t, n } = useT();
  const [syncingItemId, setSyncingItemId] = useState<string | null>(null);
  const [expandedTrayKey, setExpandedTrayKey] = useState<string | null>(null);
  const [trayOpenMode, setTrayOpenMode] = useState<'hover' | 'tap' | null>(null);
  const hoverLeaveTimerRef = useRef<number | null>(null);
  const autoCollapseTimerRef = useRef<number | null>(null);

  const clearTrayTimers = useCallback(() => {
    if (hoverLeaveTimerRef.current !== null) {
      window.clearTimeout(hoverLeaveTimerRef.current);
      hoverLeaveTimerRef.current = null;
    }
    if (autoCollapseTimerRef.current !== null) {
      window.clearTimeout(autoCollapseTimerRef.current);
      autoCollapseTimerRef.current = null;
    }
  }, []);

  const closeTray = useCallback(() => {
    clearTrayTimers();
    setExpandedTrayKey(null);
    setTrayOpenMode(null);
  }, [clearTrayTimers]);

  const scheduleAutoCollapse = useCallback(() => {
    if (autoCollapseTimerRef.current !== null) {
      window.clearTimeout(autoCollapseTimerRef.current);
    }
    autoCollapseTimerRef.current = window.setTimeout(() => {
      setExpandedTrayKey(null);
      setTrayOpenMode(null);
      autoCollapseTimerRef.current = null;
    }, 4500);
  }, []);

  const isHoverCapable = useCallback(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  }, []);

  const handleTrayMouseEnter = useCallback(
    (key: string) => {
      if (!isHoverCapable()) return;
      if (hoverLeaveTimerRef.current !== null) {
        window.clearTimeout(hoverLeaveTimerRef.current);
        hoverLeaveTimerRef.current = null;
      }
      if (autoCollapseTimerRef.current !== null) {
        window.clearTimeout(autoCollapseTimerRef.current);
        autoCollapseTimerRef.current = null;
      }
      setExpandedTrayKey(key);
      setTrayOpenMode('hover');
    },
    [isHoverCapable]
  );

  const handleTrayMouseLeave = useCallback(
    (key: string) => {
      if (!isHoverCapable()) return;
      if (trayOpenMode !== 'hover') return;
      if (hoverLeaveTimerRef.current !== null) {
        window.clearTimeout(hoverLeaveTimerRef.current);
      }
      hoverLeaveTimerRef.current = window.setTimeout(() => {
        setExpandedTrayKey((curr) => (curr === key ? null : curr));
        setTrayOpenMode((curr) => (curr === 'hover' ? null : curr));
        hoverLeaveTimerRef.current = null;
      }, 160);
    },
    [isHoverCapable, trayOpenMode]
  );

  const handleTrayToggleTap = useCallback(
    (key: string) => {
      clearTrayTimers();
      if (expandedTrayKey === key) {
        setExpandedTrayKey(null);
        setTrayOpenMode(null);
        return;
      }
      setExpandedTrayKey(key);
      setTrayOpenMode('tap');
      scheduleAutoCollapse();
    },
    [clearTrayTimers, expandedTrayKey, scheduleAutoCollapse]
  );

  useEffect(() => {
    if (!expandedTrayKey) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest('[data-sidebar-action-tray]')) {
        if (trayOpenMode === 'tap') {
          scheduleAutoCollapse();
        }
        return;
      }
      closeTray();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeTray();
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [expandedTrayKey, trayOpenMode, closeTray, scheduleAutoCollapse]);

  useEffect(() => clearTrayTimers, [clearTrayTimers]);

  const storageConfig = getStorageConfig();
  const isRemoteConnected = storageProvider !== 'local' && isProviderConfigured(storageConfig);

  const handleSyncWorkspaceToCloud = async (workspaceId: string) => {
    const cfg = getStorageConfig();
    const adapter = getStorageAdapter(cfg.provider);
    if (!adapter || !isProviderConfigured(cfg)) {
      onOpenStorageSettings();
      return;
    }
    const ws = workspaces.find((w) => w.id === workspaceId);
    if (!ws) return;
    const wsProjs = projects.filter((p) => p.workspaceId === workspaceId && !p.lockedReadOnly);

    setSyncingItemId(workspaceId);
    setSyncState('syncing', null);
    try {
      if (adapter.saveWorkspaces) {
        await adapter.saveWorkspaces(cfg, workspaces);
      }
      for (const proj of wsProjs) {
        await adapter.saveProject(cfg, {
          ...proj,
          workspaceMeta: {
            id: ws.id,
            name: ws.name,
            icon: ws.icon,
            color: ws.color,
            description: ws.description,
          },
        });
      }
      markSyncedToCloud(cfg.provider as Exclude<typeof cfg.provider, 'local'>, {
        workspaceIds: [workspaceId],
        projectIds: wsProjs.map((p) => p.id),
      });
      setSyncState('synced', null);
      addToast({
        message:
          language === 'bn'
            ? `"${ws.name}" ও এর ${n(wsProjs.length)}টি প্রজেক্ট ${PROVIDER_LABELS[cfg.provider]}-এ সিঙ্ক হয়েছে`
            : `Synced "${ws.name}" (${wsProjs.length} project(s)) to ${PROVIDER_LABELS[cfg.provider]}`,
        type: 'success',
      });
    } catch (err) {
      const msg = formatProviderError(err, 'Workspace sync failed.');
      setSyncState('error', msg);
      addToast({ message: msg, type: 'error' });
    } finally {
      setSyncingItemId(null);
    }
  };

  const handleSyncProjectToCloud = async (projectId: string) => {
    const cfg = getStorageConfig();
    const adapter = getStorageAdapter(cfg.provider);
    if (!adapter || !isProviderConfigured(cfg)) {
      onOpenStorageSettings();
      return;
    }
    const proj = projects.find((p) => p.id === projectId);
    if (!proj || proj.lockedReadOnly) return;
    const ws = workspaces.find((w) => w.id === proj.workspaceId);

    setSyncingItemId(projectId);
    setSyncState('syncing', null);
    try {
      if (adapter.saveWorkspaces) {
        await adapter.saveWorkspaces(cfg, workspaces);
      }
      await adapter.saveProject(cfg, {
        ...proj,
        ...(ws
          ? {
              workspaceMeta: {
                id: ws.id,
                name: ws.name,
                icon: ws.icon,
                color: ws.color,
                description: ws.description,
              },
            }
          : {}),
      });
      markSyncedToCloud(cfg.provider as Exclude<typeof cfg.provider, 'local'>, {
        workspaceIds: ws ? [ws.id] : [],
        projectIds: [proj.id],
      });
      setSyncState('synced', null);
      addToast({
        message:
          language === 'bn'
            ? `"${proj.name}" ${PROVIDER_LABELS[cfg.provider]}-এ সিঙ্ক হয়েছে`
            : `Synced "${proj.name}" to ${PROVIDER_LABELS[cfg.provider]}`,
        type: 'success',
      });
    } catch (err) {
      const msg = formatProviderError(err, 'Project sync failed.');
      setSyncState('error', msg);
      addToast({ message: msg, type: 'error' });
    } finally {
      setSyncingItemId(null);
    }
  };

  const workspaceProjects = useMemo(
    () => projects.filter((p) => p.workspaceId === activeWorkspaceId),
    [projects, activeWorkspaceId]
  );

  return (
    <>
      {/* Mobile overlay */}
      {open && (
        <div
          onClick={onClose}
          className="fixed inset-0 z-30 bg-slate-900/45 backdrop-blur-[2px] lg:hidden"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[min(304px,88vw)] shrink-0 flex-col border-r border-slate-200 bg-white transition-transform duration-200 lg:w-[280px] dark:border-slate-800 dark:bg-slate-900 ${
          open ? 'translate-x-0' : '-translate-x-full'
        } ${sidebarCollapsed ? 'lg:hidden' : 'lg:static lg:translate-x-0'}`}
      >
        {/* Brand Header */}
        <div className="flex h-14 items-center justify-between border-b border-slate-100 px-4 dark:border-slate-800">
          <MizWorkLogo size="md" showWordmark showTagline />

          <button
            type="button"
            onClick={onClose}
            aria-label="Close sidebar"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 lg:hidden dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-3.5">
          {/* Workspaces Section */}
          <div className="mb-5">
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {t('workspaces')}
              </span>
              <button
                type="button"
                onClick={() => onOpenModal({ action: 'create', entity: 'workspace' })}
                title="New Workspace"
                className="flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] font-semibold text-indigo-600 transition hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/60"
              >
                <Plus className="h-3.5 w-3.5" />
                {t('newBtn')}
              </button>
            </div>

            <div className="space-y-1">
              {workspaces.map((ws) => {
                const isActive = ws.id === activeWorkspaceId;
                const Icon =
                  WORKSPACE_ICON_MAP[ws.icon as keyof typeof WORKSPACE_ICON_MAP] ?? Layers;
                const count = projects.filter((p) => p.workspaceId === ws.id).length;
                const trayKey = `ws:${ws.id}`;
                const isTrayExpanded = expandedTrayKey === trayKey;

                return (
                  <div
                    key={ws.id}
                    className={`group relative flex items-center gap-1 rounded-xl pr-1 transition ${
                      isActive
                        ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveWorkspace(ws.id);
                        closeTray();
                      }}
                      title={ws.name}
                      className="flex min-w-0 flex-1 items-center gap-2.5 py-2 pr-1 pl-2.5 text-left text-xs font-semibold"
                    >
                      <span
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-white"
                        style={{ backgroundColor: ws.color }}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <span className="min-w-0 flex-1 truncate">{ws.name}</span>
                    </button>

                    {/* Compact single trigger button (keeps full workspace name visible) */}
                    <div
                      data-sidebar-action-tray={trayKey}
                      onMouseEnter={() => handleTrayMouseEnter(trayKey)}
                      onMouseLeave={() => handleTrayMouseLeave(trayKey)}
                      className="relative flex shrink-0 items-center"
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleTrayToggleTap(trayKey);
                        }}
                        aria-expanded={isTrayExpanded}
                        aria-label={`Actions for ${ws.name}`}
                        title="Workspace actions"
                        className={`relative flex h-7 w-7 items-center justify-center rounded-lg transition sm:h-6 sm:w-6 ${
                          isTrayExpanded
                            ? 'bg-white/90 text-indigo-600 shadow-xs ring-1 ring-indigo-200 dark:bg-slate-800 dark:text-indigo-300 dark:ring-indigo-700/70'
                            : isActive
                            ? 'text-indigo-500/80 hover:bg-white/75 hover:text-indigo-700 dark:text-indigo-300/80 dark:hover:bg-slate-800/90 dark:hover:text-indigo-200'
                            : 'text-slate-400 hover:bg-white/80 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        <MoreHorizontal className="h-3.5 w-3.5" />
                        <span
                          aria-hidden="true"
                          className={`absolute top-1 right-1 h-1.5 w-1.5 rounded-full ${
                            ws.syncOrigin === 'cloud'
                              ? 'bg-emerald-500 dark:bg-emerald-400'
                              : 'bg-slate-400/80 dark:bg-slate-500'
                          }`}
                        />
                      </button>

                      {/* Expanded single-line floating action tray */}
                      {isTrayExpanded && (
                        <div
                          onMouseEnter={() => handleTrayMouseEnter(trayKey)}
                          onMouseLeave={() => handleTrayMouseLeave(trayKey)}
                          className="absolute top-1/2 right-0 z-20 flex -translate-y-1/2 items-center gap-0.5 rounded-xl border border-slate-200/95 bg-white/95 px-1.5 py-1 whitespace-nowrap shadow-lg shadow-slate-900/10 backdrop-blur-md dark:border-slate-700/95 dark:bg-slate-900/95 dark:shadow-black/45"
                        >
                          <span
                            title={
                              ws.syncOrigin === 'cloud'
                                ? language === 'bn'
                                  ? `ক্লাউডে সিঙ্ক করা (${PROVIDER_LABELS[ws.syncProvider ?? storageProvider]})`
                                  : `Synced with ${PROVIDER_LABELS[ws.syncProvider ?? storageProvider]}`
                                : language === 'bn'
                                ? 'লোকাল স্টোরেজে সংরক্ষিত'
                                : 'Local browser only'
                            }
                            className={`inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                              ws.syncOrigin === 'cloud'
                                ? 'bg-emerald-100/85 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {ws.syncOrigin === 'cloud' ? (
                              <Cloud className="h-2.5 w-2.5" />
                            ) : (
                              <HardDrive className="h-2.5 w-2.5" />
                            )}
                            <span>{n(count)}</span>
                          </span>

                          <span
                            aria-hidden="true"
                            className="mx-0.5 h-3.5 w-px bg-slate-200 dark:bg-slate-700"
                          />

                          {ws.syncOrigin === 'cloud' ? (
                            <button
                              type="button"
                              onClick={() => {
                                const name = saveCloudWorkspaceAsLocal(ws.id);
                                if (name) {
                                  addToast({
                                    message:
                                      language === 'bn'
                                        ? `"${name}" লোকাল স্টোরেজে সেভ হয়েছে`
                                        : `Saved local copy "${name}"`,
                                    type: 'success',
                                  });
                                }
                                closeTray();
                              }}
                              title={
                                language === 'bn'
                                  ? 'লোকাল স্টোরেজে কপি রাখুন'
                                  : 'Save a local copy of this workspace'
                              }
                              className="rounded-lg p-1.5 text-slate-500 transition hover:bg-emerald-50 hover:text-emerald-600 sm:p-1 dark:text-slate-400 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-300"
                            >
                              <DownloadCloud className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                            </button>
                          ) : (
                            isRemoteConnected && (
                              <button
                                type="button"
                                disabled={syncingItemId === ws.id}
                                onClick={() => {
                                  void handleSyncWorkspaceToCloud(ws.id);
                                  closeTray();
                                }}
                                title={
                                  language === 'bn'
                                    ? `${PROVIDER_LABELS[storageProvider]}-এ সিঙ্ক করুন`
                                    : `Sync workspace to ${PROVIDER_LABELS[storageProvider]}`
                                }
                                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-indigo-50 hover:text-indigo-600 disabled:opacity-50 sm:p-1 dark:text-slate-400 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300"
                              >
                                {syncingItemId === ws.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin sm:h-3 sm:w-3" />
                                ) : (
                                  <UploadCloud className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                                )}
                              </button>
                            )
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              closeTray();
                              onOpenModal({
                                action: 'edit',
                                entity: 'workspace',
                                targetId: ws.id,
                                initialData: {
                                  name: ws.name,
                                  description: ws.description,
                                  color: ws.color,
                                  icon: ws.icon,
                                },
                              });
                            }}
                            title="Edit workspace"
                            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-indigo-50 hover:text-indigo-600 sm:p-1 dark:text-slate-400 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300"
                          >
                            <Pencil className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                          </button>

                          {workspaces.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                closeTray();
                                onRequestConfirm({
                                  title: `Delete "${ws.name}"?`,
                                  description: `This permanently deletes the workspace and all ${count} project(s) inside it.`,
                                  confirmLabel: 'Delete Workspace',
                                  variant: 'danger',
                                  onConfirm: () => {
                                    deleteWorkspace(ws.id);
                                    addToast({ message: `Deleted workspace "${ws.name}"`, type: 'info' });
                                  },
                                });
                              }}
                              title="Delete workspace"
                              className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-50 hover:text-rose-500 sm:p-1 dark:text-slate-400 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Projects Section */}
          <div>
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {t('projects')}
              </span>
              <button
                type="button"
                onClick={() => onOpenModal({ action: 'create', entity: 'project' })}
                title="New Project"
                className="flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] font-semibold text-indigo-600 transition hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/60"
              >
                <Plus className="h-3.5 w-3.5" />
                {t('addBtn')}
              </button>
            </div>

            <div className="space-y-1.5">
              {workspaceProjects.map((proj) => {
                const isActive = proj.id === activeProjectId;
                const totalCards = proj.nodes.length;
                const doneCards = proj.nodes.filter((n) => n.data.status === 'done').length;
                const pct = totalCards > 0 ? Math.round((doneCards / totalCards) * 100) : 0;
                const trayKey = `proj:${proj.id}`;
                const isTrayExpanded = expandedTrayKey === trayKey;

                return (
                  <div
                    key={proj.id}
                    className={`group relative rounded-xl transition ${
                      isActive
                        ? 'bg-indigo-50 font-semibold text-indigo-950 ring-1 ring-indigo-200/90 shadow-xs dark:bg-indigo-600 dark:text-white dark:ring-0'
                        : 'font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="relative flex items-center gap-1 pr-1 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveProject(proj.id);
                          closeTray();
                          onClose();
                        }}
                        title={proj.name}
                        className="flex min-w-0 flex-1 items-center gap-2.5 py-2 pr-1 pl-2.5 text-left"
                      >
                        <FolderKanban
                          className={`h-4 w-4 shrink-0 ${
                            isActive ? 'text-indigo-600 dark:text-white' : ''
                          }`}
                          style={isActive ? undefined : { color: proj.color }}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1">
                            <p className="min-w-0 flex-1 truncate">{proj.name}</p>
                            {proj.lockedReadOnly && (
                              <Lock
                                className={`h-3 w-3 shrink-0 ${
                                  isActive ? 'text-amber-500 dark:text-amber-300' : 'text-amber-500'
                                }`}
                              />
                            )}
                          </div>
                          <p
                            className={`truncate text-[10px] ${
                              isActive
                                ? 'text-indigo-600/80 dark:text-indigo-100'
                                : 'text-slate-400'
                            }`}
                          >
                            {n(totalCards)} {t('cardsCount')} · {n(proj.edges.length)}{' '}
                            {language === 'bn' ? 'লিংক' : 'links'}
                            {totalCards > 0 ? ` · ${n(pct)}%` : ''}
                          </p>
                        </div>
                      </button>

                      {/* Compact single trigger button (keeps full project name visible) */}
                      <div
                        data-sidebar-action-tray={trayKey}
                        onMouseEnter={() => handleTrayMouseEnter(trayKey)}
                        onMouseLeave={() => handleTrayMouseLeave(trayKey)}
                        className="relative flex shrink-0 items-center"
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleTrayToggleTap(trayKey);
                          }}
                          aria-expanded={isTrayExpanded}
                          aria-label={`Actions for ${proj.name}`}
                          title="Project actions"
                          className={`relative flex h-7 w-7 items-center justify-center rounded-lg transition sm:h-6 sm:w-6 ${
                            isTrayExpanded
                              ? 'bg-white/95 text-indigo-600 shadow-xs ring-1 ring-indigo-200 dark:bg-slate-900 dark:text-indigo-300 dark:ring-indigo-500/70'
                              : isActive
                              ? 'text-indigo-600/80 hover:bg-indigo-100 hover:text-indigo-800 dark:text-white/85 dark:hover:bg-white/20 dark:hover:text-white'
                              : 'text-slate-400 hover:bg-white/80 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                          }`}
                        >
                          <MoreHorizontal className="h-3.5 w-3.5" />
                          <span
                            aria-hidden="true"
                            className={`absolute top-1 right-1 h-1.5 w-1.5 rounded-full ${
                              proj.syncOrigin === 'cloud'
                                ? isActive
                                  ? 'bg-emerald-500 dark:bg-emerald-300'
                                  : 'bg-emerald-500 dark:bg-emerald-400'
                                : isActive
                                ? 'bg-indigo-400 dark:bg-indigo-200/80'
                                : 'bg-slate-400/80 dark:bg-slate-500'
                            }`}
                          />
                        </button>

                        {/* Expanded single-line floating action tray */}
                        {isTrayExpanded && (
                          <div
                            onMouseEnter={() => handleTrayMouseEnter(trayKey)}
                            onMouseLeave={() => handleTrayMouseLeave(trayKey)}
                            className="absolute top-1/2 right-0 z-20 flex -translate-y-1/2 items-center gap-0.5 rounded-xl border border-slate-200/95 bg-white/95 px-1.5 py-1 whitespace-nowrap shadow-lg shadow-slate-900/10 backdrop-blur-md dark:border-slate-700/95 dark:bg-slate-900/95 dark:shadow-black/45"
                          >
                            <span
                              title={
                                proj.syncOrigin === 'cloud'
                                  ? language === 'bn'
                                    ? `ক্লাউডে সিঙ্ক করা (${PROVIDER_LABELS[proj.syncProvider ?? storageProvider]})`
                                    : `Synced with ${PROVIDER_LABELS[proj.syncProvider ?? storageProvider]}`
                                  : language === 'bn'
                                  ? 'লোকাল স্টোরেজে সংরক্ষিত'
                                  : 'Local browser only'
                              }
                              className={`inline-flex shrink-0 items-center rounded-md px-1.5 py-1 ${
                                proj.syncOrigin === 'cloud'
                                  ? 'bg-emerald-100/85 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {proj.syncOrigin === 'cloud' ? (
                                <Cloud className="h-3 w-3" />
                              ) : (
                                <HardDrive className="h-3 w-3" />
                              )}
                            </span>

                            <span
                              aria-hidden="true"
                              className="mx-0.5 h-3.5 w-px bg-slate-200 dark:bg-slate-700"
                            />

                            {!proj.lockedReadOnly && proj.syncOrigin === 'cloud' && (
                              <button
                                type="button"
                                onClick={() => {
                                  const name = saveCloudProjectAsLocal(proj.id);
                                  if (name) {
                                    addToast({
                                      message:
                                        language === 'bn'
                                          ? `"${name}" লোকাল স্টোরেজে সেভ হয়েছে`
                                          : `Saved local copy "${name}"`,
                                      type: 'success',
                                    });
                                  }
                                  closeTray();
                                }}
                                title={
                                  language === 'bn'
                                    ? 'লোকাল স্টোরেজে কপি রাখুন'
                                    : 'Save local copy'
                                }
                                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-emerald-50 hover:text-emerald-600 sm:p-1 dark:text-slate-400 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-300"
                              >
                                <DownloadCloud className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                              </button>
                            )}

                            {!proj.lockedReadOnly && proj.syncOrigin !== 'cloud' && isRemoteConnected && (
                              <button
                                type="button"
                                disabled={syncingItemId === proj.id}
                                onClick={() => {
                                  void handleSyncProjectToCloud(proj.id);
                                  closeTray();
                                }}
                                title={
                                  language === 'bn'
                                    ? `${PROVIDER_LABELS[storageProvider]}-এ সিঙ্ক করুন`
                                    : `Sync to ${PROVIDER_LABELS[storageProvider]}`
                                }
                                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-indigo-50 hover:text-indigo-600 disabled:opacity-50 sm:p-1 dark:text-slate-400 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300"
                              >
                                {syncingItemId === proj.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin sm:h-3 sm:w-3" />
                                ) : (
                                  <UploadCloud className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                                )}
                              </button>
                            )}

                            {!proj.lockedReadOnly && (
                              <button
                                type="button"
                                onClick={() => {
                                  closeTray();
                                  onOpenModal({
                                    action: 'edit',
                                    entity: 'project',
                                    targetId: proj.id,
                                    initialData: {
                                      name: proj.name,
                                      description: proj.description,
                                      color: proj.color,
                                    },
                                  });
                                }}
                                title="Edit project"
                                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-indigo-50 hover:text-indigo-600 sm:p-1 dark:text-slate-400 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300"
                              >
                                <Pencil className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                              </button>
                            )}

                            {!proj.lockedReadOnly && (
                              <button
                                type="button"
                                onClick={() => {
                                  duplicateProject(proj.id);
                                  addToast({ message: `Duplicated "${proj.name}"`, type: 'success' });
                                  closeTray();
                                }}
                                title="Duplicate project"
                                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 sm:p-1 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                              >
                                <Copy className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                closeTray();
                                onRequestConfirm({
                                  title:
                                    language === 'bn'
                                      ? `"${proj.name}" মুছে ফেলবেন?`
                                      : `Delete "${proj.name}"?`,
                                  description:
                                    language === 'bn'
                                      ? `এতে প্রজেক্টটি এবং এর ${n(totalCards)}টি কার্ড স্থায়ীভাবে মুছে যাবে।`
                                      : `This removes the project and its ${totalCards} card(s) permanently.`,
                                  confirmLabel: language === 'bn' ? 'প্রজেক্ট মুছে ফেলুন' : 'Delete Project',
                                  variant: 'danger',
                                  onConfirm: () => {
                                    deleteProject(proj.id);
                                    addToast({ message: `Deleted project "${proj.name}"`, type: 'info' });
                                  },
                                });
                              }}
                              title="Delete project"
                              className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-50 hover:text-rose-500 sm:p-1 dark:text-slate-400 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {totalCards > 0 && (
                      <div className="px-2.5 pb-2">
                        <div
                          className={`h-1 w-full overflow-hidden rounded-full ${
                            isActive
                              ? 'bg-indigo-200/75 dark:bg-white/20'
                              : 'bg-slate-200/80 dark:bg-slate-800'
                          }`}
                        >
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              isActive ? 'bg-emerald-500 dark:bg-emerald-400' : ''
                            }`}
                            style={{
                              width: `${pct}%`,
                              backgroundColor: isActive ? undefined : proj.color || '#6366f1',
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {workspaceProjects.length === 0 && (
                <button
                  type="button"
                  onClick={() => onOpenModal({ action: 'create', entity: 'project' })}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 py-3 text-xs font-semibold text-slate-500 hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700 dark:text-slate-400 dark:hover:border-indigo-500 dark:hover:text-indigo-300"
                >
                  <Plus className="h-4 w-4" />{' '}
                  {language === 'bn' ? 'প্রথম প্রজেক্ট তৈরি করুন' : 'Create first project'}
                </button>
              )}
            </div>
          </div>

          {/* Shared With Me (Encrypted Local Bookmarks — Owner-Controlled Redirect Only) */}
          {sharedBookmarks.length > 0 && (
            <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800/80">
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <ShieldCheck className="h-3.5 w-3.5 text-indigo-500" />
                  {language === 'bn' ? 'শেয়ার করা প্রজেক্ট' : 'Shared With Me'}
                </span>
                <span
                  title={
                    language === 'bn'
                      ? 'ব্রাউজারে এনক্রিপ্টেড অবস্থায় সংরক্ষিত — ক্লিক করলে মূল শেয়ার লিংকে ওপেন হবে'
                      : 'Encrypted in local browser — clicking redirects to owner share link'
                  }
                  className="inline-flex items-center gap-0.5 rounded-full bg-indigo-50 px-1.5 py-0.5 text-[9.5px] font-bold text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300"
                >
                  <Lock className="h-2.5 w-2.5" />
                  {n(sharedBookmarks.length)}
                </span>
              </div>

              <div className="space-y-1.5">
                {sharedBookmarks.map((bm) => {
                  const isExpired =
                    bm.status === 'expired' ||
                    Boolean(
                      bm.expiresAt &&
                        Number.isFinite(Date.parse(bm.expiresAt)) &&
                        Date.now() > Date.parse(bm.expiresAt)
                    );
                  const isRevoked = bm.status === 'revoked';
                  const roleLabel =
                    language === 'bn'
                      ? bm.role === 'viewer'
                        ? 'শুধু দেখা'
                        : bm.role === 'reviewer'
                        ? 'রিভিউয়ার'
                        : bm.role === 'editor'
                        ? 'এডিটর'
                        : 'কাস্টম'
                      : SHARE_ROLE_LABELS[bm.role];

                  return (
                    <div
                      key={bm.id}
                      className="group relative flex items-center gap-1 rounded-xl border border-slate-200/70 bg-slate-50/70 pr-1 text-xs transition hover:border-indigo-300 hover:bg-indigo-50/50 dark:border-slate-800/80 dark:bg-slate-800/35 dark:hover:border-indigo-700/70 dark:hover:bg-indigo-950/35"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          closeTray();
                          onClose();
                          onOpenSharedBookmark(bm.sourceHash);
                        }}
                        title={
                          language === 'bn'
                            ? `"${bm.projectName}" খুলুন (মূল শেয়ার লিংকে রিডাইরেক্ট হবে)`
                            : `Open "${bm.projectName}" (redirects to live share link)`
                        }
                        className="flex min-w-0 flex-1 items-center gap-2.5 py-2 pr-1 pl-2.5 text-left"
                      >
                        <span
                          className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-white shadow-2xs"
                          style={{ backgroundColor: bm.color || '#6366f1' }}
                        >
                          {bm.mode === 'live' ? (
                            <Radio className="h-3.5 w-3.5" />
                          ) : (
                            <Link2 className="h-3.5 w-3.5" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1">
                            <p className="min-w-0 flex-1 truncate font-semibold text-slate-700 dark:text-slate-200">
                              {bm.projectName}
                            </p>
                            <ExternalLink className="h-2.5 w-2.5 shrink-0 text-slate-400 opacity-0 transition group-hover:opacity-100" />
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-slate-400">
                            <span className="inline-flex items-center gap-0.5 font-medium text-indigo-600 dark:text-indigo-400">
                              {bm.mode === 'live'
                                ? language === 'bn'
                                  ? 'লাইভ'
                                  : 'Live'
                                : language === 'bn'
                                ? 'স্ন্যাপশট'
                                : 'Snapshot'}
                            </span>
                            <span>· {roleLabel}</span>
                            <span>
                              · {n(bm.cardCount)} {t('cardsCount')}
                            </span>
                            {isRevoked && (
                              <span className="rounded bg-rose-100 px-1 py-0.2 text-[9px] font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                                {language === 'bn' ? 'বন্ধ' : 'Revoked'}
                              </span>
                            )}
                            {!isRevoked && isExpired && (
                              <span className="rounded bg-amber-100 px-1 py-0.2 text-[9px] font-bold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                                {language === 'bn' ? 'মেয়াদ শেষ' : 'Expired'}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRequestConfirm({
                            title:
                              language === 'bn'
                                ? `"${bm.projectName}" তালিকা থেকে সরাবেন?`
                                : `Remove "${bm.projectName}" from your list?`,
                            description:
                              language === 'bn'
                                ? 'এটি শুধুমাত্র আপনার ব্রাউজারের সংরক্ষিত শেয়ার তালিকা থেকে সরে যাবে। মূল লিংক থাকলে পরে আবার খুলতে পারবেন।'
                                : 'This only removes the saved shortcut from your browser. You can still reopen it later if you have the original share link.',
                            confirmLabel: language === 'bn' ? 'তালিকা থেকে সরান' : 'Remove',
                            variant: 'warning',
                            onConfirm: () => {
                              void removeSharedBookmark(bm.id);
                              addToast({
                                message:
                                  language === 'bn'
                                    ? `"${bm.projectName}" শেয়ার তালিকা থেকে সরানো হয়েছে`
                                    : `Removed "${bm.projectName}" from shared list`,
                                type: 'info',
                              });
                            },
                          });
                        }}
                        title={language === 'bn' ? 'তালিকা থেকে সরান' : 'Remove from shared list'}
                        aria-label={`Remove ${bm.projectName}`}
                        className="rounded-lg p-1.5 text-slate-400 opacity-75 transition hover:bg-rose-50 hover:text-rose-500 hover:opacity-100 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="space-y-2 border-t border-slate-100 p-3 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenStorageSettings();
            }}
            className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              !isOnline
                ? 'border-amber-200 bg-amber-50/80 text-amber-800 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200'
                : storageProvider === 'local'
                ? 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-indigo-300 hover:bg-slate-100/80 hover:text-indigo-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-200 dark:hover:border-indigo-500/70 dark:hover:bg-slate-800 dark:hover:text-indigo-300'
                : 'border-indigo-200 bg-indigo-50/80 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:border-indigo-700 dark:hover:bg-indigo-900/75'
            }`}
          >
            <span className="flex items-center gap-1.5 truncate">
              {!isOnline ? (
                <WifiOff className="h-3.5 w-3.5 shrink-0" />
              ) : storageProvider === 'local' ? (
                <HardDrive className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Cloud className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="truncate">
                {!isOnline
                  ? language === 'bn'
                    ? pendingOfflineCount > 0
                      ? `অফলাইন (${n(pendingOfflineCount)}টি সিঙ্ক বাকি)`
                      : 'অফলাইন · লোকাল মোড'
                    : pendingOfflineCount > 0
                    ? `Offline (${pendingOfflineCount} pending sync)`
                    : 'Offline · Local Mode'
                  : t('storageAndSync')}
              </span>
            </span>
            <span className="shrink-0 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-900 dark:text-slate-300">
              {language === 'bn'
                ? storageProvider === 'local'
                  ? 'লোকাল ব্রাউজার'
                  : storageProvider === 'firebase'
                  ? 'ফায়ারবেস RTDB'
                  : storageProvider === 'supabase'
                  ? 'সুপাবেস'
                  : storageProvider === 'gdrive'
                  ? 'গুগল ড্রাইভ'
                  : 'কাস্টম API'
                : PROVIDER_LABELS[storageProvider]}
            </span>
          </button>

          {showInstallAction && onInstallApp && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onInstallApp();
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-2 text-xs font-semibold text-white shadow-xs transition hover:from-indigo-500 hover:to-violet-500"
            >
              <Smartphone className="h-3.5 w-3.5" />
              {t('installApp')}
            </button>
          )}

          {/* Language Switcher (English / বাংলা) */}
          <button
            type="button"
            onClick={() => {
              const nextLang = language === 'bn' ? 'English' : 'বাংলা';
              toggleLanguage();
              addToast({ message: `Switched language to ${nextLang}`, type: 'info' });
            }}
            title={t('languageSwitchHint')}
            className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/70 hover:text-indigo-700 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-200 dark:hover:border-indigo-500/70 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-300"
          >
            <span className="flex items-center gap-1.5">
              <Languages className="h-3.5 w-3.5 text-indigo-500" />
              <span>{t('languageLabel')}</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-indigo-700 shadow-2xs ring-1 ring-slate-200/80 dark:bg-slate-900 dark:text-indigo-300 dark:ring-slate-700">
              <span className={language === 'en' ? 'opacity-100' : 'opacity-45'}>EN</span>
              <span className="opacity-35">/</span>
              <span className={language === 'bn' ? 'opacity-100' : 'opacity-45'}>বাংলা</span>
            </span>
          </button>
        </div>
      </aside>
    </>
  );
}
