import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { AlertCircle, ArrowLeft, Ban, Clock, KeyRound, Loader2, Lock, Share2, Smartphone } from 'lucide-react';
import {
  initGlobalAnimationListeners,
  releaseAnimationLock,
  setAnimationLock,
} from './store/useAnimationStore';
import { useStorageStore } from './store/useStorageStore';
import { useWorkflowStore } from './store/useWorkflowStore';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { DiagramCanvas } from './components/DiagramCanvas';
import { BoardView } from './components/BoardView';
import { CardInspector } from './components/CardInspector';
import { CreateCardModal } from './components/CreateCardModal';
import { CreateModal, type ModalState } from './components/CreateModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import { ToastContainer } from './components/ToastContainer';
import { ShortcutsModal } from './components/ShortcutsModal';
import { CommandPalette } from './components/CommandPalette';
import { InstallAppModal } from './components/InstallAppModal';
import { ShareProjectModal } from './components/ShareProjectModal';
import { StorageSettingsModal } from './components/StorageSettingsModal';
import { usePwaInstall } from './hooks/usePwaInstall';
import {
  applyAttributeLocalization,
  startAttributeLocalizationObserver,
} from './i18n/attributeLocalizer';
import { connectDeviceFromPayload } from './storage/deviceConnect';
import {
  formatProviderError,
  getStorageAdapter,
  isProviderConfigured,
  openLiveShareByPointer,
  saveLiveSharedProject,
} from './storage/storageManager';
import type { TaskStatus } from './types/workflow';
import { sha256Hex } from './utils/crypto';
import {
  inspectDeviceSyncCode,
  isDeviceLinkHash,
  unlockDeviceSyncCode,
  type RemoteStorageProvider,
} from './utils/deviceLink';
import {
  decodeLiveShareHash,
  decodeShareHash,
  getEffectivePermissions,
  isAnyShareHash,
  isLiveShareHash,
  isShareHash,
  PROVIDER_LABELS,
} from './utils/shareLink';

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
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [storageModalOpen, setStorageModalOpen] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [unlockingShare, setUnlockingShare] = useState(false);
  const [passcodeError, setPasscodeError] = useState<string | null>(null);
  const [devicePinInput, setDevicePinInput] = useState('');
  const [unlockingDevice, setUnlockingDevice] = useState(false);
  const [devicePinError, setDevicePinError] = useState<string | null>(null);
  const [deviceBootState, setDeviceBootState] = useState<{
    status: 'idle' | 'prompt' | 'expired' | 'error';
    pendingHash?: string;
    provider?: RemoteStorageProvider;
    expiresAt?: string;
    message?: string;
  }>({ status: 'idle' });
  const prevWorkspacesSignatureRef = useRef<string | null>(null);
  const [shareBootState, setShareBootState] = useState<{
    status: 'idle' | 'loading' | 'passcode' | 'revoked' | 'expired' | 'error';
    message?: string;
    projectName?: string;
    expiresAt?: string;
    pendingHash?: string;
    providerName?: string;
  }>(() =>
    typeof window !== 'undefined' && isAnyShareHash(window.location.hash)
      ? { status: 'loading' }
      : { status: 'idle' }
  );
  const suppressOwnerSyncRef = useRef(false);
  const suppressVisitorWriteRef = useRef(false);
  const visitorDirtyUntilRef = useRef(0);
  const prevProjectTimestampsRef = useRef<Map<string, string>>(new Map());
  const lastWrittenVisitorTsRef = useRef<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(() => Boolean(document.fullscreenElement));
  const { isIos, showInstallAction, promptInstall } = usePwaInstall();

  const viewMode = useWorkflowStore((s) => s.viewMode);
  const darkMode = useWorkflowStore((s) => s.darkMode);
  const language = useWorkflowStore((s) => s.language);
  const workspaces = useWorkflowStore((s) => s.workspaces);
  const activeWorkspaceId = useWorkflowStore((s) => s.activeWorkspaceId);
  const activeProjectId = useWorkflowStore((s) => s.activeProjectId);
  const projects = useWorkflowStore((s) => s.projects);
  const sharedSession = useWorkflowStore((s) => s.sharedSession);
  const selectedNodeId = useWorkflowStore((s) => s.selectedNodeId);
  const selectedEdgeId = useWorkflowStore((s) => s.selectedEdgeId);
  const inspectorOpen = useWorkflowStore((s) => s.inspectorOpen);
  const createCardModal = useWorkflowStore((s) => s.createCardModal);
  const layoutDirection = useWorkflowStore((s) => s.layoutDirection);
  const addWorkspace = useWorkflowStore((s) => s.addWorkspace);
  const updateWorkspace = useWorkflowStore((s) => s.updateWorkspace);
  const addProject = useWorkflowStore((s) => s.addProject);
  const updateProject = useWorkflowStore((s) => s.updateProject);
  const openCreateCardModal = useWorkflowStore((s) => s.openCreateCardModal);
  const updateCardData = useWorkflowStore((s) => s.updateCardData);
  const nudgeCard = useWorkflowStore((s) => s.nudgeCard);
  const cycleCardStatus = useWorkflowStore((s) => s.cycleCardStatus);
  const copyCard = useWorkflowStore((s) => s.copyCard);
  const cutCard = useWorkflowStore((s) => s.cutCard);
  const pasteCard = useWorkflowStore((s) => s.pasteCard);
  const duplicateCard = useWorkflowStore((s) => s.duplicateCard);
  const deleteCard = useWorkflowStore((s) => s.deleteCard);
  const deleteSelectedNodes = useWorkflowStore((s) => s.deleteSelectedNodes);
  const deleteEdge = useWorkflowStore((s) => s.deleteEdge);
  const selectAllNodes = useWorkflowStore((s) => s.selectAllNodes);
  const navigateCard = useWorkflowStore((s) => s.navigateCard);
  const requestTitleFocus = useWorkflowStore((s) => s.requestTitleFocus);
  const setSelectedNodeId = useWorkflowStore((s) => s.setSelectedNodeId);
  const setSelectedEdgeId = useWorkflowStore((s) => s.setSelectedEdgeId);
  const setInspectorOpen = useWorkflowStore((s) => s.setInspectorOpen);
  const setViewMode = useWorkflowStore((s) => s.setViewMode);
  const toggleDarkMode = useWorkflowStore((s) => s.toggleDarkMode);
  const toggleSidebarCollapsed = useWorkflowStore((s) => s.toggleSidebarCollapsed);
  const autoLayout = useWorkflowStore((s) => s.autoLayout);
  const undo = useWorkflowStore((s) => s.undo);
  const redo = useWorkflowStore((s) => s.redo);
  const addToast = useWorkflowStore((s) => s.addToast);
  const enterSharedSession = useWorkflowStore((s) => s.enterSharedSession);
  const exitSharedSession = useWorkflowStore((s) => s.exitSharedSession);
  const importSharedProjectToLocal = useWorkflowStore((s) => s.importSharedProjectToLocal);
  const updateLiveSharedSession = useWorkflowStore((s) => s.updateLiveSharedSession);
  const setLiveSyncStatus = useWorkflowStore((s) => s.setLiveSyncStatus);

  const storageProvider = useStorageStore((s) => s.provider);
  const autoSync = useStorageStore((s) => s.autoSync);
  const setSyncState = useStorageStore((s) => s.setSyncState);
  const getStorageConfig = useStorageStore((s) => s.getConfig);

  const perms = getEffectivePermissions(sharedSession);
  const isShared = Boolean(sharedSession);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId),
    [projects, activeProjectId]
  );

  // Idle-only global animation controller (pauses off-tab, window blur, input focus, and during edits/modals)
  useEffect(() => initGlobalAnimationListeners(), []);

  useEffect(() => {
    setAnimationLock('inspector-open', inspectorOpen && Boolean(selectedNodeId || selectedEdgeId));
  }, [inspectorOpen, selectedNodeId, selectedEdgeId]);

  useEffect(() => {
    const hasOverlay = Boolean(
      createCardModal ||
        modalState ||
        confirmState ||
        shortcutsOpen ||
        commandPaletteOpen ||
        installModalOpen ||
        shareModalOpen ||
        storageModalOpen ||
        sidebarOpen ||
        shareBootState.status !== 'idle' ||
        deviceBootState.status !== 'idle'
    );
    setAnimationLock('overlay-open', hasOverlay);
  }, [
    createCardModal,
    modalState,
    confirmState,
    shortcutsOpen,
    commandPaletteOpen,
    installModalOpen,
    shareModalOpen,
    storageModalOpen,
    sidebarOpen,
    shareBootState.status,
    deviceBootState.status,
  ]);

  useEffect(() => {
    return () => {
      releaseAnimationLock('inspector-open');
      releaseAnimationLock('overlay-open');
    };
  }, []);

  const handleWithSuppressedSync = useCallback((fn: () => void) => {
    suppressOwnerSyncRef.current = true;
    try {
      fn();
    } finally {
      setTimeout(() => {
        suppressOwnerSyncRef.current = false;
      }, 150);
    }
  }, []);

  const openLiveSessionFromHash = useCallback(
    async (hash: string, passcodeHash?: string) => {
      const decoded = decodeLiveShareHash(hash);
      if (!decoded.ok) {
        setShareBootState({ status: 'error', message: decoded.error });
        return;
      }

      const providerName = PROVIDER_LABELS[decoded.pointer.p];
      const res = await openLiveShareByPointer(decoded.pointer, passcodeHash);

      if (!res.ok) {
        if (res.status === 'passcode_required' || res.status === 'invalid_passcode') {
          setPasscodeError(res.status === 'invalid_passcode' ? res.message : null);
          setShareBootState({
            status: 'passcode',
            projectName: res.projectName,
            pendingHash: hash,
            providerName,
            message: res.message,
          });
          return;
        }

        if (useWorkflowStore.getState().sharedSession) {
          exitSharedSession();
        }

        if (res.status === 'revoked') {
          setShareBootState({
            status: 'revoked',
            projectName: res.projectName,
            providerName,
            message: res.message,
          });
          return;
        }

        if (res.status === 'expired') {
          setShareBootState({
            status: 'expired',
            projectName: res.projectName,
            expiresAt: res.expiresAt,
            providerName,
          });
          return;
        }

        setShareBootState({
          status: 'error',
          message: res.message,
          providerName,
        });
        return;
      }

      setPasscodeError(null);
      setPasscodeInput('');
      lastWrittenVisitorTsRef.current = res.project.updatedAt;
      visitorDirtyUntilRef.current = 0;

      enterSharedSession({
        sourceHash: hash,
        project: res.project,
        permissions: res.permissions,
        meta: res.meta,
        expired: false,
        mode: 'live',
        livePointer: decoded.pointer,
        ...(passcodeHash ? { livePasscodeHash: passcodeHash } : {}),
        liveUpdatedAt: res.updatedAt,
        liveSupportsWriteBack: res.supportsWriteBack,
        liveSyncState: 'synced',
      });
      setShareBootState({ status: 'idle' });
    },
    [enterSharedSession, exitSharedSession]
  );

  useEffect(() => {
    let cancelled = false;

    const processHash = async () => {
      const hash = window.location.hash;
      if (isShareHash(hash)) {
        setShareModalOpen(false);
        setStorageModalOpen(false);
        setModalState(null);
        setConfirmState(null);
        setCommandPaletteOpen(false);
        setShareBootState({ status: 'loading' });

        const res = await decodeShareHash(hash);
        if (cancelled) return;

        if (!res.ok) {
          setShareBootState({ status: 'error', message: res.error });
          return;
        }
        if (res.expired) {
          setShareBootState({
            status: 'expired',
            projectName: res.project.name,
            expiresAt: res.meta.expiresAt,
          });
          return;
        }

        enterSharedSession({
          sourceHash: hash,
          project: res.project,
          permissions: res.permissions,
          meta: res.meta,
          expired: false,
          mode: 'snapshot',
        });
        setShareBootState({ status: 'idle' });
      } else if (isLiveShareHash(hash)) {
        setShareModalOpen(false);
        setStorageModalOpen(false);
        setModalState(null);
        setConfirmState(null);
        setCommandPaletteOpen(false);
        setShareBootState({ status: 'loading' });

        await openLiveSessionFromHash(hash);
      } else if (isDeviceLinkHash(hash)) {
        setShareModalOpen(false);
        setStorageModalOpen(false);
        setModalState(null);
        setConfirmState(null);
        setCommandPaletteOpen(false);
        setShareBootState({ status: 'idle' });
        setDevicePinInput('');
        setDevicePinError(null);

        const inspected = inspectDeviceSyncCode(hash);
        if (!inspected.ok) {
          setDeviceBootState({ status: 'error', message: inspected.message });
        } else if (inspected.expired) {
          setDeviceBootState({
            status: 'expired',
            provider: inspected.provider,
            expiresAt: inspected.expiresAt,
          });
        } else {
          setDeviceBootState({
            status: 'prompt',
            pendingHash: hash,
            provider: inspected.provider,
            expiresAt: inspected.expiresAt,
          });
        }
      } else {
        if (useWorkflowStore.getState().sharedSession) {
          exitSharedSession();
        }
        setShareBootState({ status: 'idle' });
        setDeviceBootState({ status: 'idle' });
      }
    };

    void processHash();
    window.addEventListener('hashchange', processHash);
    return () => {
      cancelled = true;
      window.removeEventListener('hashchange', processHash);
    };
  }, [enterSharedSession, exitSharedSession, openLiveSessionFromHash]);

  const clearShareUrlHash = useCallback(() => {
    if (
      typeof window !== 'undefined' &&
      (isAnyShareHash(window.location.hash) || isDeviceLinkHash(window.location.hash))
    ) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }, []);

  const handleDismissDeviceBoot = useCallback(() => {
    clearShareUrlHash();
    setDevicePinInput('');
    setDevicePinError(null);
    setDeviceBootState({ status: 'idle' });
  }, [clearShareUrlHash]);

  const handleUnlockDeviceSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!deviceBootState.pendingHash || !devicePinInput.trim()) return;
    setUnlockingDevice(true);
    setDevicePinError(null);
    try {
      const unlocked = await unlockDeviceSyncCode(deviceBootState.pendingHash, devicePinInput);
      if (!unlocked.ok) {
        setDevicePinError(unlocked.message);
        return;
      }
      const res = await connectDeviceFromPayload(unlocked.payload, handleWithSuppressedSync);
      if (!res.ok) {
        setDevicePinError(res.message);
        return;
      }
      clearShareUrlHash();
      setDevicePinInput('');
      setDevicePinError(null);
      setDeviceBootState({ status: 'idle' });
      addToast({ message: res.message, type: 'success' });
      if (res.needsGoogleSignIn) {
        setStorageModalOpen(true);
      } else {
        window.dispatchEvent(new CustomEvent('flowgrid:fit-view', { detail: { delay: 60 } }));
      }
    } finally {
      setUnlockingDevice(false);
    }
  };

  const handleExitSharedView = useCallback(() => {
    clearShareUrlHash();
    exitSharedSession();
    setPasscodeInput('');
    setPasscodeError(null);
    setShareBootState({ status: 'idle' });
    addToast({ message: 'Returned to your MizWork workspace', type: 'info' });
  }, [clearShareUrlHash, exitSharedSession, addToast]);

  const handleUnlockPasscodeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!shareBootState.pendingHash || !passcodeInput.trim()) return;
    setUnlockingShare(true);
    setPasscodeError(null);
    try {
      const hash = await sha256Hex(passcodeInput.trim());
      await openLiveSessionFromHash(shareBootState.pendingHash, hash);
    } finally {
      setUnlockingShare(false);
    }
  };

  const syncLiveSessionFromOrigin = useCallback(
    async (manual = false) => {
      const cur = useWorkflowStore.getState().sharedSession;
      if (!cur || cur.mode !== 'live' || !cur.livePointer) return;

      const res = await openLiveShareByPointer(cur.livePointer, cur.livePasscodeHash);
      const stillSame =
        useWorkflowStore.getState().sharedSession?.sourceHash === cur.sourceHash;
      if (!stillSame) return;

      if (!res.ok) {
        if (res.status === 'revoked' || res.status === 'expired' || res.status === 'not_found') {
          exitSharedSession();
          setShareBootState({
            status:
              res.status === 'revoked'
                ? 'revoked'
                : res.status === 'expired'
                ? 'expired'
                : 'error',
            projectName: res.projectName,
            expiresAt: res.expiresAt,
            message: res.message,
            providerName: PROVIDER_LABELS[cur.livePointer.p],
          });
        } else if (manual) {
          addToast({ message: res.message, type: 'error' });
        }
        return;
      }

      const currentLocalTs = useWorkflowStore.getState().projects[0]?.updatedAt;
      const shouldUpdateProject =
        Date.now() >= visitorDirtyUntilRef.current &&
        res.project.updatedAt !== currentLocalTs;

      suppressVisitorWriteRef.current = true;
      if (shouldUpdateProject) {
        lastWrittenVisitorTsRef.current = res.project.updatedAt;
      }
      updateLiveSharedSession({
        ...(shouldUpdateProject ? { project: res.project } : {}),
        permissions: res.permissions,
        meta: res.meta,
        updatedAt: res.updatedAt,
        supportsWriteBack: res.supportsWriteBack,
      });
      setTimeout(() => {
        suppressVisitorWriteRef.current = false;
      }, 100);

      if (manual) {
        addToast({ message: 'Synced live project & permissions', type: 'info' });
      }
    },
    [exitSharedSession, updateLiveSharedSession, addToast]
  );

  // Live visitor background poll (10s) & visibility return check for revocation/live updates
  useEffect(() => {
    if (
      !isShared ||
      sharedSession?.mode !== 'live' ||
      !sharedSession.livePointer ||
      shareBootState.status !== 'idle'
    ) {
      return;
    }

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncLiveSessionFromOrigin(false);
      }
    }, 10_000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void syncLiveSessionFromOrigin(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isShared, sharedSession?.mode, sharedSession?.livePointer, shareBootState.status, syncLiveSessionFromOrigin]);

  // Live visitor collaborative write-back (debounced 900ms)
  useEffect(() => {
    if (
      !isShared ||
      sharedSession?.mode !== 'live' ||
      !sharedSession.livePointer ||
      !sharedSession.liveSupportsWriteBack ||
      !sharedSession.permissions.allowLiveWriteBack ||
      shareBootState.status !== 'idle' ||
      !activeProject
    ) {
      return;
    }

    const canMutate =
      perms.allowEditCards || perms.allowInteractiveCheck || perms.allowDragAndDrop;
    if (!canMutate || suppressVisitorWriteRef.current) return;

    if (
      activeProject.updatedAt === sharedSession.liveUpdatedAt ||
      activeProject.updatedAt === lastWrittenVisitorTsRef.current
    ) {
      return;
    }

    const pointer = sharedSession.livePointer;
    const passcodeHash = sharedSession.livePasscodeHash;
    visitorDirtyUntilRef.current = Date.now() + 3500;
    setLiveSyncStatus('syncing');

    const timer = setTimeout(async () => {
      const latestProj = useWorkflowStore.getState().projects[0];
      const latestSession = useWorkflowStore.getState().sharedSession;
      if (!latestProj || !latestSession || latestSession.sourceHash !== sharedSession.sourceHash) {
        return;
      }

      const res = await saveLiveSharedProject(pointer, latestProj, passcodeHash);
      if (res.ok) {
        lastWrittenVisitorTsRef.current = latestProj.updatedAt;
        visitorDirtyUntilRef.current = 0;
        setLiveSyncStatus('synced');
        return;
      }

      if (res.status === 'revoked' || res.status === 'expired') {
        visitorDirtyUntilRef.current = 0;
        exitSharedSession();
        setShareBootState({
          status: res.status,
          message: res.message,
          providerName: PROVIDER_LABELS[pointer.p],
        });
        return;
      }

      if (res.status === 'forbidden') {
        visitorDirtyUntilRef.current = 0;
        updateLiveSharedSession({ supportsWriteBack: false });
        setLiveSyncStatus('error', res.message);
        addToast({ message: res.message, type: 'info' });
        return;
      }

      setLiveSyncStatus('error', res.message);
    }, 900);

    return () => clearTimeout(timer);
  }, [
    isShared,
    sharedSession?.mode,
    sharedSession?.livePointer,
    sharedSession?.liveSupportsWriteBack,
    sharedSession?.permissions,
    sharedSession?.liveUpdatedAt,
    sharedSession?.livePasscodeHash,
    sharedSession?.sourceHash,
    perms.allowEditCards,
    perms.allowInteractiveCheck,
    perms.allowDragAndDrop,
    activeProject,
    shareBootState.status,
    setLiveSyncStatus,
    exitSharedSession,
    updateLiveSharedSession,
    addToast,
  ]);

  // Owner automatic cloud sync (debounced 1200ms on actual local project modifications)
  useEffect(() => {
    if (
      isShared ||
      shareBootState.status !== 'idle' ||
      storageProvider === 'local' ||
      !autoSync ||
      !activeProject
    ) {
      return;
    }

    const prevTs = prevProjectTimestampsRef.current.get(activeProject.id);
    if (prevTs === undefined) {
      prevProjectTimestampsRef.current.set(activeProject.id, activeProject.updatedAt);
      return;
    }
    if (prevTs === activeProject.updatedAt) {
      return;
    }

    prevProjectTimestampsRef.current.set(activeProject.id, activeProject.updatedAt);
    if (suppressOwnerSyncRef.current) {
      return;
    }

    const cfg = getStorageConfig();
    const adapter = getStorageAdapter(cfg.provider);
    if (!adapter || !isProviderConfigured(cfg)) {
      return;
    }

    const projectIdToSync = activeProject.id;
    setSyncState('syncing', null);

    const timer = setTimeout(async () => {
      const latestProj = useWorkflowStore
        .getState()
        .projects.find((p) => p.id === projectIdToSync);
      const latestCfg = useStorageStore.getState().getConfig();
      const latestAdapter = getStorageAdapter(latestCfg.provider);
      if (
        !latestProj ||
        !latestAdapter ||
        !isProviderConfigured(latestCfg) ||
        useWorkflowStore.getState().sharedSession
      ) {
        return;
      }

      try {
        const ws = useWorkflowStore
          .getState()
          .workspaces.find((w) => w.id === latestProj.workspaceId);
        const enrichedProj = ws
          ? {
              ...latestProj,
              workspaceMeta: {
                id: ws.id,
                name: ws.name,
                icon: ws.icon,
                color: ws.color,
                description: ws.description,
              },
            }
          : latestProj;
        await latestAdapter.saveProject(latestCfg, enrichedProj);
        if (latestAdapter.saveWorkspaces) {
          await latestAdapter
            .saveWorkspaces(latestCfg, useWorkflowStore.getState().workspaces)
            .catch(() => {});
        }
        useWorkflowStore.getState().markSyncedToCloud(latestCfg.provider as Exclude<typeof latestCfg.provider, 'local'>, {
          projectIds: [latestProj.id],
          workspaceIds: [latestProj.workspaceId],
        });
        setSyncState('synced', null);
      } catch (err) {
        setSyncState('error', formatProviderError(err, 'Cloud auto-sync failed.'));
      }
    }, 1200);

    return () => clearTimeout(timer);
  }, [
    isShared,
    shareBootState.status,
    storageProvider,
    autoSync,
    activeProject,
    getStorageConfig,
    setSyncState,
  ]);

  // Owner automatic cloud workspace sync (debounced 1200ms when workspaces are added, renamed, or deleted)
  useEffect(() => {
    if (
      isShared ||
      shareBootState.status !== 'idle' ||
      storageProvider === 'local' ||
      !autoSync
    ) {
      return;
    }

    const sig = JSON.stringify(workspaces);
    if (prevWorkspacesSignatureRef.current === null) {
      prevWorkspacesSignatureRef.current = sig;
      // On initial startup while connected, ensure cloud has latest real workspace names (fixes legacy "Synced Workspace")
      const initCfg = getStorageConfig();
      const initAdapter = getStorageAdapter(initCfg.provider);
      if (initAdapter?.saveWorkspaces && isProviderConfigured(initCfg)) {
        const hasRealWorkspaces = workspaces.some((w) => w.name !== 'Synced Workspace');
        if (hasRealWorkspaces) {
          void initAdapter.saveWorkspaces(initCfg, workspaces).catch(() => {});
        }
      }
      return;
    }
    if (prevWorkspacesSignatureRef.current === sig) return;
    prevWorkspacesSignatureRef.current = sig;

    if (suppressOwnerSyncRef.current) return;

    const cfg = getStorageConfig();
    const adapter = getStorageAdapter(cfg.provider);
    if (!adapter?.saveWorkspaces || !isProviderConfigured(cfg)) return;

    const timer = setTimeout(async () => {
      const latestCfg = useStorageStore.getState().getConfig();
      const latestAdapter = getStorageAdapter(latestCfg.provider);
      if (
        !latestAdapter?.saveWorkspaces ||
        !isProviderConfigured(latestCfg) ||
        useWorkflowStore.getState().sharedSession
      ) {
        return;
      }
      try {
        await latestAdapter.saveWorkspaces(latestCfg, useWorkflowStore.getState().workspaces);
      } catch {
        // Non-fatal background workspace sync error
      }
    }, 1200);

    return () => clearTimeout(timer);
  }, [isShared, shareBootState.status, storageProvider, autoSync, workspaces, getStorageConfig]);

  const handleSaveSharedCopy = useCallback(() => {
    const savedName = importSharedProjectToLocal();
    clearShareUrlHash();
    setShareBootState({ status: 'idle' });
    if (savedName) {
      addToast({ message: `Saved "${savedName}" to your MizWork projects`, type: 'success' });
    }
  }, [importSharedProjectToLocal, clearShareUrlHash, addToast]);

  useEffect(() => {
    document.documentElement.toggleAttribute('data-lang-bn', language === 'bn');
    document.documentElement.lang = language;
    if (typeof document !== 'undefined' && document.body) {
      applyAttributeLocalization(document.body, language);
    }
  }, [language]);

  useEffect(() => {
    if (typeof document === 'undefined' || !document.body) return;
    return startAttributeLocalizationObserver(
      document.body,
      () => useWorkflowStore.getState().language
    );
  }, []);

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
      if (
        modalState ||
        confirmState ||
        shortcutsOpen ||
        commandPaletteOpen ||
        installModalOpen ||
        createCardModal ||
        shareModalOpen ||
        storageModalOpen ||
        shareBootState.status !== 'idle'
      ) {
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
      const canInspect = perms.allowInspectDetails || perms.allowEditCards;
      const canInteractive = perms.allowEditCards || perms.allowInteractiveCheck;
      const canUndoRedo =
        perms.allowEditCards || perms.allowInteractiveCheck || perms.allowDragAndDrop;

      // Command Palette (Ctrl/Cmd + K)
      if (mod && keyLower === 'k') {
        e.preventDefault();
        e.stopPropagation();
        setCommandPaletteOpen(true);
        return;
      }

      // Sidebar Toggle (Ctrl/Cmd + B)
      if (mod && keyLower === 'b') {
        if (isShared) return;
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
        if (!canUndoRedo) return;
        e.preventDefault();
        if (undo()) addToast({ message: 'Undid last change', type: 'info' });
        return;
      }
      if ((mod && e.shiftKey && keyLower === 'z') || (mod && keyLower === 'y')) {
        if (!canUndoRedo) return;
        e.preventDefault();
        if (redo()) addToast({ message: 'Redid change', type: 'info' });
        return;
      }

      // Cut / Copy / Paste / Duplicate / Select All
      if (mod && keyLower === 'x' && selectedNodeId) {
        if (!perms.allowEditCards) return;
        e.preventDefault();
        if (cutCard(selectedNodeId)) {
          addToast({
            message: 'Cut card to clipboard',
            type: 'info',
            actionLabel: 'Undo',
            onAction: () => {
              undo();
            },
          });
        }
        return;
      }
      if (mod && keyLower === 'c' && selectedNodeId) {
        if (!perms.allowEditCards) return;
        e.preventDefault();
        if (copyCard(selectedNodeId)) {
          addToast({ message: 'Copied card to clipboard', type: 'info' });
        }
        return;
      }
      if (mod && keyLower === 'v') {
        if (!perms.allowEditCards) return;
        const pasted = pasteCard();
        if (pasted) {
          e.preventDefault();
          addToast({ message: 'Pasted card', type: 'success' });
        }
        return;
      }
      if (mod && keyLower === 'd' && selectedNodeId) {
        if (!perms.allowEditCards) return;
        e.preventDefault();
        duplicateCard(selectedNodeId);
        addToast({ message: 'Card duplicated', type: 'success' });
        return;
      }
      if (mod && keyLower === 'a' && viewMode === 'diagram') {
        if (!canInspect) return;
        e.preventDefault();
        selectAllNodes();
        return;
      }

      // Ignore remaining shortcuts if Ctrl/Cmd/Alt is pressed
      if (mod || e.altKey) return;

      // Delete selected card(s) or connection in BOTH Diagram and Board views
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!perms.allowEditCards) return;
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
        if (viewMode === 'diagram') {
          const selectedCount = activeProject?.nodes.filter((n) => n.selected).length ?? 0;
          if (selectedCount > 0) {
            e.preventDefault();
            deleteSelectedNodes();
            addToast({
              message: `Deleted ${selectedCount} ${selectedCount === 1 ? 'card' : 'cards'}`,
              type: 'info',
              actionLabel: 'Undo',
              onAction: () => {
                undo();
              },
            });
            return;
          }
        }
      }

      // Arrow key navigation between cards (plain arrows) or 16px nudge (Shift + Arrows)
      if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown'
      ) {
        if (e.shiftKey && selectedNodeId && viewMode === 'diagram' && activeProject) {
          if (!perms.allowDragAndDrop) return;
          e.preventDefault();
          e.stopPropagation();
          const step = 16;
          const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
          const dy = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0;
          nudgeCard(selectedNodeId, dx, dy);
          return;
        }

        if (!canInspect) return;
        e.preventDefault();
        e.stopPropagation();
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
        if (!canInspect) return;
        e.preventDefault();
        navigateCard('prev');
        return;
      }
      if (e.key === ']') {
        if (!canInspect) return;
        e.preventDefault();
        navigateCard('next');
        return;
      }

      // Quick card creation: N (Task), R (Research), H (Organize), M (Milestone), G (Decision), O (Note), Shift+N / Shift+Enter (Connected Next)
      if (e.key === 'Enter' && e.shiftKey && selectedNodeId) {
        if (!perms.allowEditCards) return;
        e.preventDefault();
        openCreateCardModal({ connectFromNodeId: selectedNodeId });
        return;
      }
      if (
        (e.key === 'Enter' || keyLower === 'e') &&
        !e.shiftKey &&
        (selectedNodeId || selectedEdgeId) &&
        !isInteractiveButton
      ) {
        if (!canInspect) return;
        e.preventDefault();
        setInspectorOpen(true);
        if (perms.allowEditCards) {
          requestTitleFocus();
        }
        return;
      }
      if (keyLower === 'n' && e.shiftKey && selectedNodeId) {
        if (!perms.allowEditCards) return;
        e.preventDefault();
        openCreateCardModal({ connectFromNodeId: selectedNodeId });
        return;
      }
      if (keyLower === 'n' && !e.shiftKey) {
        if (!perms.allowEditCards) return;
        e.preventDefault();
        openCreateCardModal({ cardType: 'task' });
        return;
      }
      if (keyLower === 'r' && !e.shiftKey) {
        if (!perms.allowEditCards) return;
        e.preventDefault();
        openCreateCardModal({ cardType: 'research' });
        return;
      }
      if (keyLower === 'h' && !e.shiftKey) {
        if (!perms.allowEditCards) return;
        e.preventDefault();
        openCreateCardModal({ cardType: 'organize' });
        return;
      }
      if (keyLower === 'm' && !e.shiftKey) {
        if (!perms.allowEditCards) return;
        e.preventDefault();
        openCreateCardModal({ cardType: 'milestone' });
        return;
      }
      if (keyLower === 'g' && !e.shiftKey) {
        if (!perms.allowEditCards) return;
        e.preventDefault();
        openCreateCardModal({ cardType: 'decision' });
        return;
      }
      if (keyLower === 'o' && !e.shiftKey) {
        if (!perms.allowEditCards) return;
        e.preventDefault();
        openCreateCardModal({ cardType: 'note' });
        return;
      }

      // Quick status keys (1-4 & Space) when a card is selected
      if (selectedNodeId && (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4')) {
        if (!canInteractive) return;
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
        if (!canInteractive) return;
        e.preventDefault();
        cycleCardStatus(selectedNodeId);
        return;
      }

      // Workspace & View shortcuts
      if (e.key === '\\') {
        if (isShared) return;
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
        if (perms.allowedViews !== 'both') return;
        e.preventDefault();
        setViewMode(viewMode === 'diagram' ? 'board' : 'diagram');
        return;
      }
      if (keyLower === 't' && !e.shiftKey) {
        if (perms.themeMode !== 'user') return;
        e.preventDefault();
        toggleDarkMode();
        return;
      }
      if (keyLower === 'l') {
        if (!perms.allowEditCards) return;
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
        if (!perms.allowPanAndZoom) return;
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('flowgrid:fit-view'));
        return;
      }
      if (e.key === '/') {
        if (!perms.showSearchAndFilters) return;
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
        (inspectorOpen || selectedNodeId || selectedEdgeId)
      ) {
        if (inspectorOpen) {
          setInspectorOpen(false);
        } else {
          setSelectedNodeId(null);
          setSelectedEdgeId(null);
        }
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
    createCardModal,
    shareModalOpen,
    storageModalOpen,
    shareBootState.status,
    isShared,
    perms,
    selectedNodeId,
    selectedEdgeId,
    inspectorOpen,
    viewMode,
    layoutDirection,
    activeProject,
    handleToggleSidebar,
    handleToggleFullscreen,
    undo,
    redo,
    copyCard,
    cutCard,
    pasteCard,
    duplicateCard,
    deleteCard,
    deleteSelectedNodes,
    deleteEdge,
    selectAllNodes,
    navigateCard,
    requestTitleFocus,
    openCreateCardModal,
    updateCardData,
    nudgeCard,
    cycleCardStatus,
    setSelectedNodeId,
    setSelectedEdgeId,
    setInspectorOpen,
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

  if (deviceBootState.status !== 'idle') {
    const providerLabel = deviceBootState.provider
      ? PROVIDER_LABELS[deviceBootState.provider]
      : 'Cloud Storage';

    return (
      <div className="flex h-dvh w-screen items-center justify-center bg-slate-50 p-4 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-2xl dark:border-slate-700/80 dark:bg-slate-900 dark:ring-1 dark:ring-white/5">
          {deviceBootState.status === 'prompt' && (
            <form onSubmit={handleUnlockDeviceSubmit} className="text-left">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                <Smartphone className="h-6 w-6" />
              </div>
              <h2 className="font-display text-center text-base font-bold text-slate-900 dark:text-white">
                Connect This Device to MizWork
              </h2>
              <p className="mt-1 text-center text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Enter the security PIN from your first device to unlock your{' '}
                <strong className="text-slate-700 dark:text-slate-200">{providerLabel}</strong>{' '}
                storage and automatically sync your workspaces &amp; projects.
              </p>
              <input
                type="password"
                autoFocus
                value={devicePinInput}
                onChange={(e) => {
                  setDevicePinInput(e.target.value);
                  setDevicePinError(null);
                }}
                placeholder="Enter security PIN / passcode..."
                className="mt-4 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:bg-slate-900"
              />
              {devicePinError && (
                <p className="mt-2 text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {devicePinError}
                </p>
              )}
              <div className="mt-4 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleDismissDeviceBoot}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-700"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={unlockingDevice || !devicePinInput.trim()}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
                >
                  {unlockingDevice ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="h-3.5 w-3.5" />
                  )}
                  Unlock &amp; Sync Workspace
                </button>
              </div>
            </form>
          )}

          {deviceBootState.status === 'expired' && (
            <>
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
                <Clock className="h-6 w-6" />
              </div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Device Login Link Expired
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                This {providerLabel} device login kit has expired. Open{' '}
                <strong>Storage Settings → Link Another Device</strong> on your connected device to
                generate a fresh QR code or link.
              </p>
              <button
                type="button"
                onClick={handleDismissDeviceBoot}
                className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 dark:hover:bg-indigo-500"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Open MizWork
              </button>
            </>
          )}

          {deviceBootState.status === 'error' && (
            <>
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
                <AlertCircle className="h-6 w-6" />
              </div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Invalid Device Login Link
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {deviceBootState.message || 'This device sync link appears incomplete or damaged.'}
              </p>
              <button
                type="button"
                onClick={handleDismissDeviceBoot}
                className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 dark:hover:bg-indigo-500"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Open MizWork
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  if (shareBootState.status !== 'idle') {
    return (
      <div className="flex h-dvh w-screen items-center justify-center bg-slate-50 p-4 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-2xl dark:border-slate-800 dark:bg-slate-900">
          {shareBootState.status === 'loading' && (
            <>
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                <Share2 className="h-6 w-6 animate-pulse" />
              </div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Opening Shared MizWork Project...
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Fetching workflow and verifying owner permissions safely.
              </p>
            </>
          )}

          {shareBootState.status === 'passcode' && (
            <form onSubmit={handleUnlockPasscodeSubmit} className="text-left">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                <Lock className="h-6 w-6" />
              </div>
              <h2 className="font-display text-center text-base font-bold text-slate-900 dark:text-white">
                Passcode Protected Project
              </h2>
              <p className="mt-1 text-center text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {shareBootState.projectName ? (
                  <>
                    Enter the passcode to open{' '}
                    <strong className="text-slate-700 dark:text-slate-200">
                      {shareBootState.projectName}
                    </strong>
                    .
                  </>
                ) : (
                  'Enter the passcode set by the project owner to continue.'
                )}
              </p>
              <input
                type="password"
                autoFocus
                value={passcodeInput}
                onChange={(e) => setPasscodeInput(e.target.value)}
                placeholder="Enter share passcode..."
                className="mt-4 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-indigo-400 dark:focus:bg-slate-900"
              />
              {passcodeError && (
                <p className="mt-2 text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {passcodeError}
                </p>
              )}
              <div className="mt-4 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleExitSharedView}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-700"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  My MizWork
                </button>
                <button
                  type="submit"
                  disabled={unlockingShare || !passcodeInput.trim()}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
                >
                  {unlockingShare && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Unlock Project
                </button>
              </div>
            </form>
          )}

          {shareBootState.status === 'revoked' && (
            <>
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
                <Ban className="h-6 w-6" />
              </div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Share Access Revoked
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {shareBootState.message ||
                  'The project owner turned off access for this share link.'}
              </p>
              <button
                type="button"
                onClick={handleExitSharedView}
                className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 dark:hover:bg-indigo-500"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Open My MizWork
              </button>
            </>
          )}

          {shareBootState.status === 'error' && (
            <>
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
                <AlertCircle className="h-6 w-6" />
              </div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Unable to Open Share Link
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {shareBootState.message || 'This share link appears incomplete or damaged.'}
              </p>
              <button
                type="button"
                onClick={handleExitSharedView}
                className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 dark:hover:bg-indigo-500"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Open My MizWork
              </button>
            </>
          )}

          {shareBootState.status === 'expired' && (
            <>
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
                <Clock className="h-6 w-6" />
              </div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Share Link Expired
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Access to{' '}
                <strong className="text-slate-700 dark:text-slate-200">
                  {shareBootState.projectName || 'this project'}
                </strong>{' '}
                expired{shareBootState.expiresAt ? ` on ${shareBootState.expiresAt.slice(0, 10)}` : ''}.
                Ask the owner for a fresh share link.
              </p>
              <button
                type="button"
                onClick={handleExitSharedView}
                className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 dark:hover:bg-indigo-500"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Open My MizWork
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh w-screen overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {!isShared && (
        <Sidebar
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          onOpenModal={(state) => setModalState(state)}
          onRequestConfirm={(req) => setConfirmState(req)}
          onOpenStorageSettings={() => setStorageModalOpen(true)}
          showInstallAction={showInstallAction}
          onInstallApp={handleInstallApp}
        />
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          onToggleSidebar={() => setSidebarOpen((v) => !v)}
          onEditActiveProject={handleEditActiveProject}
          onOpenShare={() => setShareModalOpen(true)}
          onOpenStorageSettings={() => setStorageModalOpen(true)}
          onRefreshLiveShare={() => void syncLiveSessionFromOrigin(true)}
          onExitSharedView={handleExitSharedView}
          onSaveSharedCopy={handleSaveSharedCopy}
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

      <CreateCardModal />

      <ShareProjectModal
        open={shareModalOpen && !isShared}
        onClose={() => setShareModalOpen(false)}
        onOpenStorageSettings={() => setStorageModalOpen(true)}
      />

      <StorageSettingsModal
        open={storageModalOpen && !isShared}
        onClose={() => setStorageModalOpen(false)}
        onWithSuppressedSync={handleWithSuppressedSync}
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
        onOpenShare={() => setShareModalOpen(true)}
        onOpenStorageSettings={() => setStorageModalOpen(true)}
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
