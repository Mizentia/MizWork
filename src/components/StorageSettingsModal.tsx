import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  Copy,
  Database,
  DownloadCloud,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  HardDrive,
  KeyRound,
  Loader2,
  LogOut,
  Plug,
  PlugZap,
  Server,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Terminal,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { useT } from '../i18n/translations';
import {
  requestGoogleDriveOAuthToken,
  revokeGoogleDriveToken,
} from '../storage/adapters/googleDriveAdapter';
import {
  CUSTOM_API_CONTRACT_SUMMARY,
  CUSTOM_API_STARTER_JS,
  FIREBASE_RTDB_RULES_JSON,
  GOOGLE_DRIVE_SETUP_STEPS,
  SUPABASE_SETUP_SQL,
} from '../storage/setupTemplates';
import {
  formatProviderError,
  getStorageAdapter,
  isProviderConfigured,
} from '../storage/storageManager';
import { useStorageStore } from '../store/useStorageStore';
import { useWorkflowStore } from '../store/useWorkflowStore';
import type { ConnectionTestResult, StorageProviderType } from '../types/storage';
import { generateOwnerSecret } from '../utils/crypto';
import { PROVIDER_LABELS } from '../utils/shareLink';
import { DeviceLinkPanel } from './DeviceLinkPanel';

interface StorageSettingsModalProps {
  open: boolean;
  initialTab?: StorageProviderType;
  onClose: () => void;
  onWithSuppressedSync?: (fn: () => void) => void;
}

const PROVIDER_CARDS: Array<{
  id: StorageProviderType;
  label: string;
  tagline: string;
  badge: string;
  Icon: typeof HardDrive;
}> = [
  {
    id: 'local',
    label: 'Local Browser',
    tagline: 'Offline-first browser storage + static snapshot links',
    badge: 'Default',
    Icon: HardDrive,
  },
  {
    id: 'supabase',
    label: 'Supabase',
    tagline: 'Postgres RPC + instant revoke + two-way live editing',
    badge: 'Full Live',
    Icon: Database,
  },
  {
    id: 'firebase',
    label: 'Firebase RTDB',
    tagline: 'Realtime JSON DB + live sync + revocable tokens',
    badge: 'Full Live',
    Icon: Cloud,
  },
  {
    id: 'gdrive',
    label: 'Google Drive',
    tagline: 'Your Drive folder + OAuth + ACL revoke (Read/Review)',
    badge: 'Cloud File',
    Icon: Cloud,
  },
  {
    id: 'custom_api',
    label: 'Custom REST API',
    tagline: 'Connect any Postgres, MongoDB, or Express backend',
    badge: 'Self-Host',
    Icon: Server,
  },
];

