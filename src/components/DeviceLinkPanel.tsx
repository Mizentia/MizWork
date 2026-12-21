import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileKey2,
  KeyRound,
  Link2,
  Loader2,
  QrCode,
  Smartphone,
  Sparkles,
  Upload,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useT } from '../i18n/translations';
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
import { useStorageStore } from '../store/useStorageStore';
import { useWorkflowStore } from '../store/useWorkflowStore';
import type { StorageConfig, StorageProviderType } from '../types/storage';
import {
  createDeviceSyncBundle,
  generateDevicePin,
  inspectDeviceSyncCode,
  isRemoteProvider,
  unlockDeviceSyncCode,
  type DeviceSyncBundle,
  type RemoteStorageProvider,
} from '../utils/deviceLink';
import { PROVIDER_LABELS } from '../utils/shareLink';
import { QRScannerModal } from './QRScannerModal';

type DevicePanelMode = 'send' | 'receive';
type ExpiryOption = '15m' | '24h' | '7d' | 'never';

const EXPIRY_MINUTES: Record<ExpiryOption, number | null> = {
  '15m': 15,
  '24h': 24 * 60,
  '7d': 7 * 24 * 60,
  never: null,
};

interface DeviceLinkPanelProps {
  selectedProvider: StorageProviderType;
  activeProvider: StorageProviderType;
  buildConfigForProvider: (tab: StorageProviderType) => StorageConfig;
  onWithSuppressedSync?: (fn: () => void) => void;
  onDeviceConnected: (provider: RemoteStorageProvider, needsGoogleSignIn?: boolean) => void;
}

