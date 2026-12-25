import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Share2,
  Smartphone,
} from 'lucide-react';
import {
  initGlobalAnimationListeners,
  releaseAnimationLock,
  setAnimationLock,
} from './store/useAnimationStore';
import { useSharedBookmarksStore } from './store/useSharedBookmarksStore';
import { useStorageStore } from './store/useStorageStore';
import { useWorkflowStore } from './store/useWorkflowStore';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { DiagramCanvas } from './components/DiagramCanvas';
import { CardInspector } from './components/CardInspector';
import { CreateCardModal } from './components/CreateCardModal';
import { CreateModal, type ModalState } from './components/CreateModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import { ToastContainer } from './components/ToastContainer';
import { AppLockOverlay } from './components/AppLockOverlay';
import type { AccountModalTab } from './components/AccountLoginModal';
import type { OfflineCloudDiffItem } from './components/OfflineSyncConfirmModal';
import {
  isOnboardingCompleted,
  WelcomeOnboardingModal,
} from './components/WelcomeOnboardingModal';

const BoardView = lazy(() =>
  import('./components/BoardView').then((m) => ({ default: m.BoardView }))
);
const ShortcutsModal = lazy(() =>
  import('./components/ShortcutsModal').then((m) => ({ default: m.ShortcutsModal }))
);
const CommandPalette = lazy(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const InstallAppModal = lazy(() =>
  import('./components/InstallAppModal').then((m) => ({ default: m.InstallAppModal }))
);
const ShareProjectModal = lazy(() =>
  import('./components/ShareProjectModal').then((m) => ({ default: m.ShareProjectModal }))
);
const StorageSettingsModal = lazy(() =>
  import('./components/StorageSettingsModal').then((m) => ({ default: m.StorageSettingsModal }))
);
const AccountLoginModal = lazy(() =>
  import('./components/AccountLoginModal').then((m) => ({ default: m.AccountLoginModal }))
);
const OfflineSyncConfirmModal = lazy(() =>
  import('./components/OfflineSyncConfirmModal').then((m) => ({
    default: m.OfflineSyncConfirmModal,
  }))
);
import { usePwaInstall } from './hooks/usePwaInstall';
import {
  applyAttributeLocalization,
  startAttributeLocalizationObserver,
} from './i18n/attributeLocalizer';
import { getFirebaseLiveFeedDataPath } from './storage/adapters/firebaseAdapter';
import {
  requestGoogleDriveOAuthToken,
  revokeGoogleDriveToken,
} from './storage/adapters/googleDriveAdapter';
import { isApproveLinkHash, normalizeApprovalCode } from './storage/deviceApproval';
import { connectDeviceFromPayload } from './storage/deviceConnect';
import { syncCurrentDeviceHeartbeat } from './storage/deviceRegistry';
import {
  clearOfflineSyncQueue,
  isNavigatorOnline,
  readOfflineSyncQueue,
  writeOfflineSyncQueue,
  type OfflineDeletedProjectMeta,
} from './storage/offlineSyncQueue';
import {
  formatProviderError,
  getStorageAdapter,
  isProviderConfigured,
  needsSessionReauth,
  openLiveShareByPointer,
  saveLiveSharedProject,
} from './storage/storageManager';
import type { StorageProviderType } from './types/storage';
import type { Project, TaskStatus, Workspace } from './types/workflow';
import { isAppLockedRightNow } from './utils/appLock';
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
  const [storageInitialTab, setStorageInitialTab] = useState<StorageProviderType | undefined>(
    undefined
  );
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accountInitialTab, setAccountInitialTab] = useState<AccountModalTab | undefined>(
    undefined
  );
  const [pendingApproveCode, setPendingApproveCode] = useState<string | undefined>(undefined);
  const [appLocked, setAppLocked] = useState<boolean>(() => isAppLockedRightNow());
  const [welcomeOpen, setWelcomeOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    if (isOnboardingCompleted()) return false;
    const h = window.location.hash;
    if (isAnyShareHash(h) || isDeviceLinkHash(h) || isApproveLinkHash(h)) return false;
    return useStorageStore.getState().provider === 'local';
  });
  const [passcodeInput, setPasscodeInput] = useState('');
  const [unlockingShare, setUnlockingShare] = useState(false);
  const [passcodeError, setPasscodeError] = useState<string | null>(null);
  const liveRawPasscodeRef = useRef<string | undefined>(undefined);
  const [devicePinInput, setDevicePinInput] = useState('');
  const [showDevicePin, setShowDevicePin] = useState(false);
  const [deviceRemember, setDeviceRemember] = useState(true);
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
  const syncedProjectsMetaRef = useRef<
    Map<
      string,
      {
        updatedAt: string;
        syncOrigin?: 'local' | 'cloud';
        name: string;
        color: string;
        cardCount: number;
      }
    >
  >(new Map());
  const syncBaselineReadyRef = useRef(false);
  // Online live-sync queue (used only while online)
  const dirtyProjectIdsRef = useRef<Set<string>>(new Set());
  const deletedProjectIdsRef = useRef<Set<string>>(new Set());
  const workspacesDirtyRef = useRef(false);
  // Persistent offline cloud-only confirmation queue (NEVER includes local-only projects)
  const offlineCloudDirtyIdsRef = useRef<Set<string>>(new Set());
  const offlineCloudDeletedIdsRef = useRef<Set<string>>(new Set());
  const offlineCloudDeletedMetaRef = useRef<Record<string, OfflineDeletedProjectMeta>>({});
  const offlineCloudBaselineRef = useRef<Record<string, string>>({});
  const offlineCloudWorkspacesDirtyRef = useRef(false);
  const offlineReviewRunningRef = useRef(false);
  const offlinePromptOpenRef = useRef(false);
  const [offlineSyncPrompt, setOfflineSyncPrompt] = useState<{
    items: OfflineCloudDiffItem[];
    workspacesDirty: boolean;
    remoteProjects: Project[];
    remoteWorkspaces: Workspace[];
    provider: Exclude<StorageProviderType, 'local'>;
  } | null>(null);
  const [offlineSyncBusy, setOfflineSyncBusy] = useState<'sync' | 'discard' | null>(null);
  const ownerFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ownerFlushingRef = useRef(false);
  const ownerPullingRef = useRef(false);
  const visitorPullingRef = useRef(false);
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
  const viewOnlyMode = useWorkflowStore((s) => s.viewOnlyMode);
  const toggleViewOnlyMode = useWorkflowStore((s) => s.toggleViewOnlyMode);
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
  const gdriveClientId = useStorageStore((s) => s.gdrive.clientId);
  const gdriveTokenExpiresAt = useStorageStore((s) => s.gdrive.tokenExpiresAt);
  const gdriveUserEmail = useStorageStore((s) => s.gdrive.userEmail);
  const updateGoogleDriveConfig = useStorageStore((s) => s.updateGoogleDriveConfig);
  const clearAllCredentials = useStorageStore((s) => s.clearAllCredentials);
  const setSyncState = useStorageStore((s) => s.setSyncState);
  const setOnlineStatus = useStorageStore((s) => s.setOnlineStatus);
  const setPendingOfflineCount = useStorageStore((s) => s.setPendingOfflineCount);
  const getStorageConfig = useStorageStore((s) => s.getConfig);
  const loadSharedBookmarks = useSharedBookmarksStore((s) => s.loadBookmarks);
  const upsertSharedBookmark = useSharedBookmarksStore((s) => s.upsertFromSession);
  const markSharedBookmarkStatus = useSharedBookmarksStore((s) => s.markStatusByHash);

  const perms = getEffectivePermissions(sharedSession, viewOnlyMode);
  const isShared = Boolean(sharedSession);

  useEffect(() => {
    offlinePromptOpenRef.current = Boolean(offlineSyncPrompt);
  }, [offlineSyncPrompt]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId),
    [projects, activeProjectId]
  );

  // Load encrypted local shared bookmarks vault on boot
  useEffect(() => {
    void loadSharedBookmarks();
  }, [loadSharedBookmarks]);

  const persistOwnerQueue = useCallback(() => {
    const prov = useStorageStore.getState().provider;
    const count = writeOfflineSyncQueue({
      provider: prov,
      dirtyProjectIds: offlineCloudDirtyIdsRef.current,
      deletedProjectIds: offlineCloudDeletedIdsRef.current,
      deletedProjectMeta: offlineCloudDeletedMetaRef.current,
      baselineUpdatedAt: offlineCloudBaselineRef.current,
      workspacesDirty: offlineCloudWorkspacesDirtyRef.current,
    });
    setPendingOfflineCount(count);
    return count;
  }, [setPendingOfflineCount]);

  // Notify user immediately if browser localStorage hits quota limits (never fail silently)
  useEffect(() => {
    let lastNotifiedAt = 0;
    const onQuotaError = () => {
      const now = Date.now();
      if (now - lastNotifiedAt < 15_000) return;
      lastNotifiedAt = now;
      const lang = useWorkflowStore.getState().language;
      addToast({
        message:
          lang === 'bn'
            ? 'ব্রাউজারের লোকাল স্টোরেজ পূর্ণ! ডেটা সুরক্ষিত রাখতে প্রজেক্ট JSON এক্সপোর্ট করুন বা ক্লাউড স্টোরেজ যুক্ত করুন।'
            : 'Browser local storage is full! Export JSON backup or connect cloud storage to avoid losing edits.',
        type: 'error',
      });
    };
    window.addEventListener('mizwork:storage-quota-error', onQuotaError);
    return () => window.removeEventListener('mizwork:storage-quota-error', onQuotaError);
  }, [addToast]);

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
        accountModalOpen ||
        welcomeOpen ||
        appLocked ||
        sidebarOpen ||
        Boolean(offlineSyncPrompt) ||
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
    accountModalOpen,
    welcomeOpen,
    appLocked,
    sidebarOpen,
    offlineSyncPrompt,
    shareBootState.status,
    deviceBootState.status,
  ]);

  useEffect(() => {
    return () => {
      releaseAnimationLock('inspector-open');
      releaseAnimationLock('overlay-open');
    };
  }, []);

  const refreshOwnerSyncBaseline = useCallback(() => {
    const state = useWorkflowStore.getState();
    const nextMap = new Map<
      string,
      {
        updatedAt: string;
        syncOrigin?: 'local' | 'cloud';
        name: string;
        color: string;
        cardCount: number;
      }
    >();
    for (const p of state.projects) {
      nextMap.set(p.id, {
        updatedAt: p.updatedAt,
        syncOrigin: p.syncOrigin,
        name: p.name,
        color: p.color,
        cardCount: p.nodes.length,
      });
    }
    syncedProjectsMetaRef.current = nextMap;
    prevWorkspacesSignatureRef.current = JSON.stringify(
      state.workspaces.map((w) => ({
        id: w.id,
        name: w.name,
        icon: w.icon,
        color: w.color,
        description: w.description,
      }))
    );
    syncBaselineReadyRef.current = true;
  }, []);

  const handleWithSuppressedSync = useCallback(
    (fn: () => void) => {
      suppressOwnerSyncRef.current = true;
      try {
        fn();
        refreshOwnerSyncBaseline();
      } finally {
        setTimeout(() => {
          refreshOwnerSyncBaseline();
          suppressOwnerSyncRef.current = false;
        }, 150);
      }
    },
    [refreshOwnerSyncBaseline]
  );

  const openLiveSessionFromHash = useCallback(
    async (hash: string, passcodeHash?: string, rawPasscode?: string) => {
      const decoded = decodeLiveShareHash(hash);
      if (!decoded.ok) {
        setShareBootState({ status: 'error', message: decoded.error });
        return;
      }

      const providerName = PROVIDER_LABELS[decoded.pointer.p];
      const res = await openLiveShareByPointer(decoded.pointer, passcodeHash, rawPasscode);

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
          void markSharedBookmarkStatus(hash, 'revoked', decoded.pointer);
          setShareBootState({
            status: 'revoked',
            projectName: res.projectName,
            providerName,
            message: res.message,
          });
          return;
        }

        if (res.status === 'expired') {
          void markSharedBookmarkStatus(hash, 'expired', decoded.pointer);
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
      if (rawPasscode) {
        liveRawPasscodeRef.current = rawPasscode;
      }
      lastWrittenVisitorTsRef.current = res.project.updatedAt;
      visitorDirtyUntilRef.current = 0;

      const liveSession = {
        sourceHash: hash,
        project: res.project,
        permissions: res.permissions,
        meta: res.meta,
        expired: false,
        mode: 'live' as const,
        livePointer: decoded.pointer,
        ...(passcodeHash ? { livePasscodeHash: passcodeHash } : {}),
        liveUpdatedAt: res.updatedAt,
        liveSupportsWriteBack: res.supportsWriteBack,
        liveSyncState: 'synced' as const,
      };
      enterSharedSession(liveSession);
      void upsertSharedBookmark(liveSession);
      setShareBootState({ status: 'idle' });
    },
    [enterSharedSession, exitSharedSession, upsertSharedBookmark, markSharedBookmarkStatus]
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
          void markSharedBookmarkStatus(hash, 'expired');
          setShareBootState({
            status: 'expired',
            projectName: res.project.name,
            expiresAt: res.meta.expiresAt,
          });
          return;
        }

        const snapshotSession = {
          sourceHash: hash,
          project: res.project,
          permissions: res.permissions,
          meta: res.meta,
          expired: false,
          mode: 'snapshot' as const,
        };
        enterSharedSession(snapshotSession);
        void upsertSharedBookmark(snapshotSession);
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
      } else if (isApproveLinkHash(hash)) {
        const code = normalizeApprovalCode(hash);
        if (code.length >= 6) {
          setPendingApproveCode(code);
          setAccountInitialTab('device_approve');
          setAccountModalOpen(true);
        }
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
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
  }, [
    enterSharedSession,
    exitSharedSession,
    openLiveSessionFromHash,
    upsertSharedBookmark,
    markSharedBookmarkStatus,
  ]);

  // Redirect directly to the owner's original share link when opening a saved encrypted shared bookmark
  const handleOpenSharedBookmark = useCallback(
    (sourceHash: string) => {
      if (typeof window === 'undefined' || !sourceHash) return;
      const normalizedHash = sourceHash.startsWith('#') ? sourceHash : `#${sourceHash}`;
      if (window.location.hash === normalizedHash) {
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      } else {
        window.location.hash = normalizedHash;
      }
    },
    []
  );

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
      const res = await connectDeviceFromPayload(unlocked.payload, handleWithSuppressedSync, {
        rememberCredentials: deviceRemember,
      });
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
        setStorageInitialTab('gdrive');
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
    liveRawPasscodeRef.current = undefined;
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
      const trimmed = passcodeInput.trim();
      const hash = await sha256Hex(trimmed);
      await openLiveSessionFromHash(shareBootState.pendingHash, hash, trimmed);
    } finally {
      setUnlockingShare(false);
    }
  };

  const syncLiveSessionFromOrigin = useCallback(
    async (manual = false) => {
      const cur = useWorkflowStore.getState().sharedSession;
      if (!cur || cur.mode !== 'live' || !cur.livePointer) return;
      if (visitorPullingRef.current && !manual) return;

      visitorPullingRef.current = true;
      try {
        const res = await openLiveShareByPointer(
          cur.livePointer,
          cur.livePasscodeHash,
          liveRawPasscodeRef.current
        );
        const stillSame =
          useWorkflowStore.getState().sharedSession?.sourceHash === cur.sourceHash;
        if (!stillSame) return;

        if (!res.ok) {
          if (res.status === 'revoked' || res.status === 'expired' || res.status === 'not_found') {
            if (res.status === 'revoked' || res.status === 'expired') {
              void markSharedBookmarkStatus(cur.sourceHash, res.status, cur.livePointer);
            }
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
        const updatedSession = useWorkflowStore.getState().sharedSession;
        if (updatedSession) {
          void upsertSharedBookmark(updatedSession);
        }
        setTimeout(() => {
          suppressVisitorWriteRef.current = false;
        }, 100);

        if (manual) {
          addToast({ message: 'Synced live project & permissions', type: 'info' });
        }
      } finally {
        visitorPullingRef.current = false;
      }
    },
    [
      exitSharedSession,
      updateLiveSharedSession,
      addToast,
      upsertSharedBookmark,
      markSharedBookmarkStatus,
    ]
  );

  // Real-time live visitor sync: native Firebase RTDB SSE stream + fast 2.5s poll + focus/visibility sync
  useEffect(() => {
    if (
      !isShared ||
      sharedSession?.mode !== 'live' ||
      !sharedSession.livePointer ||
      shareBootState.status !== 'idle'
    ) {
      return;
    }

    const pointer = sharedSession.livePointer;
    let cancelled = false;
    let eventSource: EventSource | null = null;
    let sseInitialSkipped = false;

    if (pointer.p === 'firebase' && typeof EventSource !== 'undefined') {
      try {
        const cleanBase = pointer.url.replace(/\/+$/, '');
        const streamUrl = `${cleanBase}/${getFirebaseLiveFeedDataPath(pointer.t)}.json`;
        eventSource = new EventSource(streamUrl);
        const handleStreamEvent = () => {
          if (!sseInitialSkipped) {
            sseInitialSkipped = true;
            return;
          }
          if (!cancelled) {
            void syncLiveSessionFromOrigin(false);
          }
        };
        eventSource.addEventListener('put', handleStreamEvent);
        eventSource.addEventListener('patch', handleStreamEvent);
      } catch {
        // Fallback to fast polling below if SSE is blocked
      }
    }

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncLiveSessionFromOrigin(false);
      }
    }, 2_500);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void syncLiveSessionFromOrigin(false);
      }
    };
    const onFocusOrOnline = () => {
      void syncLiveSessionFromOrigin(false);
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocusOrOnline);
    window.addEventListener('online', onFocusOrOnline);

    return () => {
      cancelled = true;
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocusOrOnline);
      window.removeEventListener('online', onFocusOrOnline);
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

      const res = await saveLiveSharedProject(
        pointer,
        latestProj,
        passcodeHash,
        liveRawPasscodeRef.current
      );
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

  const clearOfflineCloudQueueRefs = useCallback(() => {
    offlineCloudDirtyIdsRef.current.clear();
    offlineCloudDeletedIdsRef.current.clear();
    offlineCloudDeletedMetaRef.current = {};
    offlineCloudBaselineRef.current = {};
    offlineCloudWorkspacesDirtyRef.current = false;
    clearOfflineSyncQueue();
    setPendingOfflineCount(0);
  }, [setPendingOfflineCount]);

  // Check cloud storage for mismatches on offline-modified CLOUD projects and ask user to confirm or discard
  const prepareOfflineCloudReview = useCallback(async () => {
    if (offlineReviewRunningRef.current || offlinePromptOpenRef.current) return;
    if (!isNavigatorOnline()) return;
    if (useWorkflowStore.getState().sharedSession) return;

    const latestCfg = useStorageStore.getState().getConfig();
    const latestAdapter = getStorageAdapter(latestCfg.provider);
    if (
      latestCfg.provider === 'local' ||
      !latestAdapter ||
      !isProviderConfigured(latestCfg)
    ) {
      return;
    }

    const dirtyIds = Array.from(offlineCloudDirtyIdsRef.current);
    const deletedIds = Array.from(offlineCloudDeletedIdsRef.current);
    const wsDirty = offlineCloudWorkspacesDirtyRef.current;

    if (dirtyIds.length === 0 && deletedIds.length === 0 && !wsDirty) {
      return;
    }

    offlineReviewRunningRef.current = true;
    try {
      const [remoteProjects, remoteWorkspaces] = await Promise.all([
        latestAdapter.listProjects(latestCfg),
        latestAdapter.listWorkspaces
          ? latestAdapter.listWorkspaces(latestCfg).catch(() => [])
          : Promise.resolve([]),
      ]);

      const remoteById = new Map<string, Project>();
      for (const rp of remoteProjects) {
        if (rp && typeof rp.id === 'string' && rp.id.trim()) {
          remoteById.set(rp.id.trim(), rp);
        }
      }

      const wfState = useWorkflowStore.getState();
      const items: OfflineCloudDiffItem[] = [];

      for (const projId of dirtyIds) {
        const localProj = wfState.projects.find((p) => p.id === projId);
        // Only cloud-origin projects belong in this confirmation flow
        if (!localProj || localProj.syncOrigin !== 'cloud' || localProj.lockedReadOnly) {
          offlineCloudDirtyIdsRef.current.delete(projId);
          continue;
        }
        const remoteProj = remoteById.get(projId);
        // Skip only if remote copy already has the exact same timestamp and card count
        if (
          remoteProj &&
          remoteProj.updatedAt === localProj.updatedAt &&
          remoteProj.nodes.length === localProj.nodes.length
        ) {
          offlineCloudDirtyIdsRef.current.delete(projId);
          continue;
        }
        const baselineTs = offlineCloudBaselineRef.current[projId];
        const cloudAlsoChanged = Boolean(
          baselineTs && remoteProj?.updatedAt && remoteProj.updatedAt !== baselineTs
        );
        items.push({
          projectId: projId,
          name: localProj.name,
          color: localProj.color || '#6366f1',
          changeType: 'modified',
          localCardCount: localProj.nodes.length,
          cloudCardCount: remoteProj ? remoteProj.nodes.length : null,
          localUpdatedAt: localProj.updatedAt,
          cloudUpdatedAt: remoteProj?.updatedAt,
          cloudAlsoChanged,
        });
      }

      for (const delId of deletedIds) {
        const remoteProj = remoteById.get(delId);
        if (!remoteProj) {
          // Already gone from cloud too
          offlineCloudDeletedIdsRef.current.delete(delId);
          continue;
        }
        const meta = offlineCloudDeletedMetaRef.current[delId];
        items.push({
          projectId: delId,
          name: meta?.name || remoteProj.name,
          color: meta?.color || remoteProj.color || '#6366f1',
          changeType: 'deleted',
          localCardCount: 0,
          cloudCardCount: remoteProj.nodes.length,
          localUpdatedAt: meta?.deletedAt,
          cloudUpdatedAt: remoteProj.updatedAt,
        });
      }

      persistOwnerQueue();

      if (items.length === 0 && !wsDirty) {
        clearOfflineCloudQueueRefs();
        setSyncState('synced', null);
        return;
      }

      setOfflineSyncPrompt({
        items,
        workspacesDirty: wsDirty,
        remoteProjects,
        remoteWorkspaces,
        provider: latestCfg.provider as Exclude<StorageProviderType, 'local'>,
      });
    } catch {
      // If cloud fetch fails right as connection flickers back, stay queued and retry on next online/focus
    } finally {
      offlineReviewRunningRef.current = false;
    }
  }, [persistOwnerQueue, clearOfflineCloudQueueRefs, setSyncState]);

  const handleConfirmOfflineCloudSync = useCallback(async () => {
    const prompt = offlineSyncPrompt;
    if (!prompt) return;

    const latestCfg = useStorageStore.getState().getConfig();
    const latestAdapter = getStorageAdapter(latestCfg.provider);
    if (
      latestCfg.provider === 'local' ||
      !latestAdapter ||
      !isProviderConfigured(latestCfg)
    ) {
      setOfflineSyncPrompt(null);
      return;
    }

    setOfflineSyncBusy('sync');
    setSyncState('syncing', null);
    try {
      const wfState = useWorkflowStore.getState();
      const wsById = new Map(wfState.workspaces.map((w) => [w.id, w]));
      const pushedProjectIds: string[] = [];
      const pushedWorkspaceIds = new Set<string>();

      for (const item of prompt.items) {
        if (item.changeType === 'modified') {
          const proj = wfState.projects.find((p) => p.id === item.projectId);
          if (!proj || proj.syncOrigin !== 'cloud' || proj.lockedReadOnly) continue;
          const ws = wsById.get(proj.workspaceId);
          const enrichedProj = ws
            ? {
                ...proj,
                workspaceMeta: {
                  id: ws.id,
                  name: ws.name,
                  icon: ws.icon,
                  color: ws.color,
                  description: ws.description,
                },
              }
            : proj;
          await latestAdapter.saveProject(latestCfg, enrichedProj);
          syncedProjectsMetaRef.current.set(proj.id, {
            updatedAt: proj.updatedAt,
            syncOrigin: 'cloud',
            name: proj.name,
            color: proj.color,
            cardCount: proj.nodes.length,
          });
          pushedProjectIds.push(proj.id);
          pushedWorkspaceIds.add(proj.workspaceId);
        } else if (item.changeType === 'deleted') {
          await latestAdapter.deleteProject(latestCfg, item.projectId);
          syncedProjectsMetaRef.current.delete(item.projectId);
        }
      }

      if (
        (prompt.workspacesDirty || pushedProjectIds.length > 0 || prompt.items.some((i) => i.changeType === 'deleted')) &&
        latestAdapter.saveWorkspaces
      ) {
        const cloudWorkspaces = useWorkflowStore
          .getState()
          .workspaces.filter((w) => w.syncOrigin === 'cloud' || pushedWorkspaceIds.has(w.id));
        if (cloudWorkspaces.length > 0) {
          await latestAdapter.saveWorkspaces(latestCfg, cloudWorkspaces);
        }
      }

      clearOfflineCloudQueueRefs();
      handleWithSuppressedSync(() => {
        if (pushedProjectIds.length > 0) {
          useWorkflowStore
            .getState()
            .markSyncedToCloud(prompt.provider, {
              projectIds: pushedProjectIds,
              workspaceIds: Array.from(pushedWorkspaceIds),
            });
        }
      });

      setOfflineSyncPrompt(null);
      setSyncState('synced', null);
      const lang = useWorkflowStore.getState().language;
      addToast({
        message:
          lang === 'bn'
            ? `অফলাইনে পরিবর্তিত ক্লাউড প্রজেক্টগুলো ${PROVIDER_LABELS[prompt.provider]}-এ সিঙ্ক হয়েছে`
            : `Synced confirmed offline changes to ${PROVIDER_LABELS[prompt.provider]}`,
        type: 'success',
      });
    } catch (err) {
      const msg = formatProviderError(err, 'Failed to sync offline cloud changes.');
      setSyncState('error', msg);
      addToast({ message: msg, type: 'error' });
    } finally {
      setOfflineSyncBusy(null);
    }
  }, [
    offlineSyncPrompt,
    clearOfflineCloudQueueRefs,
    handleWithSuppressedSync,
    setSyncState,
    addToast,
  ]);

  const handleCancelOfflineCloudSync = useCallback(async () => {
    const prompt = offlineSyncPrompt;
    if (!prompt) return;

    setOfflineSyncBusy('discard');
    try {
      const targetProjectIds = prompt.items.map((item) => item.projectId);
      handleWithSuppressedSync(() => {
        useWorkflowStore.getState().restoreCloudProjectsFromRemote(
          targetProjectIds,
          prompt.remoteProjects,
          {
            remoteWorkspaces: prompt.remoteWorkspaces,
            provider: prompt.provider,
          }
        );
      });

      clearOfflineCloudQueueRefs();
      setOfflineSyncPrompt(null);
      setSyncState('synced', null);
      const lang = useWorkflowStore.getState().language;
      addToast({
        message:
          lang === 'bn'
            ? 'অফলাইন পরিবর্তন বাতিল করে ক্লাউডের মূল ভার্সন ফিরিয়ে আনা হয়েছে (লোকাল প্রজেক্ট অপরিবর্তিত রয়েছে)'
            : 'Discarded offline cloud edits and restored cloud versions (local projects untouched)',
        type: 'info',
      });
    } finally {
      setOfflineSyncBusy(null);
    }
  }, [
    offlineSyncPrompt,
    handleWithSuppressedSync,
    clearOfflineCloudQueueRefs,
    setSyncState,
    addToast,
  ]);

  // Online Owner Auto-Push Flush (only runs when online; offline cloud edits ALWAYS wait for user confirmation!)
  const flushPendingOwnerChanges = useCallback(
    async () => {
      if (ownerFlushingRef.current || offlinePromptOpenRef.current) return;
      if (ownerFlushTimerRef.current !== null) {
        clearTimeout(ownerFlushTimerRef.current);
        ownerFlushTimerRef.current = null;
      }

      const latestCfg = useStorageStore.getState().getConfig();
      const latestAdapter = getStorageAdapter(latestCfg.provider);
      if (
        latestCfg.provider === 'local' ||
        !latestCfg.autoSync ||
        !latestAdapter ||
        !isProviderConfigured(latestCfg) ||
        useWorkflowStore.getState().sharedSession
      ) {
        return;
      }

      const dirtyIds = Array.from(dirtyProjectIdsRef.current);
      const deleteIds = Array.from(deletedProjectIdsRef.current);
      const wsDirty = workspacesDirtyRef.current;
      const totalQueued = dirtyIds.length + deleteIds.length + (wsDirty ? 1 : 0);

      if (totalQueued === 0) return;

      // If browser just went offline, move cloud-origin items into the persistent offline confirmation queue!
      if (!isNavigatorOnline()) {
        const wfState = useWorkflowStore.getState();
        for (const id of dirtyIds) {
          const p = wfState.projects.find((proj) => proj.id === id);
          if (p && p.syncOrigin === 'cloud' && !p.lockedReadOnly) {
            offlineCloudDirtyIdsRef.current.add(id);
          }
        }
        for (const id of deleteIds) {
          offlineCloudDeletedIdsRef.current.add(id);
        }
        if (wsDirty) offlineCloudWorkspacesDirtyRef.current = true;
        dirtyProjectIdsRef.current.clear();
        deletedProjectIdsRef.current.clear();
        workspacesDirtyRef.current = false;
        persistOwnerQueue();
        setSyncState('offline', null);
        return;
      }

      ownerFlushingRef.current = true;
      dirtyProjectIdsRef.current.clear();
      deletedProjectIdsRef.current.clear();
      workspacesDirtyRef.current = false;
      setSyncState('syncing', null);

      try {
        const wfState = useWorkflowStore.getState();
        const wsById = new Map(wfState.workspaces.map((w) => [w.id, w]));
        const pushedProjectIds: string[] = [];
        const pushedWorkspaceIds = new Set<string>();

        for (const projId of dirtyIds) {
          const proj = wfState.projects.find((p) => p.id === projId);
          if (!proj || proj.lockedReadOnly || proj.syncOrigin === 'local') continue;
          const ws = wsById.get(proj.workspaceId);
          const enrichedProj = ws
            ? {
                ...proj,
                workspaceMeta: {
                  id: ws.id,
                  name: ws.name,
                  icon: ws.icon,
                  color: ws.color,
                  description: ws.description,
                },
              }
            : proj;
          await latestAdapter.saveProject(latestCfg, enrichedProj);
          syncedProjectsMetaRef.current.set(proj.id, {
            updatedAt: proj.updatedAt,
            syncOrigin: 'cloud',
            name: proj.name,
            color: proj.color,
            cardCount: proj.nodes.length,
          });
          pushedProjectIds.push(proj.id);
          pushedWorkspaceIds.add(proj.workspaceId);
        }

        for (const delId of deleteIds) {
          await latestAdapter.deleteProject(latestCfg, delId);
          syncedProjectsMetaRef.current.delete(delId);
        }

        if (
          (wsDirty || pushedProjectIds.length > 0 || deleteIds.length > 0) &&
          latestAdapter.saveWorkspaces
        ) {
          await latestAdapter.saveWorkspaces(latestCfg, useWorkflowStore.getState().workspaces);
        }

        if (pushedProjectIds.length > 0) {
          suppressOwnerSyncRef.current = true;
          useWorkflowStore
            .getState()
            .markSyncedToCloud(
              latestCfg.provider as Exclude<typeof latestCfg.provider, 'local'>,
              {
                projectIds: pushedProjectIds,
                workspaceIds: Array.from(pushedWorkspaceIds),
              }
            );
          setTimeout(() => {
            suppressOwnerSyncRef.current = false;
          }, 80);
        }

        setSyncState('synced', null);
      } catch (err) {
        if (!isNavigatorOnline()) {
          // Network dropped mid-push: move cloud projects to persistent offline confirmation queue!
          const wfState = useWorkflowStore.getState();
          for (const id of dirtyIds) {
            const p = wfState.projects.find((proj) => proj.id === id);
            if (p && p.syncOrigin === 'cloud' && !p.lockedReadOnly) {
              offlineCloudDirtyIdsRef.current.add(id);
            }
          }
          for (const id of deleteIds) {
            offlineCloudDeletedIdsRef.current.add(id);
          }
          if (wsDirty) offlineCloudWorkspacesDirtyRef.current = true;
          persistOwnerQueue();
          setSyncState('offline', null);
        } else {
          dirtyIds.forEach((id) => dirtyProjectIdsRef.current.add(id));
          deleteIds.forEach((id) => deletedProjectIdsRef.current.add(id));
          if (wsDirty) workspacesDirtyRef.current = true;
          setSyncState('error', formatProviderError(err, 'Cloud auto-sync failed.'));
        }
      } finally {
        ownerFlushingRef.current = false;
        if (
          isNavigatorOnline() &&
          !offlinePromptOpenRef.current &&
          (dirtyProjectIdsRef.current.size > 0 ||
            deletedProjectIdsRef.current.size > 0 ||
            workspacesDirtyRef.current)
        ) {
          ownerFlushTimerRef.current = setTimeout(() => {
            ownerFlushTimerRef.current = null;
            void flushPendingOwnerChanges();
          }, 350);
        }
      }
    },
    [setSyncState, persistOwnerQueue]
  );

  const scheduleOwnerFlush = useCallback(
    (delayMs = 500) => {
      if (!isNavigatorOnline()) {
        persistOwnerQueue();
        setSyncState('offline', null);
        return;
      }
      if (ownerFlushingRef.current || offlinePromptOpenRef.current) return;
      if (ownerFlushTimerRef.current !== null) return;
      setSyncState('syncing', null);
      ownerFlushTimerRef.current = setTimeout(() => {
        ownerFlushTimerRef.current = null;
        void flushPendingOwnerChanges();
      }, delayMs);
    },
    [flushPendingOwnerChanges, setSyncState, persistOwnerQueue]
  );

  // Global reactive online/offline listener — works in BOTH Local and Cloud modes
  useEffect(() => {
    const handleOffline = () => {
      setOnlineStatus(false);
      persistOwnerQueue();
      const cfg = useStorageStore.getState().getConfig();
      const lang = useWorkflowStore.getState().language;
      if (cfg.provider !== 'local' && !useWorkflowStore.getState().sharedSession) {
        addToast({
          message:
            lang === 'bn'
              ? 'অফলাইন মোড চালু — লোকাল প্রজেক্ট স্বাভাবিকভাবে সেভ হবে, আর ক্লাউড প্রজেক্টে পরিবর্তন করলে নেট ফিরলে কনফার্মেশন দেখাবে'
              : 'Offline mode — local projects save normally; cloud project edits will ask for confirmation when back online',
          type: 'info',
        });
      }
    };

    const handleOnline = () => {
      setOnlineStatus(true);
      const hasOfflineCloudPending =
        offlineCloudDirtyIdsRef.current.size > 0 ||
        offlineCloudDeletedIdsRef.current.size > 0 ||
        offlineCloudWorkspacesDirtyRef.current;
      if (hasOfflineCloudPending) {
        void prepareOfflineCloudReview();
      } else if (
        dirtyProjectIdsRef.current.size > 0 ||
        deletedProjectIdsRef.current.size > 0 ||
        workspacesDirtyRef.current
      ) {
        void flushPendingOwnerChanges();
      }
    };

    setOnlineStatus(isNavigatorOnline());
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [setOnlineStatus, persistOwnerQueue, prepareOfflineCloudReview, flushPendingOwnerChanges, addToast]);

  // Hydrate persistent offline cloud queue whenever provider initializes or changes
  useEffect(() => {
    if (ownerFlushTimerRef.current !== null) {
      clearTimeout(ownerFlushTimerRef.current);
      ownerFlushTimerRef.current = null;
    }
    dirtyProjectIdsRef.current.clear();
    deletedProjectIdsRef.current.clear();
    workspacesDirtyRef.current = false;

    if (storageProvider === 'local') {
      offlineCloudDirtyIdsRef.current.clear();
      offlineCloudDeletedIdsRef.current.clear();
      offlineCloudDeletedMetaRef.current = {};
      offlineCloudBaselineRef.current = {};
      offlineCloudWorkspacesDirtyRef.current = false;
      setOfflineSyncPrompt(null);
      setPendingOfflineCount(0);
    } else {
      const savedQueue = readOfflineSyncQueue(storageProvider);
      offlineCloudDirtyIdsRef.current = new Set(savedQueue.dirtyProjectIds);
      offlineCloudDeletedIdsRef.current = new Set(savedQueue.deletedProjectIds);
      offlineCloudDeletedMetaRef.current = { ...savedQueue.deletedProjectMeta };
      offlineCloudBaselineRef.current = { ...savedQueue.baselineUpdatedAt };
      offlineCloudWorkspacesDirtyRef.current = savedQueue.workspacesDirty;
      const pending =
        savedQueue.dirtyProjectIds.length +
        savedQueue.deletedProjectIds.length +
        (savedQueue.workspacesDirty ? 1 : 0);
      setPendingOfflineCount(pending);
      if (pending > 0) {
        if (isNavigatorOnline()) {
          void prepareOfflineCloudReview();
        } else {
          setSyncState('offline', null);
        }
      }
    }
    refreshOwnerSyncBaseline();
  }, [
    storageProvider,
    refreshOwnerSyncBaseline,
    setPendingOfflineCount,
    prepareOfflineCloudReview,
    setSyncState,
  ]);

  // Detect project additions, edits, or deletions — keeping Local-Only projects separate from Cloud projects!
  useEffect(() => {
    if (
      isShared ||
      shareBootState.status !== 'idle' ||
      storageProvider === 'local' ||
      !autoSync
    ) {
      return;
    }

    if (!syncBaselineReadyRef.current || suppressOwnerSyncRef.current) {
      refreshOwnerSyncBaseline();
      return;
    }

    const cfg = getStorageConfig();
    const adapter = getStorageAdapter(cfg.provider);
    if (!adapter || !isProviderConfigured(cfg)) {
      return;
    }

    const onlineNow = isNavigatorOnline();
    const prevMap = syncedProjectsMetaRef.current;
    const currentIds = new Set<string>();
    let hasOnlineChanges = false;
    let hasOfflineCloudChanges = false;

    for (const proj of projects) {
      currentIds.add(proj.id);
      const prev = prevMap.get(proj.id);
      if (!prev) {
        // Brand-new project created
        prevMap.set(proj.id, {
          updatedAt: proj.updatedAt,
          syncOrigin: proj.syncOrigin,
          name: proj.name,
          color: proj.color,
          cardCount: proj.nodes.length,
        });
        // Local-only projects (created offline or explicitly marked 'local') NEVER auto-push or trigger cloud confirmation!
        if (!proj.lockedReadOnly && proj.syncOrigin !== 'local' && onlineNow) {
          dirtyProjectIdsRef.current.add(proj.id);
          deletedProjectIdsRef.current.delete(proj.id);
          hasOnlineChanges = true;
        }
      } else if (prev.updatedAt !== proj.updatedAt) {
        // Existing project modified
        const preEditUpdatedAt = prev.updatedAt;
        prevMap.set(proj.id, {
          updatedAt: proj.updatedAt,
          syncOrigin: proj.syncOrigin,
          name: proj.name,
          color: proj.color,
          cardCount: proj.nodes.length,
        });
        if (!proj.lockedReadOnly && proj.syncOrigin === 'cloud') {
          if (!onlineNow || offlineCloudDirtyIdsRef.current.has(proj.id) || offlinePromptOpenRef.current) {
            // Cloud project edited offline (or already awaiting offline confirmation) -> persist in offline cloud queue!
            if (!offlineCloudBaselineRef.current[proj.id]) {
              offlineCloudBaselineRef.current[proj.id] = preEditUpdatedAt;
            }
            offlineCloudDirtyIdsRef.current.add(proj.id);
            hasOfflineCloudChanges = true;
          } else {
            dirtyProjectIdsRef.current.add(proj.id);
            hasOnlineChanges = true;
          }
        }
      }
    }

    for (const [prevId, prevMeta] of Array.from(prevMap.entries())) {
      if (!currentIds.has(prevId)) {
        prevMap.delete(prevId);
        dirtyProjectIdsRef.current.delete(prevId);
        if (prevMeta.syncOrigin === 'cloud') {
          if (!onlineNow || offlinePromptOpenRef.current) {
            offlineCloudDirtyIdsRef.current.delete(prevId);
            offlineCloudDeletedIdsRef.current.add(prevId);
            offlineCloudDeletedMetaRef.current[prevId] = {
              name: prevMeta.name,
              color: prevMeta.color,
              cardCount: prevMeta.cardCount,
              deletedAt: new Date().toISOString(),
            };
            hasOfflineCloudChanges = true;
          } else {
            deletedProjectIdsRef.current.add(prevId);
            hasOnlineChanges = true;
          }
        }
      }
    }

    if (hasOfflineCloudChanges) {
      persistOwnerQueue();
      if (!onlineNow) {
        setSyncState('offline', null);
      }
    }
    if (hasOnlineChanges && onlineNow) {
      scheduleOwnerFlush(500);
    }
  }, [
    isShared,
    shareBootState.status,
    storageProvider,
    autoSync,
    projects,
    getStorageConfig,
    refreshOwnerSyncBaseline,
    persistOwnerQueue,
    setSyncState,
    scheduleOwnerFlush,
  ]);

  // Detect workspace additions, renames, color/icon edits, or deletions
  useEffect(() => {
    if (
      isShared ||
      shareBootState.status !== 'idle' ||
      storageProvider === 'local' ||
      !autoSync
    ) {
      return;
    }

    const sig = JSON.stringify(
      workspaces.map((w) => ({
        id: w.id,
        name: w.name,
        icon: w.icon,
        color: w.color,
        description: w.description,
      }))
    );

    if (prevWorkspacesSignatureRef.current === null || suppressOwnerSyncRef.current) {
      prevWorkspacesSignatureRef.current = sig;
      return;
    }
    if (prevWorkspacesSignatureRef.current === sig) return;
    prevWorkspacesSignatureRef.current = sig;

    const cfg = getStorageConfig();
    const adapter = getStorageAdapter(cfg.provider);
    if (!adapter || !isProviderConfigured(cfg)) return;

    const hasCloudWorkspace = workspaces.some((w) => w.syncOrigin === 'cloud');
    if (!isNavigatorOnline()) {
      if (hasCloudWorkspace) {
        offlineCloudWorkspacesDirtyRef.current = true;
        persistOwnerQueue();
        setSyncState('offline', null);
      }
      return;
    }

    workspacesDirtyRef.current = true;
    // For adapters without a dedicated workspaces table (Supabase/Custom API), re-push affected cloud projects so workspaceMeta stays synced
    if (!adapter.saveWorkspaces) {
      for (const p of useWorkflowStore.getState().projects) {
        if (!p.lockedReadOnly && p.syncOrigin === 'cloud') {
          dirtyProjectIdsRef.current.add(p.id);
        }
      }
    }
    scheduleOwnerFlush(500);
  }, [
    isShared,
    shareBootState.status,
    storageProvider,
    autoSync,
    workspaces,
    getStorageConfig,
    persistOwnerQueue,
    setSyncState,
    scheduleOwnerFlush,
  ]);

  // Real-time Multi-Device Live Pull (every 3.5s while visible + instant sync on tab focus/online + flush on hide)
  useEffect(() => {
    if (
      isShared ||
      shareBootState.status !== 'idle' ||
      storageProvider === 'local' ||
      !autoSync
    ) {
      return;
    }

    const pullCloudUpdates = async () => {
      if (
        !isNavigatorOnline() ||
        ownerPullingRef.current ||
        ownerFlushingRef.current ||
        offlinePromptOpenRef.current ||
        offlineReviewRunningRef.current ||
        offlineCloudDirtyIdsRef.current.size > 0 ||
        offlineCloudDeletedIdsRef.current.size > 0 ||
        offlineCloudWorkspacesDirtyRef.current ||
        dirtyProjectIdsRef.current.size > 0 ||
        deletedProjectIdsRef.current.size > 0 ||
        workspacesDirtyRef.current ||
        useWorkflowStore.getState().sharedSession
      ) {
        return;
      }

      const latestCfg = useStorageStore.getState().getConfig();
      const latestAdapter = getStorageAdapter(latestCfg.provider);
      if (
        latestCfg.provider === 'local' ||
        !latestCfg.autoSync ||
        !latestAdapter ||
        !isProviderConfigured(latestCfg)
      ) {
        return;
      }

      ownerPullingRef.current = true;
      try {
        const [remoteProjects, remoteWorkspaces] = await Promise.all([
          latestAdapter.listProjects(latestCfg),
          latestAdapter.listWorkspaces
            ? latestAdapter.listWorkspaces(latestCfg).catch(() => [])
            : Promise.resolve([]),
        ]);

        // Re-check dirty state after async fetch so we never clobber edits made during the fetch
        if (
          ownerFlushingRef.current ||
          offlinePromptOpenRef.current ||
          offlineCloudDirtyIdsRef.current.size > 0 ||
          offlineCloudDeletedIdsRef.current.size > 0 ||
          offlineCloudWorkspacesDirtyRef.current ||
          dirtyProjectIdsRef.current.size > 0 ||
          deletedProjectIdsRef.current.size > 0 ||
          workspacesDirtyRef.current ||
          useWorkflowStore.getState().sharedSession
        ) {
          return;
        }

        handleWithSuppressedSync(() => {
          useWorkflowStore.getState().mergeCloudProjects(remoteProjects, {
            forceRemote: false,
            isLivePoll: true,
            pruneDeletedCloud: true,
            dirtyProjectIds: dirtyProjectIdsRef.current,
            remoteWorkspaces,
            provider: latestCfg.provider as Exclude<typeof latestCfg.provider, 'local'>,
          });
        });
      } catch {
        // Non-fatal background pull hiccup (will retry on next tick)
      } finally {
        ownerPullingRef.current = false;
      }
    };

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void pullCloudUpdates();
      }
    }, 3500);

    // Periodic device heartbeat + remote logout check (every 30s + immediately on connect)
    const runDeviceHeartbeat = async () => {
      if (!isNavigatorOnline()) return;
      const latestCfg = useStorageStore.getState().getConfig();
      const hb = await syncCurrentDeviceHeartbeat(latestCfg);
      if (hb.revoked) {
        if (latestCfg.provider === 'gdrive' && latestCfg.gdrive.accessToken) {
          void revokeGoogleDriveToken(latestCfg.gdrive.accessToken);
        }
        clearAllCredentials();
        addToast({
          message: 'This device was remotely signed out from another device.',
          type: 'error',
        });
      }
    };
    void runDeviceHeartbeat();
    const heartbeatInterval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void runDeviceHeartbeat();
      }
    }, 30_000);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void flushPendingOwnerChanges();
      } else if (document.visibilityState === 'visible') {
        void pullCloudUpdates();
        void runDeviceHeartbeat();
      }
    };

    const onFocusOrOnline = () => {
      const hasOfflineCloudPending =
        offlineCloudDirtyIdsRef.current.size > 0 ||
        offlineCloudDeletedIdsRef.current.size > 0 ||
        offlineCloudWorkspacesDirtyRef.current;
      if (hasOfflineCloudPending) {
        void prepareOfflineCloudReview();
        return;
      }
      void flushPendingOwnerChanges();
      void pullCloudUpdates();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onFocusOrOnline);
    window.addEventListener('online', onFocusOrOnline);

    return () => {
      clearInterval(interval);
      clearInterval(heartbeatInterval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onFocusOrOnline);
      window.removeEventListener('online', onFocusOrOnline);
    };
  }, [
    isShared,
    shareBootState.status,
    storageProvider,
    autoSync,
    flushPendingOwnerChanges,
    prepareOfflineCloudReview,
    handleWithSuppressedSync,
    clearAllCredentials,
    addToast,
  ]);

  // Automatic Google Drive silent OAuth token refresh (3 minutes before expiry)
  useEffect(() => {
    if (isShared || storageProvider !== 'gdrive' || !gdriveClientId.trim()) return;
    let cancelled = false;

    const attemptSilentRefresh = async () => {
      try {
        const refreshed = await requestGoogleDriveOAuthToken(gdriveClientId, {
          silent: true,
          loginHint: gdriveUserEmail || undefined,
        });
        if (cancelled) return;
        updateGoogleDriveConfig({
          accessToken: refreshed.accessToken,
          tokenExpiresAt: refreshed.expiresAt,
          ...(refreshed.userEmail ? { userEmail: refreshed.userEmail } : {}),
        });
      } catch {
        // Silent refresh blocked/unavailable — re-auth banner will prompt manual 1-click reconnect
      }
    };

    const expMs = gdriveTokenExpiresAt ? Date.parse(gdriveTokenExpiresAt) : NaN;
    if (!Number.isFinite(expMs)) return;
    const delayMs = expMs - Date.now() - 3 * 60 * 1000;
    if (delayMs <= 0) {
      void attemptSilentRefresh();
      return () => {
        cancelled = true;
      };
    }

    const timer = setTimeout(() => {
      if (document.visibilityState === 'visible') {
        void attemptSilentRefresh();
      }
    }, Math.min(delayMs, 2_147_000_000));

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    isShared,
    storageProvider,
    gdriveClientId,
    gdriveTokenExpiresAt,
    gdriveUserEmail,
    updateGoogleDriveConfig,
  ]);

  // Cleanup flush timer on unmount
  useEffect(() => {
    return () => {
      if (ownerFlushTimerRef.current !== null) {
        clearTimeout(ownerFlushTimerRef.current);
        ownerFlushTimerRef.current = null;
      }
    };
  }, []);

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
        accountModalOpen ||
        welcomeOpen ||
        appLocked ||
        Boolean(offlineSyncPrompt) ||
        shareBootState.status !== 'idle' ||
        deviceBootState.status !== 'idle'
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
      if (keyLower === 'p' && !e.shiftKey) {
        if (isShared) return;
        e.preventDefault();
        const nextViewOnly = !useWorkflowStore.getState().viewOnlyMode;
        toggleViewOnlyMode();
        const lang = useWorkflowStore.getState().language;
        addToast({
          message: nextViewOnly
            ? lang === 'bn'
              ? 'ভিউ মোড চালু হয়েছে — কার্ড লক করা আছে (এডিট করতে P চাপুন)'
              : 'View-Only Mode enabled — cards locked against accidental moves (P)'
            : lang === 'bn'
            ? 'এডিট মোড চালু হয়েছে (ভিউ মোডে যেতে P চাপুন)'
            : 'Edit Mode enabled (press P for View-Only Mode)',
          type: 'info',
        });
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
    accountModalOpen,
    welcomeOpen,
    appLocked,
    offlineSyncPrompt,
    shareBootState.status,
    deviceBootState.status,
    isShared,
    perms,
    toggleViewOnlyMode,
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
              <div className="relative mt-4 flex items-center">
                <input
                  type={showDevicePin ? 'text' : 'password'}
                  autoFocus
                  value={devicePinInput}
                  onChange={(e) => {
                    setDevicePinInput(e.target.value);
                    setDevicePinError(null);
                  }}
                  placeholder="Enter security PIN / passcode..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-10 pl-3.5 font-mono text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:bg-slate-900"
                />
                <button
                  type="button"
                  onClick={() => setShowDevicePin((v) => !v)}
                  aria-label={showDevicePin ? 'Hide PIN' : 'Show PIN'}
                  className="absolute right-2.5 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {showDevicePin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={deviceRemember}
                  onChange={(e) => setDeviceRemember(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Remember login on this device (uncheck on public computers)</span>
              </label>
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
          onOpenSharedBookmark={handleOpenSharedBookmark}
          showInstallAction={showInstallAction}
          onInstallApp={handleInstallApp}
        />
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          onToggleSidebar={() => setSidebarOpen((v) => !v)}
          onEditActiveProject={handleEditActiveProject}
          onOpenShare={() => setShareModalOpen(true)}
          onOpenStorageSettings={() => {
            setStorageInitialTab(undefined);
            setStorageModalOpen(true);
          }}
          onOpenAccountLogin={() => {
            setPendingApproveCode(undefined);
            setAccountInitialTab(undefined);
            setAccountModalOpen(true);
          }}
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

        {!isShared && needsSessionReauth(getStorageConfig()) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200">
            <span className="font-medium">
              {language === 'bn'
                ? `${PROVIDER_LABELS[storageProvider]} সেশনের মেয়াদ শেষ বা ক্রেডেনশিয়াল পাওয়া যায়নি। অটো-সিঙ্ক চালু রাখতে আবার লগইন করুন।`
                : `Your ${PROVIDER_LABELS[storageProvider]} session expired or credentials were not saved. Re-login to resume cloud sync.`}
            </span>
            <button
              type="button"
              onClick={() => {
                setPendingApproveCode(undefined);
                setAccountInitialTab('cloud_login');
                setAccountModalOpen(true);
              }}
              className="rounded-lg bg-amber-600 px-3 py-1 text-[11px] font-bold text-white transition hover:bg-amber-700"
            >
              {language === 'bn' ? 'আবার লগইন করুন' : 'Re-authenticate'}
            </button>
          </div>
        )}

        <main className="relative flex min-h-0 flex-1 overflow-hidden">
          {viewMode === 'diagram' ? (
            <ReactFlowProvider>
              <DiagramCanvas />
            </ReactFlowProvider>
          ) : (
            <Suspense
              fallback={
                <div className="flex flex-1 items-center justify-center text-xs font-medium text-slate-400">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-500" />
                  {language === 'bn' ? 'বোর্ড লোড হচ্ছে...' : 'Loading board...'}
                </div>
              }
            >
              <BoardView />
            </Suspense>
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

      <Suspense fallback={null}>
        {shareModalOpen && !isShared && (
          <ShareProjectModal
            open
            onClose={() => setShareModalOpen(false)}
            onOpenStorageSettings={() => setStorageModalOpen(true)}
          />
        )}

        {storageModalOpen && !isShared && (
          <StorageSettingsModal
            open
            initialTab={storageInitialTab}
            onClose={() => {
              setStorageModalOpen(false);
              setStorageInitialTab(undefined);
            }}
            onWithSuppressedSync={handleWithSuppressedSync}
          />
        )}

        {accountModalOpen && !isShared && (
          <AccountLoginModal
            open
            initialTab={accountInitialTab}
            initialApproveCode={pendingApproveCode}
            onClose={() => {
              setAccountModalOpen(false);
              setPendingApproveCode(undefined);
              setAccountInitialTab(undefined);
            }}
            onOpenStorageSettings={(tab) => {
              setStorageInitialTab(tab);
              setStorageModalOpen(true);
            }}
            onWithSuppressedSync={handleWithSuppressedSync}
            onLockAppNow={() => setAppLocked(true)}
          />
        )}

        {Boolean(offlineSyncPrompt) && !isShared && (
          <OfflineSyncConfirmModal
            open
            providerLabel={
              offlineSyncPrompt
                ? PROVIDER_LABELS[offlineSyncPrompt.provider]
                : PROVIDER_LABELS[storageProvider]
            }
            items={offlineSyncPrompt?.items ?? []}
            workspacesDirty={Boolean(offlineSyncPrompt?.workspacesDirty)}
            busyAction={offlineSyncBusy}
            onConfirmSync={() => void handleConfirmOfflineCloudSync()}
            onCancelRestoreCloud={() => void handleCancelOfflineCloudSync()}
          />
        )}

        {commandPaletteOpen && (
          <CommandPalette
            open
            onClose={() => setCommandPaletteOpen(false)}
            onToggleSidebar={handleToggleSidebar}
            onOpenShare={() => setShareModalOpen(true)}
            onOpenStorageSettings={() => setStorageModalOpen(true)}
            onOpenSharedBookmark={handleOpenSharedBookmark}
            onToggleFullscreen={handleToggleFullscreen}
            onOpenShortcuts={() => setShortcutsOpen(true)}
          />
        )}

        {shortcutsOpen && (
          <ShortcutsModal open onClose={() => setShortcutsOpen(false)} />
        )}

        {installModalOpen && (
          <InstallAppModal
            open
            isIos={isIos}
            onClose={() => setInstallModalOpen(false)}
          />
        )}
      </Suspense>

      <WelcomeOnboardingModal
        open={welcomeOpen && !isShared && !appLocked}
        onChooseCloudLogin={() => {
          setWelcomeOpen(false);
          setAccountInitialTab('cloud_login');
          setAccountModalOpen(true);
        }}
        onChooseDeviceLogin={() => {
          setWelcomeOpen(false);
          setAccountInitialTab('device_request');
          setAccountModalOpen(true);
        }}
        onContinueLocal={() => setWelcomeOpen(false)}
      />

      {appLocked && <AppLockOverlay onUnlocked={() => setAppLocked(false)} />}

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

      <ToastContainer />
    </div>
  );
}
