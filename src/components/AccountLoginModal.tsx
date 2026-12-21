import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  Copy,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Monitor,
  Plus,
  QrCode,
  Radio,
  RefreshCw,
  Server,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Unlock,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { useT } from '../i18n/translations';
import {
  requestGoogleDriveOAuthToken,
  revokeGoogleDriveToken,
} from '../storage/adapters/googleDriveAdapter';
import {
  approveDeviceLoginRequest,
  denyDeviceLoginRequest,
  formatApprovalCode,
  lookupDeviceApprovalRequest,
  normalizeApprovalCode,
  startLiveApprovalSession,
  type LiveApprovalSession,
  type PendingApprovalRequest,
} from '../storage/deviceApproval';
import { connectDeviceFromPayload } from '../storage/deviceConnect';
import {
  fetchActiveDevices,
  getOrCreateLocalDeviceId,
  revokeRemoteDeviceSession,
} from '../storage/deviceRegistry';
import {
  formatProviderError,
  getStorageAdapter,
  isGoogleDriveTokenExpired,
  isProviderConfigured,
} from '../storage/storageManager';
import { useStorageStore } from '../store/useStorageStore';
import { useWorkflowStore } from '../store/useWorkflowStore';
import type { DeviceSessionRecord, StorageProviderType } from '../types/storage';
import {
  disableAppLock,
  enableAppLock,
  isAppLockEnabled,
  lockAppNow,
} from '../utils/appLock';
import { generateOwnerSecret } from '../utils/crypto';
import {
  createDeviceSyncBundle,
  generateDevicePin,
  inspectDeviceSyncCode,
  unlockDeviceSyncCode,
  type DeviceSyncBundle,
  type RemoteStorageProvider,
} from '../utils/deviceLink';
import { PROVIDER_LABELS } from '../utils/shareLink';
import { QRScannerModal } from './QRScannerModal';

export type AccountModalTab = 'cloud_login' | 'device_request' | 'device_approve' | 'security';

interface AccountLoginModalProps {
  open: boolean;
  onClose: () => void;
  initialTab?: AccountModalTab;
  initialApproveCode?: string;
  onOpenStorageSettings: (tab?: StorageProviderType) => void;
  onWithSuppressedSync?: (fn: () => void) => void;
  onLockAppNow?: () => void;
}

const REMOTE_PROVIDERS: Array<{
  id: RemoteStorageProvider;
  label: string;
  descEn: string;
  descBn: string;
  Icon: typeof Database;
}> = [
  {
    id: 'supabase',
    label: 'Supabase',
    descEn: 'Postgres RPC + live sync',
    descBn: 'পোস্টগ্রেস + লাইভ সিঙ্ক',
    Icon: Database,
  },
  {
    id: 'firebase',
    label: 'Firebase RTDB',
    descEn: 'Realtime DB + live sync',
    descBn: 'রিয়েলটাইম ডেটাবেস',
    Icon: Cloud,
  },
  {
    id: 'gdrive',
    label: 'Google Drive',
    descEn: 'Google OAuth + Drive folder',
    descBn: 'গুগল ও-অথ + ড্রাইভ',
    Icon: Cloud,
  },
  {
    id: 'custom_api',
    label: 'Custom REST API',
    descEn: 'Self-hosted Express / DB',
    descBn: 'নিজস্ব REST API সার্ভার',
    Icon: Server,
  },
];

function PasswordInput({
  label,
  value,
  onChange,
  placeholder,
  onGenerate,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  onGenerate?: () => void;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">{label}</label>
        {onGenerate && (
          <button
            type="button"
            onClick={onGenerate}
            className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-600 transition hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/75"
          >
            <Sparkles className="h-2.5 w-2.5" />
            Generate
          </button>
        )}
      </div>
      <div className="relative flex items-center">
        <input
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-9 pl-3 font-mono text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400"
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? `Hide ${label}` : `Show ${label}`}
          className="absolute right-2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
        >
          {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );
}