export function DeviceLinkPanel({
  selectedProvider,
  activeProvider,
  buildConfigForProvider,
  onWithSuppressedSync,
  onDeviceConnected,
}: DeviceLinkPanelProps) {
  const addToast = useWorkflowStore((s) => s.addToast);
  const approvalRelayUrl = useStorageStore((s) => s.approvalRelayUrl ?? '');
  const { language, t } = useT();
  const isBn = language === 'bn';

  const exportProvider: RemoteStorageProvider | null = isRemoteProvider(selectedProvider)
    ? selectedProvider
    : isRemoteProvider(activeProvider)
    ? activeProvider
    : null;

  const [mode, setMode] = useState<DevicePanelMode>(() => (exportProvider ? 'send' : 'receive'));

  // Send (Device 1) state
  const [sendPin, setSendPin] = useState(() => generateDevicePin(8));
  const [showSendPin, setShowSendPin] = useState(false);
  const [expiry, setExpiry] = useState<ExpiryOption>('24h');
  const [generating, setGenerating] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [bundle, setBundle] = useState<DeviceSyncBundle | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Receive (Device 2) state
  const [receiveInput, setReceiveInput] = useState('');
  const [receivePin, setReceivePin] = useState('');
  const [showReceivePin, setShowReceivePin] = useState(false);
  const [receiveRemember, setReceiveRemember] = useState(true);
  const [qrScannerMode, setQrScannerMode] = useState<'receive' | 'approve' | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [receiveFeedback, setReceiveFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Bidirectional Live QR Approval inside DeviceLinkPanel
  // 1) Receive tab: Show QR on THIS (new) device so logged-in device can scan & approve
  const receiveApprovalRef = useRef<LiveApprovalSession | null>(null);
  const [receiveApprovalSession, setReceiveApprovalSession] = useState<LiveApprovalSession | null>(
    null
  );
  const [receiveApprovalQr, setReceiveApprovalQr] = useState<string | null>(null);
  const [receiveApprovalWaiting, setReceiveApprovalWaiting] = useState(false);

  // 2) Send tab: Scan new device's QR from THIS (logged-in) device to approve it
  const [pendingApproveReq, setPendingApproveReq] = useState<PendingApprovalRequest | null>(null);
  const [approvingScanned, setApprovingScanned] = useState(false);

  useEffect(() => {
    return () => {
      receiveApprovalRef.current?.cancel();
      receiveApprovalRef.current = null;
    };
  }, []);

  useEffect(() => {
    setBundle(null);
    setQrDataUrl(null);
    setSendError(null);
  }, [exportProvider]);

  const inspectedReceive = useMemo(() => {
    if (!receiveInput.trim()) return null;
    return inspectDeviceSyncCode(receiveInput);
  }, [receiveInput]);

  const copyValue = async (text: string, key: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(key);
      addToast({ message: `Copied ${label}`, type: 'success' });
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      addToast({ message: `Could not copy ${label} automatically`, type: 'info' });
    }
  };

  const handleGenerateBundle = async () => {
    if (!exportProvider) {
      setSendError('Select and configure a cloud storage provider (Firebase, Supabase, Google Drive, or Custom API) first.');
      return;
    }
    setGenerating(true);
    setSendError(null);
    try {
      const cfg = buildConfigForProvider(exportProvider);
      const nextBundle = await createDeviceSyncBundle(
        cfg,
        exportProvider,
        sendPin,
        EXPIRY_MINUTES[expiry]
      );
      setBundle(nextBundle);

      try {
        const qr = await QRCode.toDataURL(nextBundle.url, {
          width: 220,
          margin: 2,
          errorCorrectionLevel: 'M',
          color: { dark: '#0f172a', light: '#ffffff' },
        });
        setQrDataUrl(qr);
      } catch {
        setQrDataUrl(null);
      }

      addToast({
        message: `Created encrypted login kit for ${PROVIDER_LABELS[exportProvider]}`,
        type: 'success',
      });
    } catch (err) {
      setBundle(null);
      setQrDataUrl(null);
      setSendError(err instanceof Error ? err.message : 'Could not create device login kit.');
    } finally {
      setGenerating(false);
    }
  };

  const handleDownloadKeyFile = () => {
    if (!bundle) return;
    const blob = new Blob([bundle.fileContent], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = bundle.fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    addToast({ message: `Downloaded ${bundle.fileName}`, type: 'success' });
  };

  const handleDownloadQrPng = () => {
    if (!qrDataUrl || !bundle) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `mizwork-${bundle.provider}-login-qr.png`;
    a.click();
    addToast({ message: 'Downloaded Login QR PNG', type: 'success' });
  };

  const handleImportKeyFile = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      setReceiveInput(text.trim());
      setReceiveFeedback(null);
      addToast({ message: `Loaded ${file.name} — enter your PIN to unlock`, type: 'info' });
    } catch {
      setReceiveFeedback({ ok: false, message: 'Could not read the selected key file.' });
    }
  };

  const handleStartReceiveApprovalQr = async () => {
    receiveApprovalRef.current?.cancel();
    setReceiveFeedback(null);
    setReceiveApprovalWaiting(true);
    setReceiveApprovalQr(null);
    try {
      const session = await startLiveApprovalSession(approvalRelayUrl);
      receiveApprovalRef.current = session;
      setReceiveApprovalSession(session);
      const qr = await QRCode.toDataURL(session.approveUrl, {
        width: 200,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      setReceiveApprovalQr(qr);

      const decision = await session.waitForDecision();
      if (receiveApprovalRef.current !== session) return;
      setReceiveApprovalWaiting(false);

      if (decision.status === 'approved') {
        const res = await connectDeviceFromPayload(decision.payload, onWithSuppressedSync, {
          rememberCredentials: receiveRemember,
        });
        setReceiveFeedback({ ok: res.ok, message: res.message });
        if (res.ok) {
          addToast({ message: res.message, type: 'success' });
          setReceiveApprovalSession(null);
          setReceiveApprovalQr(null);
          onDeviceConnected(res.provider, res.needsGoogleSignIn);
        }
      } else if (decision.status === 'denied') {
        setReceiveFeedback({
          ok: false,
          message: isBn
            ? 'অন্য ডিভাইস থেকে অনুরোধটি বাতিল করা হয়েছে।'
            : 'Login request was denied by your other device.',
        });
        setReceiveApprovalSession(null);
      } else if (decision.status === 'expired') {
        setReceiveFeedback({
          ok: false,
          message: isBn
            ? 'QR কোডের মেয়াদ শেষ হয়েছে। আবার চেষ্টা করুন।'
            : 'Approval QR expired. Generate a new one.',
        });
        setReceiveApprovalSession(null);
      } else if (decision.status === 'error') {
        setReceiveFeedback({ ok: false, message: decision.message });
      }
    } catch (err) {
      setReceiveApprovalWaiting(false);
      setReceiveFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Could not create approval QR.',
      });
    }
  };

  const handleReceiveConnect = async () => {
    if (!receiveInput.trim()) {
      setReceiveFeedback({
        ok: false,
        message: 'Paste a Login Link, Sync Code (MIZDEV1-...), or import a .mizkey file first.',
      });
      return;
    }
    if (!receivePin.trim()) {
      setReceiveFeedback({ ok: false, message: 'Enter the security PIN / passcode.' });
      return;
    }

    setConnecting(true);
    setReceiveFeedback(null);
    try {
      const unlocked = await unlockDeviceSyncCode(receiveInput, receivePin);
      if (!unlocked.ok) {
        setReceiveFeedback({ ok: false, message: unlocked.message });
        return;
      }

      const res = await connectDeviceFromPayload(unlocked.payload, onWithSuppressedSync, {
        rememberCredentials: receiveRemember,
      });
      setReceiveFeedback({ ok: res.ok, message: res.message });
      if (res.ok) {
        addToast({ message: res.message, type: 'success' });
        setReceiveInput('');
        setReceivePin('');
        onDeviceConnected(res.provider, res.needsGoogleSignIn);
      } else {
        addToast({ message: res.message, type: 'error' });
      }
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border-2 border-violet-300/90 bg-gradient-to-br from-violet-50/95 via-indigo-50/75 to-white p-4 shadow-md ring-1 ring-violet-500/10 dark:border-violet-500/45 dark:bg-gradient-to-br dark:from-violet-950/55 dark:via-indigo-950/40 dark:to-slate-900/95 dark:ring-violet-400/15">
      {/* Header + Send/Receive Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
            <Smartphone className="h-4 w-4" />
          </span>
          <div>
            <h4 className="text-xs font-bold text-slate-900 dark:text-white">
              {t('multiDeviceTitle')}
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('multiDeviceSubtitle')}
            </p>
          </div>
        </div>

        <div className="inline-grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setMode('send')}
            className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
              mode === 'send'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            {t('sendFromHere')}
          </button>
          <button
            type="button"
            onClick={() => setMode('receive')}
            className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
              mode === 'receive'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            {t('loginOnThisDevice')}
          </button>
        </div>
      </div>

      {/* SEND MODE */}
      {mode === 'send' && (
        <div className="space-y-3">
          {!exportProvider ? (
            <div className="rounded-xl border border-amber-200/80 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              Select a cloud provider above (<strong>Firebase RTDB</strong>,{' '}
              <strong>Supabase</strong>, <strong>Google Drive</strong>, or{' '}
              <strong>Custom REST API</strong>) and enter its credentials first to generate a
              multi-device login kit. Already have a code from another device? Switch to{' '}
              <button
                type="button"
                onClick={() => setMode('receive')}
                className="font-bold underline"
              >
                Login on This Device
              </button>
              .
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {/* Security PIN */}
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      One-Time Security PIN / Passcode
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setSendPin(generateDevicePin(8));
                        setBundle(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-600 transition hover:bg-indigo-100 dark:bg-indigo-950/70 dark:text-indigo-300 dark:hover:bg-indigo-900/75"
                    >
                      <Sparkles className="h-2.5 w-2.5" />
                      New PIN
                    </button>
                  </div>
                  <div className="relative flex items-center">
                    <input
                      type={showSendPin ? 'text' : 'password'}
                      value={sendPin}
                      onChange={(e) => {
                        setSendPin(e.target.value);
                        setBundle(null);
                      }}
                      placeholder="Min 6 chars (e.g., K7M9-P4X2)"
                      className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-9 pl-3 font-mono text-xs font-bold tracking-wider text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-indigo-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSendPin((v) => !v)}
                      aria-label={showSendPin ? 'Hide PIN' : 'Show PIN'}
                      className="absolute right-2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      {showSendPin ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>

                {/* Expiry */}
                <div>
                  <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <Clock className="h-3.5 w-3.5 text-slate-400" />
                    Kit Expiry
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: '15m', label: '15 min' },
                        { id: '24h', label: '24 hours' },
                        { id: '7d', label: '7 days' },
                        { id: 'never', label: 'No expiry' },
                      ] as { id: ExpiryOption; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setExpiry(opt.id);
                          setBundle(null);
                        }}
                        className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                          expiry === opt.id
                            ? 'bg-indigo-600 text-white'
                            : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Encrypts your <strong>{PROVIDER_LABELS[exportProvider]}</strong> connection
                  locally with AES-256-GCM before sharing.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setQrScannerMode('approve')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-white px-3 py-2 text-xs font-semibold text-indigo-700 shadow-2xs transition hover:bg-indigo-50 dark:border-indigo-700 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950/60"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    {isBn ? 'নতুন ডিভাইসের QR স্ক্যান করুন' : 'Scan New Device QR'}
                  </button>
                  <button
                    type="button"
                    disabled={generating}
                    onClick={() => void handleGenerateBundle()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
                  >
                    {generating ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <QrCode className="h-3.5 w-3.5" />
                    )}
                    {t('generateLoginKit')}
                  </button>
                </div>
              </div>

              {pendingApproveReq && exportProvider && (
                <div className="space-y-2.5 rounded-2xl border-2 border-indigo-500/70 bg-white p-3.5 shadow-sm dark:border-indigo-500/60 dark:bg-slate-900">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-900 dark:text-white">
                      {pendingApproveReq.deviceName} ·{' '}
                      <span className="font-mono text-indigo-600 dark:text-indigo-400">
                        {pendingApproveReq.verificationCode}
                      </span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={approvingScanned}
                        onClick={async () => {
                          setApprovingScanned(true);
                          try {
                            await denyDeviceLoginRequest(pendingApproveReq, approvalRelayUrl);
                            setPendingApproveReq(null);
                            addToast({ message: 'Denied login request', type: 'info' });
                          } finally {
                            setApprovingScanned(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        <XCircle className="h-3 w-3" />
                        {isBn ? 'বাতিল' : 'Deny'}
                      </button>
                      <button
                        type="button"
                        disabled={approvingScanned}
                        onClick={async () => {
                          setApprovingScanned(true);
                          try {
                            await approveDeviceLoginRequest(
                              pendingApproveReq,
                              buildConfigForProvider(exportProvider),
                              exportProvider
                            );
                            setPendingApproveReq(null);
                            addToast({
                              message: `Approved ${pendingApproveReq.deviceName}!`,
                              type: 'success',
                            });
                          } catch (err) {
                            setSendError(
                              err instanceof Error ? err.message : 'Approval failed.'
                            );
                          } finally {
                            setApprovingScanned(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                      >
                        {approvingScanned ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <UserCheck className="h-3 w-3" />
                        )}
                        {isBn ? 'অনুমতি দিন' : 'Approve'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {sendError && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{sendError}</span>
                </div>
              )}

              {bundle && (
                <div className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-[190px_1fr] dark:border-slate-700 dark:bg-slate-900">
                  {/* Method 1: Scan QR Code */}
                  <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      1. Scan QR Code
                    </span>
                    {qrDataUrl ? (
                      <div className="rounded-xl bg-white p-2 shadow-xs ring-1 ring-slate-200 dark:bg-white dark:ring-slate-700">
                        <img
                          src={qrDataUrl}
                          alt="Encrypted MizWork Device Login QR Code"
                          className="h-36 w-36 object-contain"
                        />
                      </div>
                    ) : (
                      <div className="flex h-36 w-36 items-center justify-center rounded-xl bg-slate-100 text-center text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        Use link or code on right
                      </div>
                    )}
                    {qrDataUrl && (
                      <button
                        type="button"
                        onClick={handleDownloadQrPng}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        <Download className="h-3 w-3" />
                        Save QR
                      </button>
                    )}
                  </div>

                  {/* Methods 2, 3, 4: No-Scan Options */}
                  <div className="flex flex-col justify-between space-y-3">
                    <div className="space-y-2.5">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Or Login Without Scanning (3 Ways)
                      </span>

                      {/* Method 2: Login Link */}
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
                        <div className="min-w-0">
                          <span className="flex items-center gap-1 text-xs font-bold text-slate-800 dark:text-slate-100">
                            <Link2 className="h-3.5 w-3.5 text-indigo-500" />
                            2. Direct Login Link
                          </span>
                          <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">
                            Send via WhatsApp, Telegram, or Email &amp; tap to connect
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void copyValue(bundle.url, 'link', 'Device Login Link')}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-indigo-700 dark:hover:bg-indigo-500"
                        >
                          {copiedField === 'link' ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedField === 'link' ? 'Copied' : 'Copy Link'}
                        </button>
                      </div>

                      {/* Method 3: Encrypted Sync Code */}
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
                        <div className="min-w-0">
                          <span className="flex items-center gap-1 text-xs font-bold text-slate-800 dark:text-slate-100">
                            <KeyRound className="h-3.5 w-3.5 text-emerald-500" />
                            3. Sync Code ({bundle.code.slice(0, 14)}...)
                          </span>
                          <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">
                            Paste in &ldquo;Login on This Device&rdquo; without opening any URL
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void copyValue(bundle.code, 'code', 'Sync Code')}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          {copiedField === 'code' ? (
                            <Check className="h-3 w-3 text-emerald-500" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedField === 'code' ? 'Copied' : 'Copy Code'}
                        </button>
                      </div>

                      {/* Method 4: Encrypted .mizkey File */}
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
                        <div className="min-w-0">
                          <span className="flex items-center gap-1 text-xs font-bold text-slate-800 dark:text-slate-100">
                            <FileKey2 className="h-3.5 w-3.5 text-amber-500" />
                            4. Encrypted Key File (.mizkey)
                          </span>
                          <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">
                            Save or transfer offline &amp; import on any device
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleDownloadKeyFile}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          <Download className="h-3 w-3" />
                          Download
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-50/80 px-2.5 py-1.5 text-[11px] text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
                      <span>
                        PIN required on new device:{' '}
                        <strong className="font-mono tracking-wider">
                          {showSendPin ? sendPin : '•••••••••'}
                        </strong>
                      </span>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setShowSendPin((v) => !v)}
                          className="font-semibold underline hover:text-emerald-950 dark:hover:text-emerald-100"
                        >
                          {showSendPin ? 'Hide' : 'Reveal'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void copyValue(sendPin, 'pin', 'Security PIN')}
                          className="font-bold underline hover:text-emerald-950 dark:hover:text-emerald-100"
                        >
                          {copiedField === 'pin' ? 'PIN Copied' : 'Copy PIN'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* RECEIVE MODE (Bidirectional QR Scan + Show QR + Link/Code/File) */}
      {mode === 'receive' && (
        <div className="space-y-3">
          {/* Bidirectional QR Action Bar */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setQrScannerMode('receive')}
              className="flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3.5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700 dark:hover:bg-indigo-500"
            >
              <Camera className="h-4 w-4" />
              <span>{isBn ? 'ক্যামেরা দিয়ে QR স্ক্যান করুন' : 'Scan QR with Camera'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleStartReceiveApprovalQr()}
              className="flex items-center justify-center gap-2 rounded-xl border border-indigo-300 bg-white px-3.5 py-2.5 text-xs font-bold text-indigo-700 shadow-2xs transition hover:bg-indigo-50 dark:border-indigo-700 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950/60"
            >
              <QrCode className="h-4 w-4" />
              <span>
                {isBn
                  ? 'এই ডিভাইসে QR দেখান (পুরনো ডিভাইস স্ক্যান করবে)'
                  : 'Show QR Here (Scan from Logged-in Device)'}
              </span>
            </button>
          </div>

          {receiveApprovalSession && receiveApprovalQr && (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-indigo-200 bg-white p-3.5 sm:flex-row dark:border-indigo-800 dark:bg-slate-900">
              <div className="shrink-0 rounded-xl bg-white p-2 shadow-xs ring-1 ring-slate-200">
                <img src={receiveApprovalQr} alt="New Device Approval QR" className="h-32 w-32" />
              </div>
              <div className="flex-1 space-y-1.5 text-xs">
                <p className="font-bold text-slate-900 dark:text-white">
                  {isBn
                    ? 'পুরনো ডিভাইস থেকে এই QR স্ক্যান করে অনুমোদন দিন'
                    : 'Scan this QR from your logged-in device to approve'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Code:{' '}
                  <strong className="font-mono text-indigo-600 dark:text-indigo-400">
                    {receiveApprovalSession.approvalCode}
                  </strong>{' '}
                  · Verify:{' '}
                  <strong className="font-mono text-amber-700 dark:text-amber-300">
                    {receiveApprovalSession.verificationCode}
                  </strong>
                </p>
                {receiveApprovalWaiting && (
                  <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    {isBn ? 'অনুমতির জন্য অপেক্ষা করা হচ্ছে...' : 'Waiting for approval...'}
                  </p>
                )}
              </div>
            </div>
          )}

          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Paste Login Link, Sync Code (MIZDEV1-...), or Import .mizkey File
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".mizkey,.json,text/plain"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    void handleImportKeyFile(file);
                    e.currentTarget.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Upload className="h-3 w-3" />
                  Import .mizkey File
                </button>
              </div>
            </div>
            <textarea
              rows={2}
              value={receiveInput}
              onChange={(e) => {
                setReceiveInput(e.target.value);
                setReceiveFeedback(null);
              }}
              placeholder="Paste https://.../#device=MIZDEV1-... or MIZDEV1-... code here"
              className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-[11px] text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-indigo-400"
            />
            {inspectedReceive && (
              <p
                className={`mt-1 text-[11px] font-semibold ${
                  inspectedReceive.ok && !inspectedReceive.expired
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {inspectedReceive.ok
                  ? inspectedReceive.expired
                    ? `Expired ${PROVIDER_LABELS[inspectedReceive.provider]} login code — generate a new one.`
                    : `Detected ${PROVIDER_LABELS[inspectedReceive.provider]} login kit${
                        inspectedReceive.expiresAt
                          ? ` · expires ${new Date(inspectedReceive.expiresAt).toLocaleString()}`
                          : ''
                      }`
                  : inspectedReceive.message}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Security PIN / Passcode
              </label>
              <div className="relative flex items-center">
                <input
                  type={showReceivePin ? 'text' : 'password'}
                  value={receivePin}
                  onChange={(e) => {
                    setReceivePin(e.target.value);
                    setReceiveFeedback(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleReceiveConnect();
                    }
                  }}
                  placeholder="Enter the PIN shown on your first device"
                  className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-9 pl-3 font-mono text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-indigo-400"
                />
                <button
                  type="button"
                  onClick={() => setShowReceivePin((v) => !v)}
                  aria-label={showReceivePin ? 'Hide PIN' : 'Show PIN'}
                  className="absolute right-2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {showReceivePin ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            <button
              type="button"
              disabled={
                connecting ||
                !receiveInput.trim() ||
                !receivePin.trim() ||
                Boolean(inspectedReceive && (!inspectedReceive.ok || inspectedReceive.expired))
              }
              onClick={() => void handleReceiveConnect()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
            >
              {connecting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <KeyRound className="h-3.5 w-3.5" />
              )}
              {t('unlockConnectPull')}
            </button>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={receiveRemember}
              onChange={(e) => setReceiveRemember(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span>Remember credentials on this device (uncheck on shared/public computers)</span>
          </label>

          {receiveFeedback && (
            <div
              className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
                receiveFeedback.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
              }`}
            >
              {receiveFeedback.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span>{receiveFeedback.message}</span>
            </div>
          )}
        </div>
      )}

      <QRScannerModal
        open={qrScannerMode !== null}
        onScan={async (decodedText) => {
          const activeMode = qrScannerMode;
          setQrScannerMode(null);
          if (activeMode === 'approve') {
            const norm = normalizeApprovalCode(decodedText);
            if (norm.length >= 6) {
              const res = await lookupDeviceApprovalRequest(
                formatApprovalCode(norm),
                approvalRelayUrl
              );
              if (res.ok) {
                setPendingApproveReq(res.request);
                setSendError(null);
              } else {
                setSendError(res.message);
              }
            } else {
              setSendError(
                isBn
                  ? 'এটি নতুন ডিভাইসের Approval QR কোড নয়।'
                  : 'Not a valid new-device Approval QR code.'
              );
            }
            return;
          }
          setReceiveInput(decodedText);
          setReceiveFeedback(null);
          addToast({
            message: 'QR code scanned — enter the security PIN to unlock & connect',
            type: 'success',
          });
        }}
        onClose={() => setQrScannerMode(null)}
      />
    </div>
  );
}
