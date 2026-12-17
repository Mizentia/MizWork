import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { useWorkflowStore } from './store/useWorkflowStore';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { DiagramCanvas } from './components/DiagramCanvas';
import { BoardView } from './components/BoardView';
import { CardInspector } from './components/CardInspector';
import { CreateModal, type ModalState } from './components/CreateModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import { ToastContainer } from './components/ToastContainer';
import { ShortcutsModal } from './components/ShortcutsModal';
import { CommandPalette } from './components/CommandPalette';
import { InstallAppModal } from './components/InstallAppModal';
import { usePwaInstall } from './hooks/usePwaInstall';
import type { TaskStatus } from './types/workflow';

interface ConfirmState {
  title: string;
  description: string;
  confirmLabel: string;
  variant?: 'danger' | 'warning';
  onConfirm: () => void;
}

export default function App() {
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [modalState, setModalState] = useState<ModalState | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(() => Boolean(document.fullscreenElement));
  const { isIos, showInstallAction, promptInstall } = usePwaInstall();

  const viewMode = useWorkflowStore((s) => s.viewMode);
  const darkMode = useWorkflowStore((s) => s.darkMode);
  const activeWorkspaceId = useWorkflowStore((s) => s.activeWorkspaceId);
  const activeProjectId = useWorkflowStore((s) => s.activeProjectId);
  const projects = useWorkflowStore((s) => s.projects);
  const selectedNodeId = useWorkflowStore((s) => s.selectedNodeId);
  const selectedEdgeId = useWorkflowStore((s) => s.selectedEdgeId);
  const layoutDirection = useWorkflowStore((s) => s.layoutDirection);
  const addWorkspace = useWorkflowStore((s) => s.addWorkspace);
  const updateWorkspace = useWorkflowStore((s) => s.updateWorkspace);
  const addProject = useWorkflowStore((s) => s.addProject);
  const updateProject = useWorkflowStore((s) => s.updateProject);
  const addCard = useWorkflowStore((s) => s.addCard);
  const addConnectedCard = useWorkflowStore((s) => s.addConnectedCard);
  const updateCardData = useWorkflowStore((s) => s.updateCardData);
  const nudgeCard = useWorkflowStore((s) => s.nudgeCard);
  const cycleCardStatus = useWorkflowStore((s) => s.cycleCardStatus);
  const copyCard = useWorkflowStore((s) => s.copyCard);
  const pasteCard = useWorkflowStore((s) => s.pasteCard);
  const duplicateCard = useWorkflowStore((s) => s.duplicateCard);
  const deleteCard = useWorkflowStore((s) => s.deleteCard);
  const deleteEdge = useWorkflowStore((s) => s.deleteEdge);
  const selectAllNodes = useWorkflowStore((s) => s.selectAllNodes);
  const navigateCard = useWorkflowStore((s) => s.navigateCard);
  const requestTitleFocus = useWorkflowStore((s) => s.requestTitleFocus);
  const setSelectedNodeId = useWorkflowStore((s) => s.setSelectedNodeId);
  const setSelectedEdgeId = useWorkflowStore((s) => s.setSelectedEdgeId);
  const setViewMode = useWorkflowStore((s) => s.setViewMode);
  const toggleDarkMode = useWorkflowStore((s) => s.toggleDarkMode);
  const toggleSidebarCollapsed = useWorkflowStore((s) => s.toggleSidebarCollapsed);
  const autoLayout = useWorkflowStore((s) => s.autoLayout);
  const undo = useWorkflowStore((s) => s.undo);
  const redo = useWorkflowStore((s) => s.redo);
  const addToast = useWorkflowStore((s) => s.addToast);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId),
    [projects, activeProjectId]
  );

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    const themeMeta = document.getElementById('mizwork-theme-color');
    if (themeMeta) {
      themeMeta.setAttribute('content', darkMode ? '#0f172a' : '#ffffff');
    }
  }, [darkMode]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      addToast({
        message: 'Browser blocked fullscreen request (try pressing F11)',
        type: 'info',
      });
    }
  }, [addToast]);

  const handleInstallApp = useCallback(async () => {
    const outcome = await promptInstall();
    if (outcome === 'accepted') {
      addToast({ message: 'MizWork app installed!', type: 'success' });
    } else if (outcome === 'ios-guide' || outcome === 'unavailable') {
      setInstallModalOpen(true);
    }
  }, [promptInstall, addToast]);

  const handleToggleSidebar = useCallback(() => {
    if (window.innerWidth >= 1024) {
      toggleSidebarCollapsed();
    } else {
      setSidebarOpen((v) => !v);
    }
  }, [toggleSidebarCollapsed]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (modalState || confirmState || shortcutsOpen || commandPaletteOpen || installModalOpen) {
        return;
      }

      const target = e.target as HTMLElement | null;
      const isEditingText =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        Boolean(target?.isContentEditable);
      const isInteractiveButton =
        target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement;

      const mod = e.ctrlKey || e.metaKey;
      const keyLower = e.key.toLowerCase();

      // Command Palette (Ctrl/Cmd + K)
      if (mod && keyLower === 'k') {
        e.preventDefault();
        e.stopPropagation();
        setCommandPaletteOpen(true);
        return;
      }

      // Sidebar Toggle (Ctrl/Cmd + B)
      if (mod && keyLower === 'b') {
        e.preventDefault();
        e.stopPropagation();
        handleToggleSidebar();
        return;
      }

      if (isEditingText) {
        if (e.key === 'Escape') {
          target?.blur();
        }
        return;
      }

      // Undo / Redo
      if (mod && keyLower === 'z' && !e.shiftKey) {
        e.preventDefault();
        if (undo()) addToast({ message: 'Undid last change', type: 'info' });
        return;
      }
      if ((mod && e.shiftKey && keyLower === 'z') || (mod && keyLower === 'y')) {
        e.preventDefault();
        if (redo()) addToast({ message: 'Redid change', type: 'info' });
        return;
      }

      // Copy / Paste / Duplicate / Select All
      if (mod && keyLower === 'c' && selectedNodeId) {
        e.preventDefault();
        if (copyCard(selectedNodeId)) {
          addToast({ message: 'Copied card to clipboard', type: 'info' });
        }
        return;
      }
      if (mod && keyLower === 'v') {
        const pasted = pasteCard();
        if (pasted) {
          e.preventDefault();
          addToast({ message: 'Pasted card', type: 'success' });
        }
        return;
      }
      if (mod && keyLower === 'd' && selectedNodeId) {
        e.preventDefault();
        duplicateCard(selectedNodeId);
        addToast({ message: 'Card duplicated', type: 'success' });
        return;
      }
      if (mod && keyLower === 'a' && viewMode === 'diagram') {
        e.preventDefault();
        selectAllNodes();
        return;
      }

      // Ignore remaining shortcuts if Ctrl/Cmd/Alt is pressed
      if (mod || e.altKey) return;

      // Delete selected card or connection in Board View
      if ((e.key === 'Delete' || e.key === 'Backspace') && viewMode === 'board') {
        if (selectedNodeId) {
          e.preventDefault();
          deleteCard(selectedNodeId);
          addToast({
            message: 'Card deleted',
            type: 'info',
            actionLabel: 'Undo',
            onAction: () => {
              undo();
            },
          });
          return;
        }
        if (selectedEdgeId) {
          e.preventDefault();
          deleteEdge(selectedEdgeId);
          addToast({
            message: 'Connection deleted',
            type: 'info',
            actionLabel: 'Undo',
            onAction: () => {
              undo();
            },
          });
          return;
        }
      }

      // Arrow key navigation between cards (plain arrows) or 16px nudge (Shift + Arrows)
      if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown'
      ) {
        e.preventDefault();
        e.stopPropagation();

        if (e.shiftKey && selectedNodeId && viewMode === 'diagram' && activeProject) {
          const step = 16;
          const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
          const dy = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0;
          nudgeCard(selectedNodeId, dx, dy);
          return;
        }

        const dir =
          e.key === 'ArrowLeft'
            ? 'left'
            : e.key === 'ArrowRight'
            ? 'right'
            : e.key === 'ArrowUp'
            ? 'up'
            : 'down';
        navigateCard(dir);
        return;
      }

      // Step through cards in order ([ and ])
      if (e.key === '[') {
        e.preventDefault();
        navigateCard('prev');
        return;
      }
      if (e.key === ']') {
        e.preventDefault();
        navigateCard('next');
        return;
      }

      // Quick card creation: N (Task), M (Milestone), G (Decision), O (Note), Shift+N / Shift+Enter (Connected Next)
      if (e.key === 'Enter' && e.shiftKey && selectedNodeId) {
        e.preventDefault();
        addConnectedCard(selectedNodeId, 'task');
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && selectedNodeId && !isInteractiveButton) {
        e.preventDefault();
        requestTitleFocus();
        return;
      }
      if (keyLower === 'n' && e.shiftKey && selectedNodeId) {
        e.preventDefault();
        addConnectedCard(selectedNodeId, 'task');
        return;
      }
      if (keyLower === 'n' && !e.shiftKey) {
        e.preventDefault();
        addCard({ cardType: 'task' });
        return;
      }
      if (keyLower === 'm' && !e.shiftKey) {
        e.preventDefault();
        addCard({ cardType: 'milestone' });
        return;
      }
      if (keyLower === 'g' && !e.shiftKey) {
        e.preventDefault();
        addCard({ cardType: 'decision' });
        return;
      }
      if (keyLower === 'o' && !e.shiftKey) {
        e.preventDefault();
        addCard({ cardType: 'note' });
        return;
      }

      // Quick status keys (1-4 & Space) when a card is selected
      if (selectedNodeId && (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4')) {
        e.preventDefault();
        const statusMap: Record<string, TaskStatus> = {
          '1': 'todo',
          '2': 'in_progress',
          '3': 'review',
          '4': 'done',
        };
        updateCardData(selectedNodeId, { status: statusMap[e.key] });
        return;
      }
      if (e.key === ' ' && selectedNodeId && !isInteractiveButton) {
        e.preventDefault();
        cycleCardStatus(selectedNodeId);
        return;
      }

      // Workspace & View shortcuts
      if (e.key === '\\') {
        e.preventDefault();
        handleToggleSidebar();
        return;
      }
      if (keyLower === 'f' && !e.shiftKey) {
        e.preventDefault();
        handleToggleFullscreen();
        return;
      }
      if (keyLower === 'v' && !e.shiftKey) {
        e.preventDefault();
        setViewMode(viewMode === 'diagram' ? 'board' : 'diagram');
        return;
      }
      if (keyLower === 't' && !e.shiftKey) {
        e.preventDefault();
        toggleDarkMode();
        return;
      }
      if (keyLower === 'l') {
        e.preventDefault();
        const nextDir = e.shiftKey ? (layoutDirection === 'LR' ? 'TB' : 'LR') : layoutDirection;
        autoLayout(nextDir);
        window.dispatchEvent(new CustomEvent('flowgrid:fit-view', { detail: { delay: 45 } }));
        addToast({
          message: `Arranged ${nextDir === 'LR' ? 'left-to-right' : 'top-to-bottom'}`,
          type: 'info',
        });
        return;
      }
      if (e.key === '0') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('flowgrid:fit-view'));
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      if (
        e.key === 'Escape' &&
        !document.querySelector('[data-dismissible-popup="true"]') &&
        (selectedNodeId || selectedEdgeId)
      ) {
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [
    modalState,
    confirmState,
    shortcutsOpen,
    commandPaletteOpen,
    installModalOpen,
    selectedNodeId,
    selectedEdgeId,
    viewMode,
    layoutDirection,
    activeProject,
    handleToggleSidebar,
    handleToggleFullscreen,
    undo,
    redo,
    copyCard,
    pasteCard,
    duplicateCard,
    deleteCard,
    deleteEdge,
    selectAllNodes,
    navigateCard,
    requestTitleFocus,
    addCard,
    addConnectedCard,
    updateCardData,
    nudgeCard,
    cycleCardStatus,
    setSelectedNodeId,
    setSelectedEdgeId,
    setViewMode,
    toggleDarkMode,
    autoLayout,
    addToast,
  ]);

  const handleModalSubmit = (data: {
    name: string;
    description: string;
    color: string;
    icon: string;
  }) => {
    if (!modalState) return;

    if (modalState.entity === 'workspace') {
      if (modalState.action === 'edit' && modalState.targetId) {
        updateWorkspace(modalState.targetId, {
          name: data.name,
          description: data.description,
          color: data.color,
          icon: data.icon,
        });
        addToast({ message: `Updated workspace "${data.name}"`, type: 'success' });
      } else {
        addWorkspace({
          name: data.name,
          description: data.description,
          color: data.color,
          icon: data.icon,
        });
        addToast({ message: `Created workspace "${data.name}"`, type: 'success' });
      }
      return;
    }

    if (modalState.action === 'edit' && modalState.targetId) {
      updateProject(modalState.targetId, {
        name: data.name,
        description: data.description,
        color: data.color,
      });
      addToast({ message: `Updated project "${data.name}"`, type: 'success' });
    } else {
      addProject({
        workspaceId: activeWorkspaceId,
        name: data.name,
        description: data.description,
        color: data.color,
      });
      addToast({ message: `Created project "${data.name}"`, type: 'success' });
    }
  };

  const handleEditActiveProject = () => {
    if (!activeProject) return;
    setModalState({
      action: 'edit',
      entity: 'project',
      targetId: activeProject.id,
      initialData: {
        name: activeProject.name,
        description: activeProject.description,
        color: activeProject.color,
      },
    });
  };

  return (
    <div className="flex h-dvh w-screen overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onOpenModal={(state) => setModalState(state)}
        onRequestConfirm={(req) => setConfirmState(req)}
        showInstallAction={showInstallAction}
        onInstallApp={handleInstallApp}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          onToggleSidebar={() => setSidebarOpen((v) => !v)}
          onEditActiveProject={handleEditActiveProject}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onOpenCommandPalette={() => setCommandPaletteOpen(true)}
          isFullscreen={isFullscreen}
          onToggleFullscreen={handleToggleFullscreen}
          searchInputRef={searchInputRef}
          showInstallAction={showInstallAction}
          onInstallApp={handleInstallApp}
        />

        <main className="relative flex min-h-0 flex-1 overflow-hidden">
          {viewMode === 'diagram' ? (
            <ReactFlowProvider>
              <DiagramCanvas />
            </ReactFlowProvider>
          ) : (
            <BoardView />
          )}

          <CardInspector />
        </main>
      </div>

      <CreateModal
        state={modalState}
        onClose={() => setModalState(null)}
        onSubmit={handleModalSubmit}
      />

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        description={confirmState?.description ?? ''}
        confirmLabel={confirmState?.confirmLabel}
        variant={confirmState?.variant}
        onConfirm={() => {
          confirmState?.onConfirm();
          setConfirmState(null);
        }}
        onCancel={() => setConfirmState(null)}
      />

      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onToggleSidebar={handleToggleSidebar}
        onToggleFullscreen={handleToggleFullscreen}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <InstallAppModal
        open={installModalOpen}
        isIos={isIos}
        onClose={() => setInstallModalOpen(false)}
      />
      <ToastContainer />
    </div>
  );
}