export function AccountLoginModal({
  open,
  onClose,
  initialTab,
  initialApproveCode,
  onOpenStorageSettings,
  onWithSuppressedSync,
  onLockAppNow,
}: AccountLoginModalProps) {
  const { language } = useT();
  const isBn = language === 'bn';

  const activeProvider = useStorageStore((s) => s.provider);
  const savedAccounts = useStorageStore((s) => s.savedAccounts);
  const activeAccountId = useStorageStore((s) => s.activeAccountId);
  const rememberCredentials = useStorageStore((s) => s.rememberCredentials);
  const approvalRelayUrl = useStorageStore((s) => s.approvalRelayUrl ?? '');
  const supabaseCfg = useStorageStore((s) => s.supabase);
  const firebaseCfg = useStorageStore((s) => s.firebase);
  const gdriveCfg = useStorageStore((s) => s.gdrive);
  const customApiCfg = useStorageStore((s) => s.customApi);
  const setProvider = useStorageStore((s) => s.setProvider);
  const setRememberCredentials = useStorageStore((s) => s.setRememberCredentials);
  const setApprovalRelayUrl = useStorageStore((s) => s.setApprovalRelayUrl);
  const extractCurrentSecrets = useStorageStore((s) => s.extractCurrentSecrets);
  const saveCurrentAccountToProfiles = useStorageStore((s) => s.saveCurrentAccountToProfiles);
  const switchToAccountProfile = useStorageStore((s) => s.switchToAccountProfile);
  const removeAccountProfile = useStorageStore((s) => s.removeAccountProfile);
  const updateSupabaseConfig = useStorageStore((s) => s.updateSupabaseConfig);
  const updateFirebaseConfig = useStorageStore((s) => s.updateFirebaseConfig);
  const updateGoogleDriveConfig = useStorageStore((s) => s.updateGoogleDriveConfig);
  const updateCustomApiConfig = useStorageStore((s) => s.updateCustomApiConfig);
  const disconnectToLocal = useStorageStore((s) => s.disconnectToLocal);
  const setSyncState = useStorageStore((s) => s.setSyncState);
  const setConnectionVerified = useStorageStore((s) => s.setConnectionVerified);
  const getConfig = useStorageStore((s) => s.getConfig);

  const workspaces = useWorkflowStore((s) => s.workspaces);
  const mergeCloudProjects = useWorkflowStore((s) => s.mergeCloudProjects);
  const addToast = useWorkflowStore((s) => s.addToast);

  const isLoggedIn = activeProvider !== 'local' && isProviderConfigured(getConfig());
  const gdriveSignedIn = Boolean(
    gdriveCfg.accessToken?.trim() && !isGoogleDriveTokenExpired(getConfig())
  );

  const [tab, setTab] = useState<AccountModalTab>('cloud_login');
  const [selectedProvider, setSelectedProvider] = useState<RemoteStorageProvider>(
    activeProvider !== 'local' ? activeProvider : 'supabase'
  );
  const [loggingIn, setLoggingIn] = useState(false);
  const [switchingAccountId, setSwitchingAccountId] = useState<string | null>(null);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [cloudFeedback, setCloudFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  // Device B (Request Login from Another Device) state
  const sessionRef = useRef<LiveApprovalSession | null>(null);
  const [reqSession, setReqSession] = useState<LiveApprovalSession | null>(null);
  const [reqQrUrl, setReqQrUrl] = useState<string | null>(null);
  const [reqStatus, setReqStatus] = useState<
    'idle' | 'starting' | 'waiting' | 'connecting' | 'approved' | 'denied' | 'expired' | 'error'
  >('idle');
  const [reqMessage, setReqMessage] = useState<string | null>(null);
  const [reqCountdown, setReqCountdown] = useState<number>(0);
  const [reqRemember, setReqRemember] = useState<boolean>(rememberCredentials);
  const [copiedCode, setCopiedCode] = useState(false);
  const [pendingGoogleFinish, setPendingGoogleFinish] = useState(false);

  // Device A (Approve Another Device) state
  const [approveInput, setApproveInput] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [pendingReq, setPendingReq] = useState<PendingApprovalRequest | null>(null);
  const [deciding, setDeciding] = useState<'approve' | 'deny' | null>(null);
  const [approveFeedback, setApproveFeedback] = useState<{ ok: boolean; message: string } | null>(
    null
  );

  // Bidirectional In-App QR Scanner & Show-QR states
  const [scannerMode, setScannerMode] = useState<'receive_login_qr' | 'approve_request_qr' | null>(
    null
  );
  // Device B scanning Device A's encrypted login QR (#device=MIZDEV1-...)
  const [scannedLoginCode, setScannedLoginCode] = useState<string | null>(null);
  const [scannedLoginProvider, setScannedLoginProvider] = useState<RemoteStorageProvider | null>(
    null
  );
  const [scannedLoginPin, setScannedLoginPin] = useState('');
  const [showScannedPin, setShowScannedPin] = useState(false);
  const [unlockingScanned, setUnlockingScanned] = useState(false);
  // Device A showing its own encrypted login QR for Device B to scan (when Device A has no camera)
  const [hostQrBundle, setHostQrBundle] = useState<DeviceSyncBundle | null>(null);
  const [hostQrDataUrl, setHostQrDataUrl] = useState<string | null>(null);
  const [hostQrPin, setHostQrPin] = useState(() => generateDevicePin(8));
  const [showHostQrPin, setShowHostQrPin] = useState(false);
  const [generatingHostQr, setGeneratingHostQr] = useState(false);

  // Security & Active Devices tab state
  const [activeDevices, setActiveDevices] = useState<DeviceSessionRecord[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [supportsRemoteRevoke, setSupportsRemoteRevoke] = useState(false);
  const [revokingDeviceId, setRevokingDeviceId] = useState<string | null>(null);
  const [appLockOn, setAppLockOn] = useState(() => isAppLockEnabled());
  const [lockPinInput, setLockPinInput] = useState('');
  const [lockPinBusy, setLockPinBusy] = useState(false);
  const [lockFeedback, setLockFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const localDeviceId = getOrCreateLocalDeviceId();

  const cancelRequestSession = useCallback(() => {
    if (sessionRef.current) {
      sessionRef.current.cancel();
      sessionRef.current = null;
    }
  }, []);

  // Initialize modal tab when opened
  useEffect(() => {
    if (!open) {
      cancelRequestSession();
      return;
    }
    setCloudFeedback(null);
    setApproveFeedback(null);
    setPendingReq(null);
    setPendingGoogleFinish(false);
    setReqRemember(rememberCredentials);
    setScannerMode(null);
    setScannedLoginCode(null);
    setScannedLoginProvider(null);
    setScannedLoginPin('');
    setHostQrBundle(null);
    setHostQrDataUrl(null);
    setAppLockOn(isAppLockEnabled());
    setLockPinInput('');
    setLockFeedback(null);

    if (initialApproveCode) {
      setTab('device_approve');
      setApproveInput(formatApprovalCode(normalizeApprovalCode(initialApproveCode)));
    } else if (initialTab) {
      setTab(initialTab);
    } else if (isLoggedIn) {
      setTab('device_approve');
    } else {
      setTab('cloud_login');
    }

    if (activeProvider !== 'local') {
      setSelectedProvider(activeProvider);
    }
  }, [open, initialTab, initialApproveCode, activeProvider, isLoggedIn, rememberCredentials, cancelRequestSession]);

  // Escape key closes modal
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [open, onClose]);

  // Countdown timer while Device B is waiting
  useEffect(() => {
    if (reqStatus !== 'waiting' || !reqSession) return;
    const update = () => {
      const rem = Math.max(0, Math.ceil((Date.parse(reqSession.expiresAt) - Date.now()) / 1000));
      setReqCountdown(rem);
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [reqStatus, reqSession]);

  // Auto-lookup if opened with #approve=CODE
  const handleLookupRequest = useCallback(
    async (rawCode?: string) => {
      const input = rawCode ?? approveInput;
      setLookingUp(true);
      setApproveFeedback(null);
      setPendingReq(null);
      try {
        const res = await lookupDeviceApprovalRequest(input, approvalRelayUrl);
        if (!res.ok) {
          setApproveFeedback({ ok: false, message: res.message });
          return;
        }
        setPendingReq(res.request);
      } finally {
        setLookingUp(false);
      }
    },
    [approveInput, approvalRelayUrl]
  );

  const loadActiveDevices = useCallback(async () => {
    setDevicesLoading(true);
    try {
      const res = await fetchActiveDevices(getConfig());
      setActiveDevices(res.devices);
      setSupportsRemoteRevoke(res.supportsRemoteRevoke);
    } finally {
      setDevicesLoading(false);
    }
  }, [getConfig]);

  useEffect(() => {
    if (open && tab === 'security') {
      void loadActiveDevices();
    }
  }, [open, tab, loadActiveDevices]);

  useEffect(() => {
    if (open && initialApproveCode && tab === 'device_approve' && isLoggedIn) {
      void handleLookupRequest(initialApproveCode);
    }
  }, [open, initialApproveCode, tab, isLoggedIn, handleLookupRequest]);

  if (!open) return null;

  const handleStartDeviceRequest = async () => {
    cancelRequestSession();
    setReqStatus('starting');
    setReqMessage(null);
    setReqQrUrl(null);
    setPendingGoogleFinish(false);

    try {
      const session = await startLiveApprovalSession(approvalRelayUrl);
      sessionRef.current = session;
      setReqSession(session);
      setReqStatus('waiting');

      try {
        const qr = await QRCode.toDataURL(session.approveUrl, {
          width: 200,
          margin: 2,
          errorCorrectionLevel: 'M',
          color: { dark: '#0f172a', light: '#ffffff' },
        });
        setReqQrUrl(qr);
      } catch {
        setReqQrUrl(null);
      }

      const decision = await session.waitForDecision();
      if (sessionRef.current !== session) return;

      if (decision.status === 'cancelled') {
        setReqStatus('idle');
        return;
      }
      if (decision.status === 'denied') {
        setReqStatus('denied');
        setReqMessage(
          isBn
            ? 'আপনার অন্য ডিভাইস থেকে এই লগইন অনুরোধটি বাতিল করা হয়েছে।'
            : 'Login request was denied by your other device.'
        );
        return;
      }
      if (decision.status === 'expired') {
        setReqStatus('expired');
        setReqMessage(
          isBn
            ? 'অনুমতির সময় শেষ হয়ে গেছে। নতুন কোড তৈরি করুন।'
            : 'Approval request expired. Generate a new code to try again.'
        );
        return;
      }
      if (decision.status === 'error') {
        setReqStatus('error');
        setReqMessage(decision.message);
        return;
      }

      // Approved! Connect & pull automatically
      setReqStatus('connecting');
      const connectRes = await connectDeviceFromPayload(decision.payload, onWithSuppressedSync, {
        rememberCredentials: reqRemember,
      });

      if (!connectRes.ok) {
        setReqStatus('error');
        setReqMessage(connectRes.message);
        return;
      }

      if (connectRes.needsGoogleSignIn) {
        setPendingGoogleFinish(true);
        setSelectedProvider('gdrive');
        setReqStatus('approved');
        setReqMessage(
          isBn
            ? 'Google Drive কনফিগারেশন অনুমোদিত হয়েছে! নিচের "Sign in with Google" বাটনে একবার ক্লিক করে লগইন সম্পূর্ণ করুন।'
            : 'Google Drive config approved! Click "Sign in with Google" below once to finish logging in.'
        );
        return;
      }

      setReqStatus('approved');
      setReqMessage(connectRes.message);
      addToast({ message: connectRes.message, type: 'success' });
      window.dispatchEvent(new CustomEvent('flowgrid:fit-view', { detail: { delay: 60 } }));
      setTimeout(() => onClose(), 1100);
    } catch (err) {
      setReqStatus('error');
      setReqMessage(
        err instanceof Error ? err.message : 'Could not start live device approval session.'
      );
    }
  };

  const handleApproveDecision = async (allow: boolean) => {
    if (!pendingReq) return;
    if (allow && (activeProvider === 'local' || !isProviderConfigured(getConfig()))) {
      setApproveFeedback({
        ok: false,
        message: isBn
          ? 'অন্য ডিভাইসকে অনুমতি দেওয়ার আগে এই ডিভাইসে ৪টি ক্লাউড স্টোরেজের যেকোনো একটি দিয়ে লগইন করুন।'
          : 'Log in with one of the 4 cloud storage providers on this device before approving another device.',
      });
      return;
    }

    setDeciding(allow ? 'approve' : 'deny');
    setApproveFeedback(null);
    try {
      if (allow && activeProvider !== 'local') {
        await approveDeviceLoginRequest(pendingReq, getConfig(), activeProvider);
        setApproveFeedback({
          ok: true,
          message: isBn
            ? `${pendingReq.deviceName} অনুমোদিত হয়েছে! নতুন ডিভাইসে অটোমেটিক লগইন ও সিঙ্ক শুরু হয়েছে।`
            : `Approved ${pendingReq.deviceName}! The new device is now signing in automatically.`,
        });
        addToast({
          message: `Approved login for ${pendingReq.deviceName}`,
          type: 'success',
        });
      } else {
        await denyDeviceLoginRequest(pendingReq, approvalRelayUrl);
        setApproveFeedback({
          ok: true,
          message: isBn
            ? `${pendingReq.deviceName}-এর লগইন অনুরোধ বাতিল করা হয়েছে।`
            : `Denied login request from ${pendingReq.deviceName}.`,
        });
      }
      setPendingReq(null);
      setApproveInput('');
    } catch (err) {
      setApproveFeedback({
        ok: false,
        message: formatProviderError(err, 'Could not send decision.'),
      });
    } finally {
      setDeciding(null);
    }
  };

  const handleGoogleSignIn = async (activateAfter = false) => {
    setOauthBusy(true);
    setCloudFeedback(null);
    try {
      const auth = await requestGoogleDriveOAuthToken(gdriveCfg.clientId, {
        loginHint: gdriveCfg.userEmail || undefined,
      });
      updateGoogleDriveConfig({
        accessToken: auth.accessToken,
        tokenExpiresAt: auth.expiresAt,
        ...(auth.userEmail ? { userEmail: auth.userEmail } : {}),
      });
      addToast({ message: 'Google Drive authorized', type: 'success' });
      if (activateAfter) {
        await handleCloudLogin('gdrive');
      } else {
        setCloudFeedback({
          ok: true,
          message: auth.userEmail
            ? `Signed in as ${auth.userEmail}. Click Login & Sync to connect.`
            : 'Google Drive authorized. Click Login & Sync to connect.',
        });
      }
    } catch (err) {
      const msg = formatProviderError(err, 'Google sign-in failed.');
      setCloudFeedback({ ok: false, message: msg });
      addToast({ message: msg, type: 'error' });
    } finally {
      setOauthBusy(false);
    }
  };

  const handleCloudLogin = async (providerOverride?: RemoteStorageProvider) => {
    const target = providerOverride ?? selectedProvider;
    if (target === 'supabase' && !supabaseCfg.ownerSecret.trim()) {
      updateSupabaseConfig({ ownerSecret: generateOwnerSecret() });
    }
    if (target === 'firebase' && !firebaseCfg.ownerSecret.trim()) {
      updateFirebaseConfig({ ownerSecret: generateOwnerSecret() });
    }

    const latestCfg = {
      ...getConfig(),
      provider: target,
    };

    if (!isProviderConfigured(latestCfg)) {
      setCloudFeedback({
        ok: false,
        message:
          target === 'gdrive'
            ? 'Enter your Google OAuth Client ID and click "Sign in with Google" first.'
            : 'Fill in all required credentials for this provider first.',
      });
      return;
    }

    const adapter = getStorageAdapter(target);
    if (!adapter) return;

    setLoggingIn(true);
    setCloudFeedback(null);
    try {
      const testRes = await adapter.testConnection(latestCfg);
      if (!testRes.ok) {
        setCloudFeedback({ ok: false, message: testRes.message });
        return;
      }

      // Auto-preserve any previous active cloud account before switching to the new one
      if (activeProvider !== 'local') {
        saveCurrentAccountToProfiles(activeProvider);
      }
      setProvider(target);
      saveCurrentAccountToProfiles(target);
      setConnectionVerified(true);

      let pulledCount = 0;
      let summary = { added: 0, updated: 0 };
      try {
        const [remoteProjects, remoteWorkspaces] = await Promise.all([
          adapter.listProjects(latestCfg),
          adapter.listWorkspaces
            ? adapter.listWorkspaces(latestCfg).catch(() => [])
            : Promise.resolve([]),
        ]);
        pulledCount = remoteProjects.length;
        if (remoteProjects.length > 0 || remoteWorkspaces.length > 0) {
          const applyMerge = () => {
            summary = mergeCloudProjects(remoteProjects, {
              forceRemote: true,
              remoteWorkspaces,
              provider: target,
            });
          };
          if (onWithSuppressedSync) onWithSuppressedSync(applyMerge);
          else applyMerge();
          window.dispatchEvent(new CustomEvent('flowgrid:fit-view', { detail: { delay: 60 } }));
        } else if (adapter.saveWorkspaces) {
          await adapter.saveWorkspaces(latestCfg, workspaces).catch(() => {});
        }
      } catch {
        // Keep logged in even if initial pull had no items
      }

      setSyncState('synced', null);
      const msg =
        pulledCount > 0
          ? `Logged in with ${PROVIDER_LABELS[target]} & synced ${pulledCount} project(s) (${summary.added} added, ${summary.updated} updated)`
          : `Logged in with ${PROVIDER_LABELS[target]}`;
      addToast({ message: msg, type: 'success' });
      onClose();
    } catch (err) {
      const msg = formatProviderError(err, 'Login failed.');
      setCloudFeedback({ ok: false, message: msg });
    } finally {
      setLoggingIn(false);
    }
  };

  const handleGenerateHostQr = async () => {
    if (activeProvider === 'local') return;
    setGeneratingHostQr(true);
    setApproveFeedback(null);
    try {
      const nextPin = generateDevicePin(8);
      setHostQrPin(nextPin);
      setShowHostQrPin(false);
      const bundle = await createDeviceSyncBundle(getConfig(), activeProvider, nextPin, 15);
      setHostQrBundle(bundle);
      const qr = await QRCode.toDataURL(bundle.url, {
        width: 220,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      setHostQrDataUrl(qr);
      addToast({
        message: isBn
          ? 'লগইন QR তৈরি হয়েছে — নতুন ডিভাইসের ক্যামেরা দিয়ে স্ক্যান করুন'
          : 'Login QR ready — scan it from your new device',
        type: 'success',
      });
    } catch (err) {
      setApproveFeedback({
        ok: false,
        message: formatProviderError(err, 'Could not generate Login QR.'),
      });
    } finally {
      setGeneratingHostQr(false);
    }
  };

  const handleUnlockScannedQr = async () => {
    if (!scannedLoginCode || !scannedLoginPin.trim()) return;
    setUnlockingScanned(true);
    setReqMessage(null);
    try {
      const unlocked = await unlockDeviceSyncCode(scannedLoginCode, scannedLoginPin);
      if (!unlocked.ok) {
        setReqStatus('error');
        setReqMessage(unlocked.message);
        return;
      }
      setReqStatus('connecting');
      const connectRes = await connectDeviceFromPayload(unlocked.payload, onWithSuppressedSync, {
        rememberCredentials: reqRemember,
      });
      if (!connectRes.ok) {
        setReqStatus('error');
        setReqMessage(connectRes.message);
        return;
      }
      if (connectRes.needsGoogleSignIn) {
        setPendingGoogleFinish(true);
        setSelectedProvider('gdrive');
        setScannedLoginCode(null);
        setScannedLoginPin('');
        setReqStatus('approved');
        setReqMessage(
          isBn
            ? 'Google Drive কনফিগারেশন পাওয়া গেছে! নিচের "Sign in with Google" বাটনে ক্লিক করে লগইন সম্পূর্ণ করুন।'
            : 'Google Drive config imported! Click "Sign in with Google" below once to finish.'
        );
        return;
      }
      setScannedLoginCode(null);
      setScannedLoginPin('');
      setReqStatus('approved');
      setReqMessage(connectRes.message);
      addToast({ message: connectRes.message, type: 'success' });
      window.dispatchEvent(new CustomEvent('flowgrid:fit-view', { detail: { delay: 60 } }));
      setTimeout(() => onClose(), 900);
    } finally {
      setUnlockingScanned(false);
    }
  };

  const handleQrScanned = (decodedText: string) => {
    const mode = scannerMode;
    setScannerMode(null);

    if (mode === 'approve_request_qr') {
      const normalized = normalizeApprovalCode(decodedText);
      if (normalized.length >= 6) {
        const formatted = formatApprovalCode(normalized);
        setApproveInput(formatted);
        addToast({
          message: isBn ? 'QR কোড স্ক্যান হয়েছে — অনুরোধ যাচাই করা হচ্ছে...' : 'QR scanned — looking up request...',
          type: 'info',
        });
        void handleLookupRequest(formatted);
      } else {
        setApproveFeedback({
          ok: false,
          message: isBn
            ? 'এই QR কোডটি নতুন ডিভাইসের Approval Request QR নয়।'
            : 'This QR code is not a valid new-device Approval Request QR.',
        });
      }
      return;
    }

    if (mode === 'receive_login_qr') {
      const inspected = inspectDeviceSyncCode(decodedText);
      if (inspected.ok) {
        if (inspected.expired) {
          setReqStatus('expired');
          setReqMessage(
            isBn
              ? 'এই লগইন QR কোডটির মেয়াদ শেষ হয়ে গেছে। পুরনো ডিভাইসে নতুন QR তৈরি করুন।'
              : 'This Login QR code has expired. Generate a fresh one on your logged-in device.'
          );
          return;
        }
        cancelRequestSession();
        setReqSession(null);
        setReqStatus('idle');
        setReqMessage(null);
        setScannedLoginCode(inspected.code);
        setScannedLoginProvider(inspected.provider);
        setScannedLoginPin('');
        addToast({
          message: isBn
            ? `${PROVIDER_LABELS[inspected.provider]} লগইন QR পাওয়া গেছে — PIN দিয়ে আনলক করুন`
            : `Detected ${PROVIDER_LABELS[inspected.provider]} Login QR — enter PIN to unlock`,
          type: 'success',
        });
      } else {
        setReqStatus('error');
        setReqMessage(
          isBn
            ? 'এটি একটি বৈধ MizWork লগইন QR কোড নয়। পুরনো ডিভাইস থেকে "লগইন QR দেখান" ব্যবহার করুন।'
            : 'Not a valid MizWork Login QR code. Use "Show Login QR" on your logged-in device.'
        );
      }
    }
  };

  const handleSwitchSavedAccount = async (accountId: string) => {
    setSwitchingAccountId(accountId);
    setCloudFeedback(null);
    try {
      const target = switchToAccountProfile(accountId);
      if (!target) return;
      setSelectedProvider(target.provider);

      const cfg = {
        ...useStorageStore.getState().getConfig(),
        provider: target.provider,
      };
      if (target.provider === 'gdrive' && isGoogleDriveTokenExpired(cfg)) {
        setTab('cloud_login');
        setCloudFeedback({
          ok: false,
          message: isBn
            ? `${target.label} সিলেক্ট হয়েছে — চালিয়ে যেতে "Sign in with Google" ক্লিক করুন।`
            : `Selected ${target.label} — click "Sign in with Google" to refresh session.`,
        });
        return;
      }

      const adapter = getStorageAdapter(target.provider);
      if (!adapter || !isProviderConfigured(cfg)) {
        setTab('cloud_login');
        setCloudFeedback({
          ok: false,
          message: isBn
            ? 'এই অ্যাকাউন্টের ক্রেডেনশিয়াল পুনরায় যাচাই করুন।'
            : 'Please verify credentials for this account.',
        });
        return;
      }

      const testRes = await adapter.testConnection(cfg);
      if (!testRes.ok) {
        setCloudFeedback({ ok: false, message: testRes.message });
        return;
      }

      const [remoteProjects, remoteWorkspaces] = await Promise.all([
        adapter.listProjects(cfg),
        adapter.listWorkspaces ? adapter.listWorkspaces(cfg).catch(() => []) : Promise.resolve([]),
      ]);
      const applyMerge = () => {
        mergeCloudProjects(remoteProjects, {
          forceRemote: true,
          remoteWorkspaces,
          provider: target.provider,
        });
      };
      if (onWithSuppressedSync) onWithSuppressedSync(applyMerge);
      else applyMerge();

      setConnectionVerified(true);
      setSyncState('synced', null);
      addToast({
        message: isBn
          ? `${target.label} অ্যাকাউন্টে সুইচ হয়েছে`
          : `Switched to ${target.label}`,
        type: 'success',
      });
      window.dispatchEvent(new CustomEvent('flowgrid:fit-view', { detail: { delay: 60 } }));
      onClose();
    } catch (err) {
      setCloudFeedback({
        ok: false,
        message: formatProviderError(err, 'Could not switch account.'),
      });
    } finally {
      setSwitchingAccountId(null);
    }
  };

  const handlePrepareNewAccount = () => {
    // Preserve current account automatically before clearing form inputs for a brand-new account
    if (activeProvider !== 'local') {
      saveCurrentAccountToProfiles(activeProvider);
    }
    saveCurrentAccountToProfiles(selectedProvider);
    if (selectedProvider === 'supabase') {
      updateSupabaseConfig({ projectUrl: '', anonKey: '', ownerSecret: '' });
    } else if (selectedProvider === 'firebase') {
      updateFirebaseConfig({ databaseUrl: '', authToken: '', ownerSecret: '' });
    } else if (selectedProvider === 'gdrive') {
      updateGoogleDriveConfig({
        clientId: '',
        apiKey: '',
        accessToken: '',
        tokenExpiresAt: '',
        folderId: '',
        userEmail: '',
      });
    } else {
      updateCustomApiConfig({ baseUrl: '', apiKey: '' });
    }
    setTab('cloud_login');
    setCloudFeedback({
      ok: true,
      message: isBn
        ? 'পূর্ববর্তী অ্যাকাউন্ট নিরাপদে সংরক্ষিত আছে। এখন নতুন অ্যাকাউন্টের তথ্য দিয়ে লগইন করুন।'
        : 'Previous account safely preserved! Enter credentials for your new account below.',
    });
  };

  const handleSignOut = async () => {
    if (activeProvider === 'gdrive' && gdriveCfg.accessToken) {
      await revokeGoogleDriveToken(gdriveCfg.accessToken);
      updateGoogleDriveConfig({ accessToken: '', tokenExpiresAt: '', userEmail: '' });
    }
    disconnectToLocal();
    addToast({ message: 'Disconnected cloud storage; using Local Browser', type: 'info' });
  };

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-login-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs sm:p-4 dark:bg-slate-950/75"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-slate-900 dark:ring-1 dark:ring-white/5"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
              <ShieldCheck className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <h3
                id="account-login-title"
                className="font-display truncate text-base font-bold text-slate-900 dark:text-white"
              >
                {isBn ? 'MizWork অ্যাকাউন্ট ও ডিভাইস লগইন' : 'MizWork Cloud Login & Device Approval'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isBn
                  ? 'যেকোনো ক্লাউড স্টোরেজ দিয়ে লগইন করুন অথবা অন্য ডিভাইসের অনুমতি নিয়ে পাসওয়ার্ড/ডাটাবেজ তথ্য ছাড়াই লগইন করুন'
                  : 'Log in with any of the 4 cloud backends, or approve another device with E2E encryption'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close login modal"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Active Session & Multi-Account Switcher Strip */}
        {(isLoggedIn || savedAccounts.length > 0) && (
          <div className="space-y-2 border-b border-slate-200/80 bg-slate-50/80 px-5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/90">
            {isLoggedIn && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-emerald-800 dark:text-emerald-200">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    {isBn ? 'সক্রিয় অ্যাকাউন্ট:' : 'Active:'}{' '}
                    <strong>{PROVIDER_LABELS[activeProvider]}</strong>
                    {activeProvider === 'gdrive' && gdriveCfg.userEmail
                      ? ` (${gdriveCfg.userEmail})`
                      : ''}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handlePrepareNewAccount}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                  >
                    <Plus className="h-3 w-3" />
                    {isBn ? 'আরেকটি অ্যাকাউন্ট যোগ করুন' : 'Add Account'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <LogOut className="h-3 w-3" />
                    {isBn ? 'ডিসকানেক্ট' : 'Disconnect'}
                  </button>
                </div>
              </div>
            )}

            {savedAccounts.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {isBn
                    ? `সংরক্ষিত অ্যাকাউন্ট (${savedAccounts.length}):`
                    : `Saved Accounts (${savedAccounts.length}):`}
                </span>
                {savedAccounts.map((acc) => {
                  const isCurrent = acc.id === activeAccountId && isLoggedIn;
                  return (
                    <div
                      key={acc.id}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                        isCurrent
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
                          : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={isCurrent || switchingAccountId !== null}
                        onClick={() => void handleSwitchSavedAccount(acc.id)}
                        className="inline-flex items-center gap-1 disabled:cursor-default"
                        title={
                          isCurrent
                            ? 'Currently active account'
                            : `Switch to ${acc.label} (${PROVIDER_LABELS[acc.provider]})`
                        }
                      >
                        {switchingAccountId === acc.id && (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        )}
                        <span className="max-w-[160px] truncate">{acc.label}</span>
                        <span className="rounded bg-slate-100 px-1 py-0.2 text-[9px] text-slate-500 dark:bg-slate-700 dark:text-slate-300">
                          {PROVIDER_LABELS[acc.provider]}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          removeAccountProfile(acc.id);
                          addToast({
                            message: `Removed account ${acc.label}`,
                            type: 'info',
                          });
                        }}
                        aria-label={`Remove ${acc.label}`}
                        title={isBn ? 'অ্যাকাউন্ট মুছুন' : 'Remove saved account'}
                        className="rounded-full p-0.5 text-slate-400 transition hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Mode Tabs */}
        <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 dark:border-slate-800 dark:bg-slate-900/80">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-white p-1 sm:grid-cols-4 dark:border-slate-700 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => {
                cancelRequestSession();
                setTab('cloud_login');
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${
                tab === 'cloud_login'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700/70'
              }`}
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>{isBn ? 'ক্লাউড লগইন' : 'Cloud Login'}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('device_request')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${
                tab === 'device_request'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700/70'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>{isBn ? 'অন্য ডিভাইস' : 'Via Device'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                cancelRequestSession();
                setTab('device_approve');
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${
                tab === 'device_approve'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700/70'
              }`}
            >
              <UserCheck className="h-3.5 w-3.5" />
              <span>{isBn ? 'অনুমোদন দিন' : 'Approve'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                cancelRequestSession();
                setTab('security');
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${
                tab === 'security'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700/70'
              }`}
            >
              <Lock className="h-3.5 w-3.5" />
              <span>{isBn ? 'সিকিউরিটি' : 'Security'}</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* TAB 1: CLOUD STORAGE LOGIN (4 Remote Providers Only) */}
          {tab === 'cloud_login' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {REMOTE_PROVIDERS.map(({ id, label, descEn, descBn, Icon }) => {
                  const active = selectedProvider === id;
                  const isCurrent = activeProvider === id && isLoggedIn;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setSelectedProvider(id);
                        setCloudFeedback(null);
                      }}
                      className={`flex flex-col justify-between rounded-xl border p-2.5 text-left transition ${
                        active
                          ? 'border-indigo-500 bg-indigo-50/75 ring-2 ring-indigo-500/20 dark:border-indigo-400 dark:bg-indigo-950/45'
                          : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-800/40 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="mb-1.5 flex items-center justify-between">
                        <span
                          className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                            active
                              ? 'bg-indigo-600 text-white'
                              : 'bg-white text-slate-600 shadow-2xs dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        {isCurrent && (
                          <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                            Active
                          </span>
                        )}
                      </div>
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        {label}
                      </span>
                      <span className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                        {isBn ? descBn : descEn}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Provider Credential Form */}
              <div className="space-y-3 rounded-2xl border border-slate-200/90 bg-slate-50/60 p-4 dark:border-slate-700/70 dark:bg-slate-800/40">
                {selectedProvider === 'supabase' && (
                  <>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Supabase Project URL
                      </label>
                      <input
                        type="url"
                        value={supabaseCfg.projectUrl}
                        onChange={(e) => updateSupabaseConfig({ projectUrl: e.target.value })}
                        placeholder="https://your-project-ref.supabase.co"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </div>
                    <PasswordInput
                      label="Anon / Publishable Key"
                      value={supabaseCfg.anonKey}
                      onChange={(val) => updateSupabaseConfig({ anonKey: val })}
                      placeholder="eyJhbGciOi..."
                    />
                    <PasswordInput
                      label="Owner Workspace Secret"
                      value={supabaseCfg.ownerSecret}
                      onChange={(val) => updateSupabaseConfig({ ownerSecret: val })}
                      placeholder="Your workspace secret"
                      onGenerate={() => updateSupabaseConfig({ ownerSecret: generateOwnerSecret() })}
                    />
                  </>
                )}

                {selectedProvider === 'firebase' && (
                  <>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Firebase Realtime Database URL
                      </label>
                      <input
                        type="url"
                        value={firebaseCfg.databaseUrl}
                        onChange={(e) => updateFirebaseConfig({ databaseUrl: e.target.value })}
                        placeholder="https://your-app-default-rtdb.firebaseio.com"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </div>
                    <PasswordInput
                      label="Owner Workspace Secret"
                      value={firebaseCfg.ownerSecret}
                      onChange={(val) => updateFirebaseConfig({ ownerSecret: val })}
                      placeholder="Your workspace secret"
                      onGenerate={() => updateFirebaseConfig({ ownerSecret: generateOwnerSecret() })}
                    />
                    <PasswordInput
                      label="Auth / Database Secret Token (Optional)"
                      value={firebaseCfg.authToken ?? ''}
                      onChange={(val) => updateFirebaseConfig({ authToken: val })}
                      placeholder="Optional Firebase auth token"
                    />
                  </>
                )}

                {selectedProvider === 'gdrive' && (
                  <>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Google OAuth Web Client ID
                      </label>
                      <input
                        type="text"
                        value={gdriveCfg.clientId}
                        onChange={(e) => updateGoogleDriveConfig({ clientId: e.target.value })}
                        placeholder="123456789-abc.apps.googleusercontent.com"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </div>
                    <PasswordInput
                      label="Google Cloud API Key (Optional for private sync, required for public shares)"
                      value={gdriveCfg.apiKey ?? ''}
                      onChange={(val) => updateGoogleDriveConfig({ apiKey: val })}
                      placeholder="AIzaSy..."
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-900">
                      <span className="text-xs text-slate-600 dark:text-slate-300">
                        {gdriveSignedIn
                          ? `Authorized${gdriveCfg.userEmail ? ` as ${gdriveCfg.userEmail}` : ''}`
                          : 'Sign in with Google to authorize Drive access'}
                      </span>
                      <button
                        type="button"
                        disabled={oauthBusy || !gdriveCfg.clientId.trim()}
                        onClick={() => void handleGoogleSignIn(false)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                      >
                        {oauthBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <KeyRound className="h-3.5 w-3.5" />
                        )}
                        {gdriveSignedIn ? 'Reconnect Google' : 'Sign in with Google'}
                      </button>
                    </div>
                  </>
                )}

                {selectedProvider === 'custom_api' && (
                  <>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                        API Base URL
                      </label>
                      <input
                        type="url"
                        value={customApiCfg.baseUrl}
                        onChange={(e) => updateCustomApiConfig({ baseUrl: e.target.value })}
                        placeholder="https://api.your-domain.com"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </div>
                    <PasswordInput
                      label="Owner Bearer API Key"
                      value={customApiCfg.apiKey}
                      onChange={(val) => updateCustomApiConfig({ apiKey: val })}
                      placeholder="Your server MIZWORK_API_KEY"
                    />
                  </>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={rememberCredentials}
                      onChange={(e) => setRememberCredentials(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span>
                      {isBn
                        ? 'এই ডিভাইসে লগইন মনে রাখুন (বন্ধ থাকলে শুধু এই সেশনে থাকবে)'
                        : 'Remember login on this device (off = session only)'}
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenStorageSettings(selectedProvider);
                    }}
                    className="text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    {isBn ? 'সেটআপ গাইড / SQL / Rules দেখুন' : 'Setup Guide / SQL / Rules'}
                  </button>
                </div>
              </div>

              {cloudFeedback && (
                <div
                  className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                    cloudFeedback.ok
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                      : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
                  }`}
                >
                  {cloudFeedback.ok ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  )}
                  <span>{cloudFeedback.message}</span>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={loggingIn || oauthBusy}
                  onClick={() => void handleCloudLogin()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
                >
                  {loggingIn ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <LogIn className="h-3.5 w-3.5" />
                  )}
                  {isBn
                    ? `${PROVIDER_LABELS[selectedProvider]} দিয়ে লগইন ও সিঙ্ক`
                    : `Login & Sync with ${PROVIDER_LABELS[selectedProvider]}`}
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: DEVICE B — LOGIN WITHOUT DB INFO VIA ANOTHER DEVICE'S APPROVAL */}
          {tab === 'device_request' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/50 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/25">
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                  {isBn
                    ? 'ডাটাবেজের কোনো তথ্য ছাড়াই এই ডিভাইসে লগইন করুন'
                    : 'Login on This Device Without Entering Database Credentials'}
                </h4>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                  {isBn
                    ? 'নিচের বাটনে ক্লিক করে একটি Approval Code তৈরি করুন। তারপর যে ডিভাইসে আগে থেকে লগইন আছেন, সেখানে গিয়ে কোডটি দিয়ে "অনুমতি দিন" চাপলেই এই ডিভাইস অটোমেটিক লগইন হয়ে যাবে (ECDH P-256 + AES-256-GCM এন্ড-টু-এন্ড এনক্রিপ্টেড)।'
                    : 'Generate a one-time Approval Code below, then open MizWork on your already logged-in device, go to "Approve Device", and click Approve. Credentials are transferred end-to-end encrypted (ECDH P-256 + AES-256-GCM).'}
                </p>

                <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={reqRemember}
                    onChange={(e) => setReqRemember(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>
                    {isBn
                      ? 'লগইন হওয়ার পর এই ডিভাইসে সেশন সংরক্ষণ করুন'
                      : 'Remember credentials on this device after approval'}
                  </span>
                </label>

                {reqStatus === 'idle' ||
                reqStatus === 'expired' ||
                reqStatus === 'denied' ||
                reqStatus === 'error' ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setScannedLoginCode(null);
                        void handleStartDeviceRequest();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 dark:hover:bg-indigo-500"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      {isBn ? 'এই ডিভাইসে QR ও কোড দেখান' : 'Show QR & Code Here'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setScannerMode('receive_login_qr')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-white px-4 py-2 text-xs font-semibold text-indigo-700 shadow-2xs transition hover:bg-indigo-50 dark:border-indigo-700 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950/60"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      {isBn ? 'ক্যামেরা দিয়ে পুরনো ডিভাইসের QR স্ক্যান করুন' : 'Scan Logged-in Device QR'}
                    </button>
                  </div>
                ) : null}
              </div>

              {/* Scanned Device A Login QR -> Enter PIN to Unlock */}
              {scannedLoginCode && (
                <div className="space-y-3 rounded-2xl border-2 border-indigo-500/70 bg-white p-4 shadow-md dark:border-indigo-500/60 dark:bg-slate-900">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4.5 w-4.5 text-emerald-500" />
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        {isBn
                          ? `${scannedLoginProvider ? PROVIDER_LABELS[scannedLoginProvider] : 'ক্লাউড'} লগইন QR স্ক্যান হয়েছে!`
                          : `${scannedLoginProvider ? PROVIDER_LABELS[scannedLoginProvider] : 'Cloud'} Login QR Scanned!`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setScannedLoginCode(null);
                        setScannedLoginPin('');
                      }}
                      className="text-[11px] font-semibold text-slate-400 hover:text-rose-500"
                    >
                      {isBn ? 'বাতিল' : 'Cancel'}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isBn
                      ? 'পুরনো ডিভাইসে দেখানো ৮-অক্ষরের PIN লিখে লগইন সম্পন্ন করুন:'
                      : 'Enter the 8-character PIN shown on your logged-in device:'}
                  </p>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <div className="relative flex flex-1 items-center">
                      <input
                        type={showScannedPin ? 'text' : 'password'}
                        autoFocus
                        value={scannedLoginPin}
                        onChange={(e) => setScannedLoginPin(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleUnlockScannedQr();
                          }
                        }}
                        placeholder="e.g., K7M9-P4X2"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-9 pl-3 font-mono text-xs font-bold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowScannedPin((v) => !v)}
                        aria-label={showScannedPin ? 'Hide PIN' : 'Show PIN'}
                        className="absolute right-2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      >
                        {showScannedPin ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={unlockingScanned || !scannedLoginPin.trim()}
                      onClick={() => void handleUnlockScannedQr()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
                    >
                      {unlockingScanned ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <KeyRound className="h-3.5 w-3.5" />
                      )}
                      {isBn ? 'আনলক ও লগইন করুন' : 'Unlock & Login'}
                    </button>
                  </div>
                </div>
              )}

              {reqStatus === 'starting' && (
                <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-500 dark:text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                  <span>{isBn ? 'নিরাপদ এনক্রিপ্টেড সেশন তৈরি হচ্ছে...' : 'Creating E2E encrypted pairing session...'}</span>
                </div>
              )}

              {(reqStatus === 'waiting' || reqStatus === 'connecting') && reqSession && (
                <div className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-[180px_1fr] dark:border-slate-700 dark:bg-slate-900">
                  <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                    {reqQrUrl ? (
                      <div className="rounded-xl bg-white p-2 shadow-xs">
                        <img src={reqQrUrl} alt="Device Approval QR" className="h-32 w-32" />
                      </div>
                    ) : (
                      <div className="flex h-32 w-32 items-center justify-center text-[11px] text-slate-400">
                        QR Ready
                      </div>
                    )}
                    <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      {isBn ? 'পুরনো ডিভাইস দিয়ে স্ক্যান করুন' : 'Scan from logged-in device'}
                    </span>
                  </div>

                  <div className="flex flex-col justify-between space-y-3">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        {isBn ? 'অ্যাপ্রুভাল কোড' : 'Approval Code'}
                      </span>
                      <div className="mt-1 flex items-center gap-2">
                        <span className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 font-mono text-xl font-black tracking-[0.18em] text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                          {reqSession.approvalCode}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(reqSession.approvalCode);
                              setCopiedCode(true);
                              setTimeout(() => setCopiedCode(false), 1800);
                            } catch {
                              // ignore
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                          {copiedCode ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/35 dark:text-amber-200">
                      <span>
                        {isBn ? 'নিরাপত্তা যাচাই কোড (দুই ডিভাইসে মিলিয়ে নিন):' : 'Security Verification Code:'}
                      </span>
                      <strong className="font-mono text-sm tracking-widest">
                        {reqSession.verificationCode}
                      </strong>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-600 dark:text-indigo-400">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        {reqStatus === 'connecting'
                          ? isBn
                            ? 'অনুমতি মিলেছে! ডাটাবেস সিঙ্ক হচ্ছে...'
                            : 'Approved! Connecting & pulling workspace...'
                          : isBn
                          ? `অন্য ডিভাইসের অনুমতির জন্য অপেক্ষা করা হচ্ছে (${Math.floor(reqCountdown / 60)}:${String(reqCountdown % 60).padStart(2, '0')})`
                          : `Waiting for approval (${Math.floor(reqCountdown / 60)}:${String(reqCountdown % 60).padStart(2, '0')})`}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          cancelRequestSession();
                          setReqStatus('idle');
                        }}
                        className="text-[11px] font-semibold text-slate-500 hover:text-rose-600"
                      >
                        {isBn ? 'বাতিল' : 'Cancel'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {reqMessage && (
                <div
                  className={`flex flex-col gap-2.5 rounded-xl border px-3.5 py-3 text-xs ${
                    reqStatus === 'approved'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                      : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {reqStatus === 'approved' ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    )}
                    <span>{reqMessage}</span>
                  </div>
                  {pendingGoogleFinish && (
                    <div>
                      <button
                        type="button"
                        disabled={oauthBusy || loggingIn}
                        onClick={() => void handleGoogleSignIn(true)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
                      >
                        {oauthBusy || loggingIn ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <KeyRound className="h-3.5 w-3.5" />
                        )}
                        {isBn ? 'Google দিয়ে সাইন-ইন সম্পূর্ণ করুন' : 'Finish with Sign in with Google'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
                <span>
                  {isBn
                    ? 'অফলাইনে বা .mizkey ফাইল / সিঙ্ক কোড দিয়ে লগইন করতে চান?'
                    : 'Prefer offline Sync Code, Direct Link, or .mizkey file?'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    cancelRequestSession();
                    onClose();
                    onOpenStorageSettings();
                  }}
                  className="font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  {isBn ? 'অফলাইন কিট খুলুন' : 'Open Offline Kit'}
                </button>
              </div>
            </div>
          )}

          {/* TAB 3: DEVICE A — APPROVE ANOTHER DEVICE */}
          {tab === 'device_approve' && (
            <div className="space-y-4">
              {!isLoggedIn ? (
                <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/35 dark:text-amber-200">
                  <p className="font-bold">
                    {isBn
                      ? 'আগে এই ডিভাইসে কোনো একটি ক্লাউড স্টোরেজ দিয়ে লগইন করুন'
                      : 'Sign in with a cloud storage provider on this device first'}
                  </p>
                  <p className="mt-1 text-[11px] opacity-90">
                    {isBn
                      ? 'Supabase, Firebase RTDB, Google Drive বা Custom REST API-এর যেকোনো একটি কানেক্ট থাকলে আপনি অন্য যেকোনো ডিভাইসকে এক ক্লিকে লগইন অনুমতি দিতে পারবেন।'
                      : 'Once logged in to Supabase, Firebase RTDB, Google Drive, or Custom REST API here, you can approve new devices without sharing raw database credentials.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab('cloud_login')}
                    className="mt-2.5 inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-700"
                  >
                    <LogIn className="h-3 w-3" />
                    {isBn ? 'ক্লাউড লগইনে যান' : 'Go to Cloud Login'}
                  </button>
                </div>
              ) : (
                <>
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700/70 dark:bg-slate-800/40">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-bold text-slate-800 dark:text-slate-100">
                        {isBn
                          ? 'পদ্ধতি ১: নতুন ডিভাইসের QR স্ক্যান করুন অথবা কোড লিখুন'
                          : 'Option 1: Scan New Device QR or Enter Approval Code'}
                      </label>
                      <button
                        type="button"
                        onClick={() => setScannerMode('approve_request_qr')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white shadow-xs transition hover:bg-indigo-700 dark:hover:bg-indigo-500"
                      >
                        <Camera className="h-3.5 w-3.5" />
                        {isBn ? 'ক্যামেরা দিয়ে QR স্ক্যান করুন' : 'Scan QR with Camera'}
                      </button>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        value={approveInput}
                        onChange={(e) => {
                          setApproveInput(e.target.value);
                          setApproveFeedback(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleLookupRequest();
                          }
                        }}
                        placeholder="e.g., K7M9-P4X2"
                        className="flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-mono text-sm font-bold tracking-widest text-slate-900 uppercase outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        disabled={lookingUp || normalizeApprovalCode(approveInput).length < 6}
                        onClick={() => void handleLookupRequest()}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                      >
                        {lookingUp ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        {isBn ? 'অনুরোধ খুঁজুন' : 'Find Request'}
                      </button>
                    </div>
                  </div>

                  {/* Option 2: Show Login QR from this logged-in device (when THIS device has no camera) */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700/70 dark:bg-slate-900/70">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100">
                          {isBn
                            ? 'পদ্ধতি ২: এই ডিভাইসে ক্যামেরা না থাকলে লগইন QR দেখান'
                            : 'Option 2: No Camera Here? Show Login QR for New Device'}
                        </h4>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {isBn
                            ? 'নতুন ডিভাইস থেকে "ক্যামেরা দিয়ে পুরনো ডিভাইসের QR স্ক্যান করুন" চেপে এই QR স্ক্যান করলেই লগইন হয়ে যাবে।'
                            : 'Scan this QR from your new device using the in-app camera scanner.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={generatingHostQr}
                        onClick={() => void handleGenerateHostQr()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        {generatingHostQr ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <QrCode className="h-3.5 w-3.5" />
                        )}
                        {hostQrDataUrl
                          ? isBn
                            ? 'নতুন QR তৈরি করুন'
                            : 'Regenerate QR'
                          : isBn
                          ? 'লগইন QR দেখান'
                          : 'Show Login QR'}
                      </button>
                    </div>

                    {hostQrBundle && hostQrDataUrl && (
                      <div className="mt-3 flex flex-col items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 sm:flex-row dark:border-slate-800 dark:bg-slate-800/40">
                        <div className="shrink-0 rounded-xl bg-white p-2 shadow-xs">
                          <img src={hostQrDataUrl} alt="MizWork Login QR" className="h-36 w-36" />
                        </div>
                        <div className="flex-1 space-y-2 text-xs">
                          <p className="font-semibold text-slate-800 dark:text-slate-100">
                            {isBn
                              ? `${PROVIDER_LABELS[hostQrBundle.provider]} এনক্রিপ্টেড লগইন QR (১৫ মিনিট মেয়াদ)`
                              : `${PROVIDER_LABELS[hostQrBundle.provider]} Encrypted Login QR (15 min expiry)`}
                          </p>
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">
                            <span>
                              PIN:{' '}
                              <strong className="font-mono tracking-wider">
                                {showHostQrPin ? hostQrPin : '•••••••••'}
                              </strong>
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowHostQrPin((v) => !v)}
                              className="font-bold underline"
                            >
                              {showHostQrPin ? (isBn ? 'লুকান' : 'Hide') : isBn ? 'দেখুন' : 'Reveal'}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {pendingReq && (
                    <div className="space-y-3 rounded-2xl border-2 border-indigo-500/70 bg-white p-4 shadow-md dark:border-indigo-500/60 dark:bg-slate-900">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
                            <Smartphone className="h-5 w-5" />
                          </span>
                          <div>
                            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                              {pendingReq.deviceName}
                            </h4>
                            <p className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                              <Clock className="h-3 w-3" />
                              {isBn
                                ? `আপনার ${PROVIDER_LABELS[activeProvider]} অ্যাকাউন্টে লগইন অনুমতি চাইছে`
                                : `Requesting login to your ${PROVIDER_LABELS[activeProvider]} workspace`}
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                        <span>
                          {isBn
                            ? 'নতুন ডিভাইসের সাথে এই কোডটি মিলিয়ে নিশ্চিত হোন:'
                            : 'Confirm this code matches the new device:'}
                        </span>
                        <strong className="font-mono text-base font-black tracking-widest">
                          {pendingReq.verificationCode}
                        </strong>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          disabled={deciding !== null}
                          onClick={() => void handleApproveDecision(false)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                        >
                          {deciding === 'deny' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5" />
                          )}
                          {isBn ? 'বাতিল করুন' : 'Deny'}
                        </button>
                        <button
                          type="button"
                          disabled={deciding !== null}
                          onClick={() => void handleApproveDecision(true)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
                        >
                          {deciding === 'approve' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          {isBn ? 'লগইন অনুমতি দিন (Approve)' : 'Approve Login'}
                        </button>
                      </div>
                    </div>
                  )}

                  {approveFeedback && (
                    <div
                      className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                        approveFeedback.ok
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                          : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
                      }`}
                    >
                      {approveFeedback.ok ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                      ) : (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      )}
                      <span>{approveFeedback.message}</span>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* TAB 4: SECURITY, ACTIVE DEVICES, LOCAL APP LOCK & RELAY FALLBACK */}
          {tab === 'security' && (
            <div className="space-y-4">
              {/* 1. Local App Lock & Encrypted Credential Vault */}
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700/70 dark:bg-slate-800/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white">
                      {appLockOn ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
                    </span>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                        {isBn
                          ? 'লোকাল App Lock ও এনক্রিপ্টেড ভল্ট'
                          : 'Local App Lock & Encrypted Credential Vault'}
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {appLockOn
                          ? isBn
                            ? 'চালু আছে — সব ক্লাউড কী AES-256-GCM দিয়ে এনক্রিপ্টেড'
                            : 'Enabled — cloud keys are AES-256-GCM encrypted in localStorage'
                          : isBn
                          ? 'চালু করলে localStorage-এ প্লেইনটেক্সট কী না রেখে পিন দিয়ে লক করা হবে'
                          : 'Encrypts stored cloud credentials with AES-256-GCM and locks MizWork with a PIN'}
                      </p>
                    </div>
                  </div>
                  {appLockOn && onLockAppNow && (
                    <button
                      type="button"
                      onClick={() => {
                        lockAppNow();
                        onClose();
                        onLockAppNow();
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-700 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                    >
                      <Lock className="h-3 w-3" />
                      {isBn ? 'এখনই লক করুন' : 'Lock Now'}
                    </button>
                  )}
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="password"
                    value={lockPinInput}
                    onChange={(e) => {
                      setLockPinInput(e.target.value);
                      setLockFeedback(null);
                    }}
                    placeholder={
                      appLockOn
                        ? isBn
                          ? 'লক বন্ধ করতে বর্তমান PIN দিন'
                          : 'Enter current PIN to disable App Lock'
                        : isBn
                        ? 'নতুন App Lock PIN দিন (কমপক্ষে ৬ অক্ষর)'
                        : 'Set new App Lock PIN (min 6 chars)'
                    }
                    className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={lockPinBusy || !lockPinInput.trim()}
                    onClick={async () => {
                      setLockPinBusy(true);
                      setLockFeedback(null);
                      try {
                        if (appLockOn) {
                          const res = await disableAppLock(lockPinInput);
                          if (!res.ok) {
                            setLockFeedback({ ok: false, message: res.message });
                            return;
                          }
                          setAppLockOn(false);
                          setLockPinInput('');
                          setLockFeedback({
                            ok: true,
                            message: isBn ? 'App Lock বন্ধ করা হয়েছে।' : 'App Lock disabled.',
                          });
                        } else {
                          const res = await enableAppLock(lockPinInput, extractCurrentSecrets());
                          if (!res.ok) {
                            setLockFeedback({ ok: false, message: res.message });
                            return;
                          }
                          // Trigger re-persist so plaintext localStorage secrets are stripped immediately
                          setRememberCredentials(rememberCredentials);
                          setAppLockOn(true);
                          setLockPinInput('');
                          setLockFeedback({
                            ok: true,
                            message: isBn
                              ? 'App Lock চালু হয়েছে এবং ক্রেডেনশিয়াল ভল্ট এনক্রিপ্ট করা হয়েছে।'
                              : 'App Lock enabled & credential vault encrypted!',
                          });
                        }
                      } finally {
                        setLockPinBusy(false);
                      }
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white transition disabled:opacity-50 ${
                      appLockOn ? 'bg-rose-600 hover:bg-rose-700' : 'bg-indigo-600 hover:bg-indigo-700'
                    }`}
                  >
                    {lockPinBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {appLockOn
                      ? isBn
                        ? 'App Lock বন্ধ করুন'
                        : 'Disable Lock'
                      : isBn
                      ? 'App Lock চালু করুন'
                      : 'Enable App Lock'}
                  </button>
                </div>

                {lockFeedback && (
                  <p
                    className={`text-xs font-semibold ${
                      lockFeedback.ok
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {lockFeedback.message}
                  </p>
                )}
              </div>

              {/* 2. Active Connected Devices & Remote Logout */}
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700/70 dark:bg-slate-900/70">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Monitor className="h-4 w-4 text-indigo-500" />
                    <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                      {isBn ? 'অ্যাক্টিভ ডিভাইসসমূহ ও রিমোট লগআউট' : 'Active Devices & Remote Logout'}
                    </h4>
                  </div>
                  <button
                    type="button"
                    disabled={devicesLoading}
                    onClick={() => void loadActiveDevices()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <RefreshCw className={`h-3 w-3 ${devicesLoading ? 'animate-spin' : ''}`} />
                    {isBn ? 'রিফ্রেশ' : 'Refresh'}
                  </button>
                </div>

                {!isLoggedIn ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isBn
                      ? 'অ্যাক্টিভ ডিভাইস দেখতে আগে কোনো ক্লাউড স্টোরেজে লগইন করুন।'
                      : 'Sign in to a cloud storage provider to view active devices.'}
                  </p>
                ) : devicesLoading ? (
                  <div className="flex items-center gap-2 py-3 text-xs text-slate-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>{isBn ? 'ডিভাইস লিস্ট লোড হচ্ছে...' : 'Loading connected devices...'}</span>
                  </div>
                ) : activeDevices.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isBn ? 'কোনো ডিভাইস পাওয়া যায়নি।' : 'No devices registered yet.'}
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {activeDevices.map((dev) => {
                      const isCurrent = dev.deviceId === localDeviceId;
                      return (
                        <li
                          key={dev.deviceId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-800/40"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-slate-800 dark:text-slate-100">
                                {dev.deviceName}
                              </span>
                              {isCurrent && (
                                <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                                  {isBn ? 'এই ডিভাইস' : 'This Device'}
                                </span>
                              )}
                              {dev.revoked && (
                                <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[9px] font-bold text-rose-700 dark:bg-rose-950/70 dark:text-rose-300">
                                  {isBn ? 'লগআউট করা হয়েছে' : 'Revoked'}
                                </span>
                              )}
                            </div>
                            <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                              {isBn ? 'সর্বশেষ সক্রিয়:' : 'Last seen'}{' '}
                              {new Date(dev.lastSeenAt).toLocaleString()}
                            </span>
                          </div>
                          {!isCurrent && !dev.revoked && supportsRemoteRevoke && (
                            <button
                              type="button"
                              disabled={revokingDeviceId === dev.deviceId}
                              onClick={async () => {
                                setRevokingDeviceId(dev.deviceId);
                                try {
                                  await revokeRemoteDeviceSession(getConfig(), dev.deviceId);
                                  addToast({
                                    message: `Remotely signed out ${dev.deviceName}`,
                                    type: 'success',
                                  });
                                  await loadActiveDevices();
                                } catch (err) {
                                  addToast({
                                    message: formatProviderError(err, 'Failed to revoke device.'),
                                    type: 'error',
                                  });
                                } finally {
                                  setRevokingDeviceId(null);
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                            >
                              {revokingDeviceId === dev.deviceId ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <LogOut className="h-3 w-3" />
                              )}
                              {isBn ? 'রিমোট লগআউট' : 'Remote Logout'}
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* 3. Custom Approval Relay URL (Fallback for ntfy.sh) */}
              <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700/70 dark:bg-slate-800/40">
                <div className="flex items-center gap-2">
                  <Radio className="h-4 w-4 text-emerald-500" />
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                    {isBn
                      ? 'কাস্টম ডিভাইস অ্যাপ্রুভাল রিলে (ঐচ্ছিক ফ্যালব্যাক)'
                      : 'Custom Approval Relay URL (Optional Fallback)'}
                  </h4>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isBn
                    ? 'কোনো নেটওয়ার্কে ntfy.sh ব্লক থাকলে নিজস্ব ntfy সার্ভার URL দিন (সব ডেটা E2E এনক্রিপ্টেড থাকে)। খালি রাখলে ডিফল্ট ntfy.sh ব্যবহৃত হবে।'
                    : 'Optional self-hosted ntfy server URL if ntfy.sh is blocked on your network (all payloads stay E2E encrypted). Leave blank for default.'}
                </p>
                <input
                  type="url"
                  value={approvalRelayUrl}
                  onChange={(e) => setApprovalRelayUrl(e.target.value)}
                  placeholder="https://ntfy.your-domain.com (optional)"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      <QRScannerModal
        open={scannerMode !== null}
        title={
          scannerMode === 'approve_request_qr'
            ? isBn
              ? 'নতুন ডিভাইসের QR স্ক্যান করুন'
              : 'Scan New Device Request QR'
            : isBn
            ? 'লগইন করা ডিভাইসের QR স্ক্যান করুন'
            : 'Scan Logged-in Device Login QR'
        }
        subtitle={
          scannerMode === 'approve_request_qr'
            ? isBn
              ? 'নতুন ডিভাইসের স্ক্রিনে থাকা QR কোডের দিকে ক্যামেরা ধরুন'
              : 'Point camera at the Approval QR shown on your new device'
            : isBn
            ? 'লগইন করা ডিভাইসের স্ক্রিনে থাকা লগইন QR কোডের দিকে ক্যামেরা ধরুন'
            : 'Point camera at the Login QR shown on your logged-in device'
        }
        onScan={handleQrScanned}
        onClose={() => setScannerMode(null)}
      />
    </div>
  );
}
