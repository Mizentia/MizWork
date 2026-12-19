import { useMemo } from 'react';
import {
  Cloud,
  Copy,
  FolderKanban,
  HardDrive,
  Languages,
  Layers,
  Lock,
  PanelLeftClose,
  Pencil,
  Plus,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { useT } from '../i18n/translations';
import { useStorageStore } from '../store/useStorageStore';
import { useWorkflowStore } from '../store/useWorkflowStore';
import { PROVIDER_LABELS } from '../utils/shareLink';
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
  showInstallAction?: boolean;
  onInstallApp?: () => void;
}

export function Sidebar({
  open,
  onClose,
  onOpenModal,
  onRequestConfirm,
  onOpenStorageSettings,
  showInstallAction = false,
  onInstallApp,
}: SidebarProps) {
  const workspaces = useWorkflowStore((s) => s.workspaces);
  const projects = useWorkflowStore((s) => s.projects);
  const activeWorkspaceId = useWorkflowStore((s) => s.activeWorkspaceId);
  const activeProjectId = useWorkflowStore((s) => s.activeProjectId);
  const sidebarCollapsed = useWorkflowStore((s) => s.sidebarCollapsed);
  const toggleSidebarCollapsed = useWorkflowStore((s) => s.toggleSidebarCollapsed);
  const setActiveWorkspace = useWorkflowStore((s) => s.setActiveWorkspace);
  const deleteWorkspace = useWorkflowStore((s) => s.deleteWorkspace);
  const setActiveProject = useWorkflowStore((s) => s.setActiveProject);
  const duplicateProject = useWorkflowStore((s) => s.duplicateProject);
  const deleteProject = useWorkflowStore((s) => s.deleteProject);
  const toggleLanguage = useWorkflowStore((s) => s.toggleLanguage);
  const addToast = useWorkflowStore((s) => s.addToast);
  const storageProvider = useStorageStore((s) => s.provider);
  const { language, t, n } = useT();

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
        className={`fixed inset-y-0 left-0 z-40 flex w-[min(280px,86vw)] shrink-0 flex-col border-r border-slate-200 bg-white transition-transform duration-200 lg:w-[280px] dark:border-slate-800 dark:bg-slate-900 ${
          open ? 'translate-x-0' : '-translate-x-full'
        } ${sidebarCollapsed ? 'lg:hidden' : 'lg:static lg:translate-x-0'}`}
      >
        {/* Brand Header */}
        <div className="flex h-14 items-center justify-between border-b border-slate-100 px-4 dark:border-slate-800">
          <MizWorkLogo size="md" showWordmark showTagline />

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              title="Hide Sidebar (Ctrl+B)"
              aria-label="Hide sidebar"
              className="hidden rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 lg:flex dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close sidebar"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 lg:hidden dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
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

                return (
                  <div
                    key={ws.id}
                    className={`group flex items-center gap-1 rounded-xl pr-1.5 transition ${
                      isActive
                        ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveWorkspace(ws.id)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2 text-left text-xs font-semibold"
                    >
                      <span
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-white"
                        style={{ backgroundColor: ws.color }}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <span className="flex-1 truncate">{ws.name}</span>
                      <span className="rounded-md bg-slate-200/70 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                        {count}
                      </span>
                    </button>

                    <div
                      className={`flex shrink-0 items-center gap-0.5 transition ${
                        isActive ? 'opacity-100' : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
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
                          })
                        }
                        title="Edit workspace"
                        className="rounded p-1 text-slate-400 transition hover:bg-white/70 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-indigo-300"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>

                      {workspaces.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            onRequestConfirm({
                              title: `Delete "${ws.name}"?`,
                              description: `This permanently deletes the workspace and all ${count} project(s) inside it.`,
                              confirmLabel: 'Delete Workspace',
                              variant: 'danger',
                              onConfirm: () => {
                                deleteWorkspace(ws.id);
                                addToast({ message: `Deleted workspace "${ws.name}"`, type: 'info' });
                              },
                            })
                          }
                          title="Delete workspace"
                          className="rounded p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-500 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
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

                return (
                  <div
                    key={proj.id}
                    className={`group rounded-xl transition ${
                      isActive
                        ? 'bg-indigo-50 font-semibold text-indigo-950 ring-1 ring-indigo-200/90 shadow-xs dark:bg-indigo-600 dark:text-white dark:ring-0'
                        : 'font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="flex items-center gap-1 pr-1.5 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveProject(proj.id);
                          onClose();
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2 text-left"
                      >
                        <FolderKanban
                          className={`h-4 w-4 shrink-0 ${
                            isActive ? 'text-indigo-600 dark:text-white' : ''
                          }`}
                          style={isActive ? undefined : { color: proj.color }}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1">
                            <p className="truncate">{proj.name}</p>
                            {proj.lockedReadOnly && (
                              <Lock className="h-3 w-3 shrink-0 text-amber-500" />
                            )}
                          </div>
                          <p
                            className={`text-[10px] ${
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

                      <div
                        className={`flex shrink-0 items-center gap-0.5 transition ${
                          isActive
                            ? 'opacity-100'
                            : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100'
                        }`}
                      >
                        {!proj.lockedReadOnly && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenModal({
                                action: 'edit',
                                entity: 'project',
                                targetId: proj.id,
                                initialData: {
                                  name: proj.name,
                                  description: proj.description,
                                  color: proj.color,
                                },
                              })
                            }
                            title="Edit project"
                            className={`rounded p-1 transition ${
                              isActive
                                ? 'text-indigo-600/75 hover:bg-indigo-100 hover:text-indigo-800 dark:text-white/80 dark:hover:bg-white/20 dark:hover:text-white'
                                : 'text-slate-400 hover:bg-slate-200/70 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-white'
                            }`}
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        )}

                        {!proj.lockedReadOnly && (
                          <button
                            type="button"
                            onClick={() => {
                              duplicateProject(proj.id);
                              addToast({ message: `Duplicated "${proj.name}"`, type: 'success' });
                            }}
                            title="Duplicate project"
                            className={`rounded p-1 transition ${
                              isActive
                                ? 'text-indigo-600/75 hover:bg-indigo-100 hover:text-indigo-800 dark:text-white/80 dark:hover:bg-white/20 dark:hover:text-white'
                                : 'text-slate-400 hover:bg-slate-200/70 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-white'
                            }`}
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            onRequestConfirm({
                              title: `Delete "${proj.name}"?`,
                              description: `This removes the project and its ${totalCards} card(s) permanently.`,
                              confirmLabel: 'Delete Project',
                              variant: 'danger',
                              onConfirm: () => {
                                deleteProject(proj.id);
                                addToast({ message: `Deleted project "${proj.name}"`, type: 'info' });
                              },
                            })
                          }
                          title="Delete project"
                          className={`rounded p-1 transition ${
                            isActive
                              ? 'text-indigo-600/75 hover:bg-rose-100 hover:text-rose-600 dark:text-white/80 dark:hover:bg-rose-500/30 dark:hover:text-white'
                              : 'text-slate-400 hover:bg-rose-50 hover:text-rose-500 dark:hover:bg-rose-950/50 dark:hover:text-rose-400'
                          }`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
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
                  <Plus className="h-4 w-4" /> Create first project
                </button>
              )}
            </div>
          </div>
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
              storageProvider === 'local'
                ? 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-indigo-300 hover:bg-slate-100/80 hover:text-indigo-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-200 dark:hover:border-indigo-500/70 dark:hover:bg-slate-800 dark:hover:text-indigo-300'
                : 'border-indigo-200 bg-indigo-50/80 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:border-indigo-700 dark:hover:bg-indigo-900/75'
            }`}
          >
            <span className="flex items-center gap-1.5 truncate">
              {storageProvider === 'local' ? (
                <HardDrive className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Cloud className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="truncate">{t('storageAndSync')}</span>
            </span>
            <span className="shrink-0 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-900 dark:text-slate-300">
              {PROVIDER_LABELS[storageProvider]}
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