function SecretField({
  label,
  value,
  onChange,
  placeholder,
  hint,
  onGenerate,
  isBn = false,
}: {
  label: string;
  value: string;
  onChange: (val: string) => void;
  placeholder: string;
  hint?: string;
  onGenerate?: () => void;
  isBn?: boolean;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
          {label}
        </label>
        {onGenerate && (
          <button
            type="button"
            onClick={onGenerate}
            className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-600 transition hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/75 dark:hover:text-indigo-200"
          >
            <Sparkles className="h-2.5 w-2.5" />
            {isBn ? 'তৈরি করুন' : 'Generate'}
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
          className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-9 pl-3 font-mono text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:bg-slate-900"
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
      {hint && <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{hint}</p>}
    </div>
  );
}

export function StorageSettingsModal({
  open,
  initialTab,
  onClose,
  onWithSuppressedSync,
}: StorageSettingsModalProps) {
  const activeProvider = useStorageStore((s) => s.provider);
  const autoSync = useStorageStore((s) => s.autoSync);
  const rememberCredentials = useStorageStore((s) => s.rememberCredentials);
  const supabaseCfg = useStorageStore((s) => s.supabase);
  const firebaseCfg = useStorageStore((s) => s.firebase);
  const gdriveCfg = useStorageStore((s) => s.gdrive);
  const customApiCfg = useStorageStore((s) => s.customApi);
  const syncStatus = useStorageStore((s) => s.syncStatus);
  const lastSyncedAt = useStorageStore((s) => s.lastSyncedAt);
  const lastSyncError = useStorageStore((s) => s.lastSyncError);

  const setProvider = useStorageStore((s) => s.setProvider);
  const setAutoSync = useStorageStore((s) => s.setAutoSync);
  const setRememberCredentials = useStorageStore((s) => s.setRememberCredentials);
  const updateSupabaseConfig = useStorageStore((s) => s.updateSupabaseConfig);
  const updateFirebaseConfig = useStorageStore((s) => s.updateFirebaseConfig);
  const updateGoogleDriveConfig = useStorageStore((s) => s.updateGoogleDriveConfig);
  const updateCustomApiConfig = useStorageStore((s) => s.updateCustomApiConfig);
  const disconnectToLocal = useStorageStore((s) => s.disconnectToLocal);
  const clearAllCredentials = useStorageStore((s) => s.clearAllCredentials);
  const saveCurrentAccountToProfiles = useStorageStore((s) => s.saveCurrentAccountToProfiles);
  const setSyncState = useStorageStore((s) => s.setSyncState);
  const setConnectionVerified = useStorageStore((s) => s.setConnectionVerified);
  const getConfig = useStorageStore((s) => s.getConfig);

  const workspaces = useWorkflowStore((s) => s.workspaces);
  const projects = useWorkflowStore((s) => s.projects);
  const mergeCloudProjects = useWorkflowStore((s) => s.mergeCloudProjects);
  const markSyncedToCloud = useWorkflowStore((s) => s.markSyncedToCloud);
  const addToast = useWorkflowStore((s) => s.addToast);
  const { language, t, n } = useT();
  const isBn = language === 'bn';

  const providerLabelBn = (id: StorageProviderType) => {
    if (!isBn) return PROVIDER_LABELS[id];
    switch (id) {
      case 'local':
        return 'লোকাল ব্রাউজার';
      case 'supabase':
        return 'সুপাবেস';
      case 'firebase':
        return 'ফায়ারবেস RTDB';
      case 'gdrive':
        return 'গুগল ড্রাইভ';
      case 'custom_api':
        return 'কাস্টম REST API';
    }
  };

  const providerMetaBn = (id: StorageProviderType, fallback: { label: string; tagline: string; badge: string }) => {
    if (!isBn) return fallback;
    switch (id) {
      case 'local':
        return {
          label: 'লোকাল ব্রাউজার',
          tagline: 'অফলাইন-ফার্স্ট ব্রাউজার স্টোরেজ ও স্ট্যাটিক স্ন্যাপশট লিংক',
          badge: 'ডিফল্ট',
        };
      case 'supabase':
        return {
          label: 'সুপাবেস',
          tagline: 'Postgres RPC + তাৎক্ষণিক রিভোক + লাইভ এডিটিং',
          badge: 'পূর্ণ লাইভ',
        };
      case 'firebase':
        return {
          label: 'ফায়ারবেস RTDB',
          tagline: 'রিয়েলটাইম JSON ডাটাবেস + লাইভ সিঙ্ক + নিরাপদ টোকেন',
          badge: 'পূর্ণ লাইভ',
        };
      case 'gdrive':
        return {
          label: 'গুগল ড্রাইভ',
          tagline: 'নিজের ড্রাইভ ফোল্ডার + OAuth + অ্যাক্সেস কন্ট্রোল',
          badge: 'ক্লাউড ফাইল',
        };
      case 'custom_api':
        return {
          label: 'কাস্টম REST API',
          tagline: 'যেকোনো Postgres, MongoDB বা Express সার্ভার যুক্ত করুন',
          badge: 'সেলফ-হোস্ট',
        };
    }
  };

  const [selectedTab, setSelectedTab] = useState<StorageProviderType>(activeProvider);
  const [guideOpen, setGuideOpen] = useState(false);
  const [deviceLinkOpen, setDeviceLinkOpen] = useState(false);
  const [testing, setTesting] = useState(false);
  const [syncingAction, setSyncingAction] = useState<'push' | 'pull' | 'oauth' | null>(null);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedTab(initialTab ?? activeProvider);
    setTestResult(null);
    setCopiedKey(null);
  }, [open, initialTab, activeProvider]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey, { capture: true });
    return () => window.removeEventListener('keydown', handleKey, { capture: true });
  }, [open, onClose]);

  if (!open) return null;

  const ensureOwnerSecretsForTab = (tab: StorageProviderType) => {
    if (tab === 'supabase' && !supabaseCfg.ownerSecret.trim()) {
      updateSupabaseConfig({ ownerSecret: generateOwnerSecret() });
    }
    if (tab === 'firebase' && !firebaseCfg.ownerSecret.trim()) {
      updateFirebaseConfig({ ownerSecret: generateOwnerSecret() });
    }
  };

  const buildConfigForTab = (tab: StorageProviderType) => {
    const cfg = getConfig();
    return {
      ...cfg,
      provider: tab,
    };
  };

  const copySnippet = async (text: string, id: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(id);
      addToast({ message: `${label} copied to clipboard`, type: 'success' });
      setTimeout(() => setCopiedKey(null), 2200);
    } catch {
      addToast({ message: `Select and copy the ${label} manually.`, type: 'info' });
    }
  };

  const downloadSqlFile = () => {
    const blob = new Blob([SUPABASE_SETUP_SQL], { type: 'text/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mizwork-supabase-schema.sql';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    addToast({ message: 'Downloaded mizwork-supabase-schema.sql', type: 'success' });
  };

  const handleTestConnection = async () => {
    if (selectedTab === 'local') return;
    ensureOwnerSecretsForTab(selectedTab);
    const adapter = getStorageAdapter(selectedTab);
    if (!adapter) return;

    setTesting(true);
    setTestResult(null);
    try {
      const cfg = buildConfigForTab(selectedTab);
      const res = await adapter.testConnection(cfg);
      setTestResult(res);
      if (res.ok && selectedTab === activeProvider) {
        setConnectionVerified(true);
        setSyncState('synced', null);
      } else if (res.needsSchemaSetup) {
        setGuideOpen(true);
      }
    } catch (err) {
      setTestResult({
        ok: false,
        message: formatProviderError(err, 'Connection test failed.'),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleActivateProvider = async () => {
    if (selectedTab === 'local') {
      disconnectToLocal();
      addToast({ message: 'Switched to Local Browser storage', type: 'info' });
      return;
    }

    ensureOwnerSecretsForTab(selectedTab);
    const cfg = buildConfigForTab(selectedTab);
    if (!isProviderConfigured(cfg)) {
      setTestResult({
        ok: false,
        message: 'Fill in the required fields before activating this storage provider.',
      });
      return;
    }

    setTesting(true);
    setTestResult(null);
    const adapter = getStorageAdapter(selectedTab);
    if (!adapter) {
      setTesting(false);
      return;
    }

    try {
      const res = await adapter.testConnection(cfg);
      setTestResult(res);
      if (!res.ok) {
        if (res.needsSchemaSetup) setGuideOpen(true);
        addToast({ message: res.message, type: 'error' });
        return;
      }

      setProvider(selectedTab);
      saveCurrentAccountToProfiles(selectedTab);
      setConnectionVerified(true);

      // Automatically pull & merge any existing cloud workspaces/projects on activate
      let pulledCount = 0;
      let summary = { added: 0, updated: 0 };
      try {
        const [remoteProjects, remoteWorkspaces] = await Promise.all([
          adapter.listProjects(cfg),
          adapter.listWorkspaces ? adapter.listWorkspaces(cfg).catch(() => []) : Promise.resolve([]),
        ]);
        pulledCount = remoteProjects.length;
        if (remoteProjects.length > 0 || remoteWorkspaces.length > 0) {
          const applyMerge = () => {
            summary = mergeCloudProjects(remoteProjects, {
              forceRemote: true,
              remoteWorkspaces,
              provider: selectedTab,
            });
          };
          if (onWithSuppressedSync) {
            onWithSuppressedSync(applyMerge);
          } else {
            applyMerge();
          }
          window.dispatchEvent(new CustomEvent('flowgrid:fit-view', { detail: { delay: 60 } }));
        } else if (adapter.saveWorkspaces) {
          // Brand-new empty cloud backend: save current workspaces right away
          await adapter.saveWorkspaces(cfg, workspaces).catch(() => {});
        }
      } catch {
        // Keep provider activated even if initial pull fails
      }

      setSyncState('synced', null);
      addToast({
        message:
          pulledCount > 0
            ? `Connected ${PROVIDER_LABELS[selectedTab]} & synced ${pulledCount} project(s) (${summary.added} added, ${summary.updated} updated)`
            : `Connected & activated ${PROVIDER_LABELS[selectedTab]} storage`,
        type: 'success',
      });
    } catch (err) {
      const msg = formatProviderError(err);
      setTestResult({ ok: false, message: msg });
      addToast({ message: msg, type: 'error' });
    } finally {
      setTesting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setSyncingAction('oauth');
    setTestResult(null);
    try {
      const auth = await requestGoogleDriveOAuthToken(gdriveCfg.clientId, {
        loginHint: gdriveCfg.userEmail || undefined,
      });
      updateGoogleDriveConfig({
        accessToken: auth.accessToken,
        tokenExpiresAt: auth.expiresAt,
        ...(auth.userEmail ? { userEmail: auth.userEmail } : {}),
      });
      setTestResult({
        ok: true,
        message: auth.userEmail
          ? `Signed in to Google Drive as ${auth.userEmail}`
          : 'Google Drive authorization granted.',
      });
      addToast({ message: 'Google Drive authorized', type: 'success' });
    } catch (err) {
      const msg = formatProviderError(err, 'Google sign-in failed.');
      setTestResult({ ok: false, message: msg });
      addToast({ message: msg, type: 'error' });
    } finally {
      setSyncingAction(null);
    }
  };

  const handlePushAll = async () => {
    if (selectedTab === 'local') return;
    ensureOwnerSecretsForTab(selectedTab);
    const cfg = buildConfigForTab(selectedTab);
    const adapter = getStorageAdapter(selectedTab);
    if (!adapter || !isProviderConfigured(cfg)) {
      addToast({ message: 'Complete provider settings first.', type: 'error' });
      return;
    }

    setSyncingAction('push');
    setSyncState('syncing', null);
    try {
      if (adapter.saveWorkspaces) {
        await adapter.saveWorkspaces(cfg, workspaces);
      }
      const wsById = new Map(workspaces.map((w) => [w.id, w]));
      const pushableProjects = projects.filter((p) => !p.lockedReadOnly);
      for (const proj of pushableProjects) {
        const ws = wsById.get(proj.workspaceId);
        const enriched = ws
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
        await adapter.saveProject(cfg, enriched);
      }
      markSyncedToCloud(selectedTab, {
        projectIds: pushableProjects.map((p) => p.id),
      });
      setProvider(selectedTab);
      saveCurrentAccountToProfiles(selectedTab);
      setConnectionVerified(true);
      setSyncState('synced', null);
      addToast({
        message: `Pushed ${workspaces.length} workspace(s) & ${pushableProjects.length} project(s) to ${PROVIDER_LABELS[selectedTab]}`,
        type: 'success',
      });
    } catch (err) {
      const msg = formatProviderError(err, 'Push failed.');
      setSyncState('error', msg);
      setTestResult({ ok: false, message: msg });
      addToast({ message: msg, type: 'error' });
    } finally {
      setSyncingAction(null);
    }
  };

  const handlePullAll = async () => {
    if (selectedTab === 'local') return;
    ensureOwnerSecretsForTab(selectedTab);
    const cfg = buildConfigForTab(selectedTab);
    const adapter = getStorageAdapter(selectedTab);
    if (!adapter || !isProviderConfigured(cfg)) {
      addToast({ message: 'Complete provider settings first.', type: 'error' });
      return;
    }

    setSyncingAction('pull');
    setSyncState('syncing', null);
    try {
      const [remoteProjects, remoteWorkspaces] = await Promise.all([
        adapter.listProjects(cfg),
        adapter.listWorkspaces ? adapter.listWorkspaces(cfg).catch(() => []) : Promise.resolve([]),
      ]);
      let summary = { added: 0, updated: 0 };
      const applyMerge = () => {
        summary = mergeCloudProjects(remoteProjects, {
          forceRemote: true,
          remoteWorkspaces,
          provider: selectedTab,
        });
      };
      if (onWithSuppressedSync) {
        onWithSuppressedSync(applyMerge);
      } else {
        applyMerge();
      }
      setProvider(selectedTab);
      saveCurrentAccountToProfiles(selectedTab);
      setConnectionVerified(true);
      setSyncState('synced', null);
      if (remoteProjects.length > 0) {
        window.dispatchEvent(new CustomEvent('flowgrid:fit-view', { detail: { delay: 60 } }));
      }
      addToast({
        message:
          remoteProjects.length === 0
            ? `Connected — no remote projects found in ${PROVIDER_LABELS[selectedTab]} yet.`
            : `Pulled ${remoteProjects.length} project(s) (${summary.added} added, ${summary.updated} updated).`,
        type: 'success',
      });
    } catch (err) {
      const msg = formatProviderError(err, 'Pull failed.');
      setSyncState('error', msg);
      setTestResult({ ok: false, message: msg });
      addToast({ message: msg, type: 'error' });
    } finally {
      setSyncingAction(null);
    }
  };

  const gdriveSignedIn = Boolean(
    gdriveCfg.accessToken?.trim() &&
      (!gdriveCfg.tokenExpiresAt || Date.parse(gdriveCfg.tokenExpiresAt) > Date.now() + 10_000)
  );

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="storage-settings-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs sm:p-4 dark:bg-slate-950/75"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-slate-900 dark:ring-1 dark:ring-white/5"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
              <PlugZap className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <h3
                id="storage-settings-title"
                className="font-display truncate text-base font-bold text-slate-900 dark:text-white"
              >
                {t('storageTitle')}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {t('storageSubtitle')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close storage settings"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Active Connection Banner */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-100/85 px-4 py-3 shadow-2xs dark:border-slate-700/80 dark:bg-slate-800/75">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-slate-700 dark:text-slate-200">{t('activeStorage')}</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                {providerLabelBn(activeProvider)}
              </span>
              {activeProvider !== 'local' && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    syncStatus === 'error'
                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                      : syncStatus === 'syncing'
                      ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                      : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  }`}
                >
                  {syncStatus === 'syncing'
                    ? isBn
                      ? 'সিঙ্ক হচ্ছে...'
                      : 'Syncing...'
                    : syncStatus === 'error'
                    ? isBn
                      ? 'সিঙ্ক ত্রুটি'
                      : 'Sync Error'
                    : isBn
                    ? 'প্রস্তুত'
                    : 'Ready'}
                </span>
              )}
              {lastSyncedAt && activeProvider !== 'local' && (
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isBn ? 'সর্বশেষ সিঙ্ক' : 'Last synced'}{' '}
                  {n(new Date(lastSyncedAt).toLocaleTimeString())}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDeviceLinkOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                  deviceLinkOpen
                    ? 'border-indigo-500 bg-indigo-600 text-white hover:bg-indigo-700 dark:border-indigo-400 dark:hover:bg-indigo-500'
                    : 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/75'
                }`}
              >
                <Smartphone className="h-3 w-3" />
                {deviceLinkOpen ? t('hideDeviceLogin') : t('linkAnotherDevice')}
              </button>

              {activeProvider !== 'local' && (
                <button
                  type="button"
                  onClick={() => {
                    disconnectToLocal();
                    setSelectedTab('local');
                    addToast({ message: 'Disconnected cloud storage; using Local Browser', type: 'info' });
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <LogOut className="h-3 w-3" />
                  {t('switchToLocal')}
                </button>
              )}
            </div>
          </div>

          {deviceLinkOpen && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 px-1">
                <span className="h-2 w-2 rounded-full bg-violet-500" />
                <span className="text-[11px] font-bold uppercase tracking-wider text-violet-700 dark:text-violet-300">
                  {t('multiDeviceTitle')}
                </span>
                <span className="h-px flex-1 bg-violet-200/80 dark:bg-violet-800/60" />
              </div>
              <DeviceLinkPanel
                selectedProvider={selectedTab}
                activeProvider={activeProvider}
                buildConfigForProvider={buildConfigForTab}
                onWithSuppressedSync={onWithSuppressedSync}
                onDeviceConnected={(provider, needsGoogleSignIn) => {
                  setSelectedTab(provider);
                  if (needsGoogleSignIn) {
                    setDeviceLinkOpen(false);
                  } else {
                    window.dispatchEvent(new CustomEvent('flowgrid:fit-view', { detail: { delay: 60 } }));
                  }
                }}
              />
            </div>
          )}

          {lastSyncError && activeProvider !== 'local' && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{lastSyncError}</span>
            </div>
          )}

          {/* Distinct Cloud Storage Backend Section */}
          <div className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-700/80 dark:bg-slate-900/75">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                {t('chooseBackend')}
              </h4>
              <span className="h-px flex-1 bg-slate-200/80 dark:bg-slate-800" />
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
              {PROVIDER_CARDS.map(({ id, label, tagline, badge, Icon }) => {
                const isSelected = selectedTab === id;
                const isCurrent = activeProvider === id;
                const meta = providerMetaBn(id, { label, tagline, badge });
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setSelectedTab(id);
                      setTestResult(null);
                      setGuideOpen(false);
                    }}
                    className={`flex flex-col justify-between rounded-xl border p-2.5 text-left transition ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-50/75 ring-2 ring-indigo-500/20 dark:border-indigo-400 dark:bg-indigo-950/45 dark:ring-indigo-400/25'
                        : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-slate-100/70 dark:border-slate-800 dark:bg-slate-800/40 dark:hover:border-slate-700 dark:hover:bg-slate-800/85'
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-1">
                      <span
                        className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                          isSelected
                            ? 'bg-indigo-600 text-white'
                            : 'bg-white text-slate-600 shadow-2xs dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          isCurrent
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-slate-200/80 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {isCurrent ? (isBn ? 'সক্রিয়' : 'Active') : meta.badge}
                      </span>
                    </div>
                    <div>
                      <span className="block text-xs font-bold text-slate-900 dark:text-white">
                        {meta.label}
                      </span>
                      <span className="mt-0.5 block text-[10px] leading-snug text-slate-500 dark:text-slate-400">
                        {meta.tagline}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Provider Panel */}
          {selectedTab === 'local' && (
            <div className="space-y-3 rounded-2xl border border-slate-200/90 bg-slate-50/60 p-4 dark:border-slate-700/70 dark:bg-slate-800/40">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                  <p className="font-bold text-slate-900 dark:text-white">
                    {isBn ? 'অফলাইন-ফার্স্ট লোকাল ব্রাউজার স্টোরেজ' : 'Offline-First Local Browser Storage'}
                  </p>
                  <p className="leading-relaxed">
                    {isBn ? (
                      <>
                        আপনার প্রজেক্টগুলো কোনো অ্যাকাউন্ট বা ক্লাউড সেটআপ ছাড়াই এই ব্রাউজারে নিরাপদে সংরক্ষিত থাকে। তবুও আপনি স্ট্যাটিক স্ন্যাপশট শেয়ার লিংক (<code className="font-mono">#share=...</code>) তৈরি করতে পারবেন। দূর থেকে লিংক বন্ধ করতে বা লাইভ সিঙ্ক করতে ওপর থেকে সুপাবেস, ফায়ারবেস, গুগল ড্রাইভ বা নিজস্ব API যুক্ত করুন।
                      </>
                    ) : (
                      <>
                        Your projects stay inside this browser&apos;s localStorage with zero accounts or
                        cloud setup. You can still generate self-contained Static Snapshot share links (
                        <code className="font-mono">#share=...</code>). To revoke links remotely or
                        collaborate live, connect Supabase, Firebase, Google Drive, or your own API above.
                      </>
                    )}
                  </p>
                </div>
              </div>
              {activeProvider !== 'local' && (
                <button
                  type="button"
                  onClick={handleActivateProvider}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                >
                  <HardDrive className="h-3.5 w-3.5" />
                  {isBn ? 'লোকাল ব্রাউজার স্টোরেজ ব্যবহার করুন' : 'Use Local Browser Storage'}
                </button>
              )}
            </div>
          )}

          {selectedTab === 'supabase' && (
            <div className="space-y-4 rounded-2xl border border-slate-200/90 bg-slate-50/60 p-4 dark:border-slate-700/70 dark:bg-slate-800/40">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {isBn ? 'সুপাবেস প্রজেক্ট URL' : 'Supabase Project URL'}
                  </label>
                  <input
                    type="url"
                    value={supabaseCfg.projectUrl}
                    onChange={(e) => updateSupabaseConfig({ projectUrl: e.target.value })}
                    placeholder="https://your-project-ref.supabase.co"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:bg-slate-900"
                  />
                </div>
                <SecretField
                  isBn={isBn}
                  label={isBn ? 'অ্যানন / পাবলিশেবল কী' : 'Anon / Publishable Key'}
                  value={supabaseCfg.anonKey}
                  onChange={(val) => updateSupabaseConfig({ anonKey: val })}
                  placeholder="eyJhbGciOi..."
                />
              </div>

              <SecretField
                isBn={isBn}
                label={
                  isBn
                    ? 'ওনার ওয়ার্কস্পেস সিক্রেট (আপনার ডেটা ব্যক্তিগত রাখে)'
                    : 'Owner Workspace Secret (Keeps Your Rows Private)'
                }
                value={supabaseCfg.ownerSecret}
                onChange={(val) => updateSupabaseConfig({ ownerSecret: val })}
                placeholder={
                  isBn
                    ? 'শক্তিশালী সিক্রেট তৈরি করতে "তৈরি করুন" চাপুন'
                    : 'Click Generate to create a strong workspace secret'
                }
                hint={
                  isBn
                    ? 'সুপাবেস RPC কল করার আগে SHA-256 হ্যাশ করা হয়। ভিজিটর লিংকে কখনো শেয়ার হয় না।'
                    : 'SHA-256 hashed before calling Supabase RPCs. Never shared inside visitor #live= links.'
                }
                onGenerate={() => updateSupabaseConfig({ ownerSecret: generateOwnerSecret() })}
              />

              {/* Collapsible SQL Guide */}
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setGuideOpen((v) => !v)}
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2">
                    <FileCode2 className="h-4 w-4 text-indigo-500" />
                    {isBn
                      ? 'SQL স্কিমা ও সিকিউরিটি সেটআপ (সুপাবেস SQL এডিটরে একবার রান করুন)'
                      : 'Setup SQL Schema & Row-Level Security (Run Once in Supabase SQL Editor)'}
                  </span>
                  {guideOpen ? (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                  )}
                </button>
                {guideOpen && (
                  <div className="space-y-2 border-t border-slate-100 p-3.5 dark:border-slate-800">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {isBn ? (
                          <>
                            আপনার ডাটাবেসে RLS ও রিভোক সুরক্ষাসহ <code className="font-mono">mizwork_projects</code> ও{' '}
                            <code className="font-mono">mizwork_shares</code> টেবিল তৈরি করে।
                          </>
                        ) : (
                          <>
                            Creates <code className="font-mono">mizwork_projects</code> &{' '}
                            <code className="font-mono">mizwork_shares</code> with RLS enabled and
                            revocation enforced on your DB.
                          </>
                        )}
                      </p>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={downloadSqlFile}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-700"
                        >
                          <DownloadCloud className="h-3 w-3" />
                          {isBn ? '.sql ডাউনলোড' : 'Download .sql'}
                        </button>
                        <button
                          type="button"
                          onClick={() => copySnippet(SUPABASE_SETUP_SQL, 'sql', 'Supabase SQL')}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-indigo-700 dark:hover:bg-indigo-500"
                        >
                          {copiedKey === 'sql' ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedKey === 'sql'
                            ? isBn
                              ? 'কপি হয়েছে'
                              : 'Copied'
                            : isBn
                            ? 'SQL কপি'
                            : 'Copy SQL'}
                        </button>
                      </div>
                    </div>
                    <pre className="max-h-52 overflow-auto rounded-xl border border-slate-200 bg-slate-100 p-3 font-mono text-[10px] leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                      {SUPABASE_SETUP_SQL}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          )}

          {selectedTab === 'firebase' && (
            <div className="space-y-4 rounded-2xl border border-slate-200/90 bg-slate-50/60 p-4 dark:border-slate-700/70 dark:bg-slate-800/40">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {isBn ? 'ফায়ারবেস রিয়েলটাইম ডাটাবেস URL' : 'Firebase Realtime Database URL'}
                  </label>
                  <input
                    type="url"
                    value={firebaseCfg.databaseUrl}
                    onChange={(e) => updateFirebaseConfig({ databaseUrl: e.target.value })}
                    placeholder="https://your-app-default-rtdb.firebaseio.com"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:bg-slate-900"
                  />
                </div>
                <SecretField
                  isBn={isBn}
                  label={
                    isBn
                      ? 'অথ / ডাটাবেস সিক্রেট টোকেন (ঐচ্ছিক)'
                      : 'Auth / Database Secret Token (Optional)'
                  }
                  value={firebaseCfg.authToken ?? ''}
                  onChange={(val) => updateFirebaseConfig({ authToken: val })}
                  placeholder={
                    isBn
                      ? 'বন্ধ করা লিংক পুনরুদ্ধারের জন্য সুপারিশকৃত'
                      : 'Recommended if restoring revoked links'
                  }
                  hint={
                    isBn
                      ? 'শুধুমাত্র আপনার ব্রাউজার থেকে পাঠানো হয়; ভিজিটরদের সাথে কখনো শেয়ার হয় না।'
                      : 'Sent only from your browser on owner requests; never shared with visitors.'
                  }
                />
              </div>

              <SecretField
                isBn={isBn}
                label={isBn ? 'ওনার ওয়ার্কস্পেস সিক্রেট' : 'Owner Workspace Secret'}
                value={firebaseCfg.ownerSecret}
                onChange={(val) => updateFirebaseConfig({ ownerSecret: val })}
                placeholder={
                  isBn
                    ? 'ব্যক্তিগত ডেটা পাথ তৈরি করতে "তৈরি করুন" চাপুন'
                    : 'Click Generate to isolate /mizwork/owners/<hash>'
                }
                onGenerate={() => updateFirebaseConfig({ ownerSecret: generateOwnerSecret() })}
              />

              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setGuideOpen((v) => !v)}
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-amber-500" />
                    {isBn
                      ? 'ফায়ারবেস রিয়েলটাইম ডাটাবেস সিকিউরিটি রুলস (JSON)'
                      : 'Firebase Realtime Database Security Rules (JSON)'}
                  </span>
                  {guideOpen ? (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                  )}
                </button>
                {guideOpen && (
                  <div className="space-y-2 border-t border-slate-100 p-3.5 dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {isBn
                          ? 'Firebase Console → Realtime Database → Rules-এ পেস্ট করুন। এটি ডিরেক্টরি লিস্টিং ও বন্ধ করা শেয়ার স্বয়ংক্রিয়ভাবে ব্লক করে।'
                          : 'Paste into Firebase Console → Realtime Database → Rules. Blocks directory listing and revoked shares natively.'}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          copySnippet(FIREBASE_RTDB_RULES_JSON, 'fb-rules', 'Firebase Rules JSON')
                        }
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-indigo-700 dark:hover:bg-indigo-500"
                      >
                        {copiedKey === 'fb-rules' ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedKey === 'fb-rules'
                          ? isBn
                            ? 'কপি হয়েছে'
                            : 'Copied'
                          : isBn
                          ? 'রুলস কপি'
                          : 'Copy Rules'}
                      </button>
                    </div>
                    <pre className="max-h-52 overflow-auto rounded-xl border border-slate-200 bg-slate-100 p-3 font-mono text-[10px] leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                      {FIREBASE_RTDB_RULES_JSON}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          )}

          {selectedTab === 'gdrive' && (
            <div className="space-y-4 rounded-2xl border border-slate-200/90 bg-slate-50/60 p-4 dark:border-slate-700/70 dark:bg-slate-800/40">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {isBn ? 'গুগল OAuth ওয়েব ক্লায়েন্ট ID' : 'Google OAuth Web Client ID'}
                  </label>
                  <input
                    type="text"
                    value={gdriveCfg.clientId}
                    onChange={(e) => updateGoogleDriveConfig({ clientId: e.target.value })}
                    placeholder="123456789-abc.apps.googleusercontent.com"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:bg-slate-900"
                  />
                </div>
                <SecretField
                  isBn={isBn}
                  label={
                    isBn
                      ? 'গুগল ক্লাউড API কী (AIza... দিয়ে শুরু)'
                      : 'Google Cloud API Key (Starts with AIza...)'
                  }
                  value={gdriveCfg.apiKey ?? ''}
                  onChange={(val) => updateGoogleDriveConfig({ apiKey: val })}
                  placeholder={isBn ? 'AIzaSy... (OAuth সিক্রেট নয়)' : 'AIzaSy... (NOT OAuth Client Secret)'}
                  hint={
                    isBn
                      ? 'পাবলিক লাইভ শেয়ার লিংকের জন্য প্রয়োজন। Credentials → Create Credentials → API key থেকে তৈরি করুন।'
                      : 'Required for public live share links. Create under Credentials → Create Credentials → API key (restrict to Google Drive API).'
                  }
                />
              </div>

              {(() => {
                const rawKey = (gdriveCfg.apiKey ?? '').trim();
                const looksLikeSecret = rawKey.startsWith('GOCSPX-');
                const looksLikeClientId = rawKey.endsWith('.apps.googleusercontent.com');
                if (!looksLikeSecret && !looksLikeClientId) return null;
                return (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      {looksLikeSecret
                        ? 'That looks like an OAuth Client Secret (GOCSPX-...), not a Google Cloud API Key. Create a separate API Key (starts with AIza...) under Credentials → Create Credentials → API key.'
                        : 'That looks like an OAuth Client ID, not a Google Cloud API Key (starts with AIza...).'}
                    </span>
                  </div>
                );
              })()}

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 dark:border-slate-700 dark:bg-slate-900">
                <div className="text-xs">
                  {gdriveSignedIn ? (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-4 w-4" />
                      {isBn
                        ? gdriveCfg.userEmail
                          ? `${gdriveCfg.userEmail} হিসেবে অনুমোদিত`
                          : 'গুগল ড্রাইভে অনুমোদিত'
                        : `Authorized ${gdriveCfg.userEmail ? `as ${gdriveCfg.userEmail}` : 'in Google Drive'}`}
                    </span>
                  ) : (
                    <span className="text-slate-500 dark:text-slate-400">
                      {isBn ? (
                        <>
                          এখনও সাইন ইন করা হয়নি (শুধুমাত্র MizWork ফাইলের জন্য{' '}
                          <code className="font-mono">drive.file</code> ব্যবহৃত হয়)
                        </>
                      ) : (
                        <>
                          Not signed in yet (uses <code className="font-mono">drive.file</code> scope
                          only for MizWork files)
                        </>
                      )}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {gdriveSignedIn && (
                    <button
                      type="button"
                      onClick={() => {
                        void revokeGoogleDriveToken(gdriveCfg.accessToken);
                        updateGoogleDriveConfig({
                          accessToken: '',
                          tokenExpiresAt: '',
                          userEmail: '',
                        });
                        if (activeProvider === 'gdrive') {
                          disconnectToLocal();
                        }
                        addToast({
                          message: 'Signed out of Google Drive & revoked token',
                          type: 'info',
                        });
                      }}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {isBn ? 'সাইন আউট' : 'Sign Out'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={syncingAction !== null}
                    onClick={handleGoogleSignIn}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
                  >
                    {syncingAction === 'oauth' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <KeyRound className="h-3.5 w-3.5" />
                    )}
                    {gdriveSignedIn
                      ? isBn
                        ? 'গুগল পুনরায় কানেক্ট'
                        : 'Reconnect Google'
                      : isBn
                      ? 'গুগল দিয়ে সাইন ইন'
                      : 'Sign in with Google'}
                  </button>
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setGuideOpen((v) => !v)}
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2">
                    <Cloud className="h-4 w-4 text-sky-500" />
                    {isBn
                      ? 'ধাপে ধাপে গুগল ড্রাইভ সেটআপ গাইড (OAuth ক্লায়েন্ট ID + API কী)'
                      : 'Step-by-Step Google Drive Setup Guide (OAuth Client ID + AIza API Key)'}
                  </span>
                  {guideOpen ? (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                  )}
                </button>
                {guideOpen && (
                  <div className="space-y-3 border-t border-slate-100 p-3.5 dark:border-slate-800">
                    {/* Quick distinction between the two keys */}
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="rounded-xl border border-sky-200/80 bg-sky-50/70 px-3 py-2 text-[11px] dark:border-sky-900/50 dark:bg-sky-950/35">
                        <p className="font-bold text-sky-900 dark:text-sky-200">
                          1. OAuth Client ID (.apps.googleusercontent.com)
                        </p>
                        <p className="mt-0.5 text-sky-800/90 dark:text-sky-300/90">
                          Lets <strong>you</strong> sign in, save projects, and revoke links inside
                          your Drive.
                        </p>
                      </div>
                      <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-3 py-2 text-[11px] dark:border-emerald-900/50 dark:bg-emerald-950/35">
                        <p className="font-bold text-emerald-900 dark:text-emerald-200">
                          2. Google Cloud API Key (Starts with AIza...)
                        </p>
                        <p className="mt-0.5 text-emerald-800/90 dark:text-emerald-300/90">
                          Lets <strong>visitors</strong> open your shared links without needing a
                          Google login.
                        </p>
                      </div>
                    </div>

                    {/* Current Origin Copy Pill */}
                    {typeof window !== 'undefined' && window.location?.origin && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] dark:border-slate-700 dark:bg-slate-800/70">
                        <div className="min-w-0 truncate text-slate-600 dark:text-slate-300">
                          <span className="font-semibold">Your MizWork Origin: </span>
                          <code className="font-mono font-semibold text-slate-900 dark:text-white">
                            {window.location.origin}
                          </code>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            copySnippet(
                              window.location.origin,
                              'gdrive-origin',
                              'MizWork Origin URL'
                            )
                          }
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-indigo-700 dark:hover:bg-indigo-500"
                        >
                          {copiedKey === 'gdrive-origin' ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedKey === 'gdrive-origin' ? 'Copied' : 'Copy Origin'}
                        </button>
                      </div>
                    )}

                    {/* 5 Numbered Structured Cards */}
                    <ol className="space-y-2">
                      {GOOGLE_DRIVE_SETUP_STEPS.map((step, i) => (
                        <li
                          key={step.title}
                          className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-800/40"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-[10px] font-bold text-white">
                                {i + 1}
                              </span>
                              <span className="text-xs font-bold text-slate-900 dark:text-white">
                                {step.title}
                              </span>
                              <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                                {step.badge}
                              </span>
                            </div>

                            {step.actionUrl && step.actionLabel && (
                              <a
                                href={step.actionUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-indigo-600 transition hover:bg-indigo-50 dark:border-indigo-800/70 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950/60"
                              >
                                <span>{step.actionLabel}</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            )}
                          </div>
                          <p className="mt-1.5 pl-7 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                            {step.detail}
                          </p>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            </div>
          )}

          {selectedTab === 'custom_api' && (
            <div className="space-y-4 rounded-2xl border border-slate-200/90 bg-slate-50/60 p-4 dark:border-slate-700/70 dark:bg-slate-800/40">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {isBn ? 'API বেস URL' : 'API Base URL'}
                  </label>
                  <input
                    type="url"
                    value={customApiCfg.baseUrl}
                    onChange={(e) => updateCustomApiConfig({ baseUrl: e.target.value })}
                    placeholder="https://api.your-domain.com"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:bg-slate-900"
                  />
                </div>
                <SecretField
                  isBn={isBn}
                  label={isBn ? 'ওনার বিয়ারার API কী' : 'Owner Bearer API Key'}
                  value={customApiCfg.apiKey}
                  onChange={(val) => updateCustomApiConfig({ apiKey: val })}
                  placeholder={isBn ? 'সার্ভারের MIZWORK_API_KEY দিন' : 'Enter your server MIZWORK_API_KEY'}
                  onGenerate={() => updateCustomApiConfig({ apiKey: generateOwnerSecret() })}
                />
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setGuideOpen((v) => !v)}
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2">
                    <Terminal className="h-4 w-4 text-emerald-500" />
                    {isBn
                      ? 'REST কন্ট্রাক্ট ও Node/Express স্টার্টার সার্ভার'
                      : 'Open REST Contract & Node/Express Starter Server'}
                  </span>
                  {guideOpen ? (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                  )}
                </button>
                {guideOpen && (
                  <div className="space-y-3 border-t border-slate-100 p-3.5 dark:border-slate-800">
                    <pre className="overflow-auto rounded-xl border border-slate-200 bg-slate-100 p-3 font-mono text-[10px] leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                      {CUSTOM_API_CONTRACT_SUMMARY}
                    </pre>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Express Reference Server
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          copySnippet(
                            CUSTOM_API_STARTER_JS,
                            'custom-api',
                            'Express Starter Server'
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-indigo-700 dark:hover:bg-indigo-500"
                      >
                        {copiedKey === 'custom-api' ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedKey === 'custom-api' ? 'Copied' : 'Copy Server Code'}
                      </button>
                    </div>
                    <pre className="max-h-48 overflow-auto rounded-xl border border-slate-200 bg-slate-100 p-3 font-mono text-[10px] leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                      {CUSTOM_API_STARTER_JS}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Security & Auto-Sync Options for Remote Providers */}
          {selectedTab !== 'local' && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                role="switch"
                aria-checked={autoSync}
                onClick={() => setAutoSync(!autoSync)}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-left transition hover:border-slate-300 hover:bg-slate-100/70 dark:border-slate-800 dark:bg-slate-800/40 dark:hover:border-slate-700 dark:hover:bg-slate-800/80"
              >
                <div>
                  <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {isBn ? 'প্রজেক্ট এডিট অটো-সিঙ্ক' : 'Auto-Sync Project Edits'}
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    {isBn
                      ? 'আপনার সংযুক্ত স্টোরেজে পরিবর্তনগুলো স্বয়ংক্রিয়ভাবে সেভ হবে'
                      : 'Automatically save changes to your connected storage'}
                  </span>
                </div>
                <span
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                    autoSync ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                      autoSync ? 'translate-x-4.5' : 'translate-x-0.5'
                    }`}
                  />
                </span>
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={rememberCredentials}
                onClick={() => setRememberCredentials(!rememberCredentials)}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-left transition hover:border-slate-300 hover:bg-slate-100/70 dark:border-slate-800 dark:bg-slate-800/40 dark:hover:border-slate-700 dark:hover:bg-slate-800/80"
              >
                <div>
                  <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {isBn ? 'লগইন তথ্য সংরক্ষণ করুন' : 'Remember Credentials'}
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    {isBn
                      ? 'লোকাল ব্রাউজারে কী সংরক্ষণ থাকবে (বন্ধ থাকলে শুধু সেশন মেমোরিতে)'
                      : 'Persist keys locally (off = session memory only)'}
                  </span>
                </div>
                <span
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                    rememberCredentials ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                      rememberCredentials ? 'translate-x-4.5' : 'translate-x-0.5'
                    }`}
                  />
                </span>
              </button>
            </div>
          )}

          {/* Inline Connection Test Feedback */}
          {testResult && (
            <div
              className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
                testResult.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : testResult.needsSchemaSetup
                  ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200'
                  : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <div>
                <p className="font-semibold">{testResult.message}</p>
                {testResult.details && <p className="mt-0.5 text-[11px] opacity-90">{testResult.details}</p>}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/90 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900/95">
          <button
            type="button"
            onClick={() => {
              clearAllCredentials();
              setSelectedTab('local');
              setTestResult(null);
              addToast({ message: 'Cleared all saved storage credentials', type: 'info' });
            }}
            className="inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('clearCredentials')}
          </button>

          {selectedTab !== 'local' ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={testing || syncingAction !== null}
                onClick={handleTestConnection}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plug className="h-3.5 w-3.5" />}
                {t('testConnection')}
              </button>

              <button
                type="button"
                disabled={testing || syncingAction !== null}
                onClick={handlePullAll}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {syncingAction === 'pull' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <DownloadCloud className="h-3.5 w-3.5" />
                )}
                {t('pullFromStorage')}
              </button>

              <button
                type="button"
                disabled={testing || syncingAction !== null}
                onClick={handlePushAll}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:border-indigo-700 dark:hover:bg-indigo-900/75"
              >
                {syncingAction === 'push' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <UploadCloud className="h-3.5 w-3.5" />
                )}
                {t('pushAll')} ({n(projects.length)})
              </button>

              <button
                type="button"
                disabled={testing || syncingAction !== null}
                onClick={handleActivateProvider}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
              >
                {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />}
                {t('saveAndActivate')}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 dark:bg-indigo-600 dark:hover:bg-indigo-500"
            >
              {t('done')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
