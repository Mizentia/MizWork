import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Check,
  CheckSquare,
  Clock,
  Cloud,
  Copy,
  Database,
  ExternalLink,
  Eye,
  KeyRound,
  Languages,
  Link2,
  Loader2,
  Lock,
  Monitor,
  Moon,
  Pencil,
  Radio,
  RefreshCw,
  RotateCcw,
  Share2,
  Shield,
  SlidersHorizontal,
  Sun,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { translateUiString } from '../i18n/bnDictionary';
import { useT } from '../i18n/translations';
import { formatProviderError, getStorageAdapter, isProviderConfigured } from '../storage/storageManager';
import { useStorageStore } from '../store/useStorageStore';
import { useWorkflowStore } from '../store/useWorkflowStore';
import type { CloudShareRecord } from '../types/storage';
import type {
  ShareAllowedViews,
  ShareImportMode,
  ShareLanguageLock,
  SharePermissions,
  ShareRolePreset,
  ShareThemeLock,
} from '../types/workflow';
import { sha256Hex } from '../utils/crypto';
import {
  clampDefaultView,
  detectRolePreset,
  encodeLiveShareUrl,
  encodeSharePayload,
  PROVIDER_LABELS,
  ROLE_PRESET_PERMISSIONS,
  SHARE_ROLE_LABELS,
} from '../utils/shareLink';

interface ShareProjectModalProps {
  open: boolean;
  onClose: () => void;
  onOpenStorageSettings: () => void;
}

type ShareModeTab = 'live' | 'snapshot';
type LiveSubTab = 'create' | 'manage';
type ExpiryPreset = 'never' | '24h' | '7d' | '30d' | 'custom';

function computeExpiryIso(preset: ExpiryPreset, customDate: string): string | undefined {
  const now = Date.now();
  if (preset === '24h') return new Date(now + 24 * 60 * 60 * 1000).toISOString();
  if (preset === '7d') return new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString();
  if (preset === '30d') return new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString();
  if (preset === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(customDate)) {
    return new Date(`${customDate}T23:59:59`).toISOString();
  }
  return undefined;
}

function ToggleRow({
  label,
  hint,
  checked,
  disabled = false,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-left transition hover:border-slate-300 hover:bg-slate-100/70 disabled:cursor-not-allowed disabled:opacity-55 dark:border-slate-800 dark:bg-slate-800/40 dark:hover:border-slate-700 dark:hover:bg-slate-800/80"
    >
      <div className="min-w-0 flex-1">
        <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
          {label}
        </span>
        <span className="block text-[11px] leading-snug text-slate-500 dark:text-slate-400">
          {hint}
        </span>
      </div>
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-4.5' : 'translate-x-0.5'
          }`}
        />
      </span>
    </button>
  );
}

interface SharePermissionsEditorProps {
  permissions: SharePermissions;
  onChange: (next: SharePermissions) => void;
  shareLabel: string;
  onShareLabelChange: (val: string) => void;
  expiryPreset: ExpiryPreset;
  onExpiryPresetChange: (preset: ExpiryPreset) => void;
  customExpiryDate: string;
  onCustomExpiryDateChange: (val: string) => void;
  isLiveMode: boolean;
  supportsWriteBack: boolean;
  compact?: boolean;
}

function SharePermissionsEditor({
  permissions,
  onChange,
  shareLabel,
  onShareLabelChange,
  expiryPreset,
  onExpiryPresetChange,
  customExpiryDate,
  onCustomExpiryDateChange,
  isLiveMode,
  supportsWriteBack,
  compact = false,
}: SharePermissionsEditorProps) {
  const updatePerm = (patch: Partial<SharePermissions>) => {
    const merged: SharePermissions = {
      ...permissions,
      ...patch,
    };
    if (patch.allowedViews !== undefined) {
      merged.defaultView = clampDefaultView(patch.allowedViews, merged.defaultView);
    }
    onChange({
      ...merged,
      role: detectRolePreset(merged),
    });
  };

  const applyPreset = (preset: Exclude<ShareRolePreset, 'custom'>) => {
    onChange({
      ...ROLE_PRESET_PERMISSIONS[preset],
      themeMode: permissions.themeMode,
      allowLiveWriteBack: supportsWriteBack
        ? ROLE_PRESET_PERMISSIONS[preset].allowLiveWriteBack
        : false,
    });
  };

  const editorLabel = isLiveMode ? 'Live Editor' : 'Sandbox Editor';
  const editorDesc =
    isLiveMode && supportsWriteBack
      ? 'Full edits sync live to your connected DB'
      : 'Full edits, drag-drop, downloads & copy';

  return (
    <div className={compact ? 'space-y-4' : 'space-y-5'}>
      {/* Role Presets */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <Shield className="h-3.5 w-3.5 text-indigo-500" />
            Access Role Preset
          </label>
          {permissions.role === 'custom' && (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
              Custom Permissions
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {[
            {
              id: 'viewer' as const,
              label: 'View Only',
              desc: 'Read-only canvas & inspect, no edits',
              Icon: Eye,
            },
            {
              id: 'reviewer' as const,
              label: 'Reviewer',
              desc: 'Check tasks, pick decisions & export image',
              Icon: CheckSquare,
            },
            {
              id: 'editor' as const,
              label: editorLabel,
              desc: editorDesc,
              Icon: Pencil,
            },
          ].map(({ id, label, desc, Icon }) => {
            const active = permissions.role === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => applyPreset(id)}
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                  active
                    ? 'border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-500/20 dark:border-indigo-400 dark:bg-indigo-950/50 dark:ring-indigo-400/25'
                    : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-slate-100/70 dark:border-slate-800 dark:bg-slate-800/40 dark:hover:border-slate-700 dark:hover:bg-slate-800/85'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                    active
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white text-slate-500 shadow-2xs dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <span className="block text-xs font-bold text-slate-900 dark:text-white">
                    {label}
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                    {desc}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Interaction & Editing Permissions */}
      <div>
        <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Interaction & Editing Permissions
        </h4>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <ToggleRow
            label="Edit, Create & Delete Cards"
            hint="Add, edit, connect, layout & remove cards"
            checked={permissions.allowEditCards}
            onChange={(v) =>
              updatePerm({
                allowEditCards: v,
                ...(v
                  ? {
                      allowInspectDetails: true,
                      allowInteractiveCheck: true,
                      ...(isLiveMode && supportsWriteBack ? { allowLiveWriteBack: true } : {}),
                    }
                  : {}),
              })
            }
          />
          <ToggleRow
            label="Interactive Checklists & Status"
            hint="Check subtasks, cycle status & pick decisions"
            checked={permissions.allowInteractiveCheck}
            onChange={(v) => updatePerm({ allowInteractiveCheck: v })}
          />
          <ToggleRow
            label="Inspect Card & Link Details"
            hint="Open side drawer to read full card content"
            checked={permissions.allowInspectDetails}
            onChange={(v) => updatePerm({ allowInspectDetails: v })}
          />
          <ToggleRow
            label="Drag & Drop Cards / Columns"
            hint="Move cards on diagram or between board columns"
            checked={permissions.allowDragAndDrop}
            onChange={(v) => updatePerm({ allowDragAndDrop: v })}
          />
          <ToggleRow
            label="Pan & Zoom Canvas"
            hint="Scroll, drag canvas & use zoom controls"
            checked={permissions.allowPanAndZoom}
            onChange={(v) => updatePerm({ allowPanAndZoom: v })}
          />
          {isLiveMode && (
            <ToggleRow
              label="Sync Edits Back to Storage"
              hint={
                supportsWriteBack
                  ? 'Visitor changes save back to your connected database'
                  : 'Google Drive shares are view/review only (no write-back)'
              }
              checked={Boolean(supportsWriteBack && permissions.allowLiveWriteBack)}
              disabled={!supportsWriteBack}
              onChange={(v) => updatePerm({ allowLiveWriteBack: v })}
            />
          )}
        </div>
      </div>

      {/* Downloads & Workspace Import Policy */}
      <div className="space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Downloads &amp; Workspace Import Policy
        </h4>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <ToggleRow
            label="SVG / PNG Export"
            hint="Download diagram image"
            checked={permissions.allowDownloadImage}
            onChange={(v) => updatePerm({ allowDownloadImage: v })}
          />
          <ToggleRow
            label="JSON Export"
            hint="Download project JSON"
            checked={permissions.allowDownloadJson}
            onChange={(v) => updatePerm({ allowDownloadJson: v })}
          />
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/35">
          <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
            Save / Import into Visitor&apos;s Workspace (Local or Cloud Storage)
          </label>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            {(
              [
                {
                  value: 'none',
                  label: 'No Import',
                  desc: 'View in link only — cannot save to their storage',
                },
                {
                  value: 'readonly_copy',
                  label: 'Protected Keep',
                  desc: 'Can keep in workspace, strictly read-only & no duplicate',
                },
                {
                  value: 'full_clone',
                  label: 'Full Clone',
                  desc: 'Can import, edit, & duplicate freely in their storage',
                },
              ] as { value: ShareImportMode; label: string; desc: string }[]
            ).map((opt) => {
              const active =
                (permissions.importMode ?? (permissions.allowImportCopy ? 'full_clone' : 'none')) ===
                opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    updatePerm({
                      importMode: opt.value,
                      allowImportCopy: opt.value !== 'none',
                    })
                  }
                  className={`rounded-xl border px-2.5 py-2 text-left transition ${
                    active
                      ? 'border-indigo-500 bg-indigo-50/80 ring-1 ring-indigo-500/25 dark:border-indigo-400 dark:bg-indigo-950/50 dark:ring-indigo-400/25'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="block text-[11px] font-bold text-slate-900 dark:text-white">
                    {opt.label}
                  </span>
                  <span className="mt-0.5 block text-[10px] leading-snug text-slate-500 dark:text-slate-400">
                    {opt.desc}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* View, Theme & Interface Controls */}
      <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-800/30">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          View, Theme & Interface Controls
        </h4>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Allowed Views
            </label>
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
              {(
                [
                  { value: 'both', label: 'Both' },
                  { value: 'diagram', label: 'Diagram' },
                  { value: 'board', label: 'Board' },
                ] as { value: ShareAllowedViews; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => updatePerm({ allowedViews: opt.value })}
                  className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
                    permissions.allowedViews === opt.value
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Theme Mode
            </label>
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
              {(
                [
                  { value: 'user', label: 'Visitor', Icon: Monitor },
                  { value: 'light', label: 'Light', Icon: Sun },
                  { value: 'dark', label: 'Dark', Icon: Moon },
                ] as { value: ShareThemeLock; label: string; Icon: typeof Monitor }[]
              ).map(({ value, label, Icon }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => updatePerm({ themeMode: value })}
                  className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition ${
                    permissions.themeMode === value
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <Languages className="h-3.5 w-3.5 text-indigo-500" />
              Language Control
            </label>
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
              {(
                [
                  { value: 'user', label: 'Both (Visitor Switch)' },
                  { value: 'en', label: 'English Only' },
                  { value: 'bn', label: 'বাংলা Only' },
                ] as { value: ShareLanguageLock; label: string }[]
              ).map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => updatePerm({ languageMode: value })}
                  className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
                    (permissions.languageMode ?? 'user') === value
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {permissions.allowedViews === 'both' && (
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Initial Landing View
            </label>
            <div className="inline-grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
              {(['diagram', 'board'] as const).map((view) => (
                <button
                  key={view}
                  type="button"
                  onClick={() => updatePerm({ defaultView: view })}
                  className={`rounded-lg px-3 py-1 text-[11px] font-semibold capitalize transition ${
                    permissions.defaultView === view
                      ? 'bg-indigo-600 text-white shadow-xs dark:bg-indigo-500'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {view}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <ToggleRow
            label="Search & Filters"
            hint="Filter cards by status/type"
            checked={permissions.showSearchAndFilters}
            onChange={(v) => updatePerm({ showSearchAndFilters: v })}
          />
          <ToggleRow
            label="MiniMap"
            hint="Show corner overview map"
            checked={permissions.showMiniMap}
            onChange={(v) => updatePerm({ showMiniMap: v })}
          />
          <ToggleRow
            label="Progress Stats"
            hint="Show completion % badge"
            checked={permissions.showProgressStats}
            onChange={(v) => updatePerm({ showProgressStats: v })}
          />
        </div>
      </div>

      {/* Label & Optional Expiry */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
            Share Label (Optional)
          </label>
          <input
            type="text"
            value={shareLabel}
            onChange={(e) => onShareLabelChange(e.target.value)}
            placeholder="e.g., Client Review · Q1 Launch"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:bg-slate-900"
          />
        </div>

        <div>
          <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
            <Clock className="h-3.5 w-3.5 text-slate-400" />
            Link Expiry
          </label>
          <div className="flex flex-wrap gap-1">
            {(
              [
                { value: 'never', label: 'Never' },
                { value: '24h', label: '24h' },
                { value: '7d', label: '7d' },
                { value: '30d', label: '30d' },
                { value: 'custom', label: 'Date' },
              ] as { value: ExpiryPreset; label: string }[]
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onExpiryPresetChange(opt.value)}
                className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                  expiryPreset === opt.value
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {expiryPreset === 'custom' && (
            <input
              type="date"
              value={customExpiryDate}
              onChange={(e) => onCustomExpiryDateChange(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-indigo-400"
            />
          )}
        </div>
      </div>
    </div>
  );
}

export function ShareProjectModal({
  open,
  onClose,
  onOpenStorageSettings,
}: ShareProjectModalProps) {
  const projects = useWorkflowStore((s) => s.projects);
  const activeProjectId = useWorkflowStore((s) => s.activeProjectId);
  const addToast = useWorkflowStore((s) => s.addToast);
  const { language, t, n } = useT();
  const tr = (text: string) => translateUiString(text, language);

  const storageProvider = useStorageStore((s) => s.provider);
  const getStorageConfig = useStorageStore((s) => s.getConfig);
  const setSyncState = useStorageStore((s) => s.setSyncState);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? null,
    [projects, activeProjectId]
  );

  const storageConfig = getStorageConfig();
  const isRemoteConnected = storageProvider !== 'local' && isProviderConfigured(storageConfig);
  const activeAdapter = getStorageAdapter(storageProvider);
  const supportsWriteBack = Boolean(activeAdapter?.supportsLiveWriteBack);

  const [modeTab, setModeTab] = useState<ShareModeTab>(() =>
    isRemoteConnected ? 'live' : 'snapshot'
  );
  const [liveSubTab, setLiveSubTab] = useState<LiveSubTab>('create');

  // Create form state (shared by both snapshot preview & live publish)
  const [permissions, setPermissions] = useState<SharePermissions>(
    () => ROLE_PRESET_PERMISSIONS.viewer
  );
  const [shareLabel, setShareLabel] = useState('');
  const [expiryPreset, setExpiryPreset] = useState<ExpiryPreset>('never');
  const [customExpiryDate, setCustomExpiryDate] = useState('');
  const [passcode, setPasscode] = useState('');

  // Snapshot output state
  const [snapshotOutput, setSnapshotOutput] = useState<{
    url: string;
    byteLength: number;
    compressed: boolean;
  }>({ url: '', byteLength: 0, compressed: true });
  const [generatingSnapshot, setGeneratingSnapshot] = useState(false);

  // Live publish & manage state
  const [publishedLiveUrl, setPublishedLiveUrl] = useState('');
  const [publishingLive, setPublishingLive] = useState(false);
  const [managedShares, setManagedShares] = useState<CloudShareRecord[]>([]);
  const [loadingShares, setLoadingShares] = useState(false);
  const [sharesError, setSharesError] = useState<string | null>(null);
  const [busyToken, setBusyToken] = useState<string | null>(null);

  // Inline edit state for Manage Links
  const [editingToken, setEditingToken] = useState<string | null>(null);
  const [editPermissions, setEditPermissions] = useState<SharePermissions>(
    ROLE_PRESET_PERMISSIONS.viewer
  );
  const [editLabel, setEditLabel] = useState('');
  const [editExpiryPreset, setEditExpiryPreset] = useState<ExpiryPreset>('never');
  const [editCustomExpiry, setEditCustomExpiry] = useState('');
  const [editNewPasscode, setEditNewPasscode] = useState('');
  const [editClearPasscode, setEditClearPasscode] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);

  const computedExpiresAt = useMemo(
    () => computeExpiryIso(expiryPreset, customExpiryDate),
    [expiryPreset, customExpiryDate]
  );

  useEffect(() => {
    if (!open) return;
    setCopiedId(null);
    setPublishedLiveUrl('');
    setSharesError(null);
    setEditingToken(null);
    setModeTab(isRemoteConnected ? 'live' : 'snapshot');
    setLiveSubTab('create');
  }, [open, isRemoteConnected]);

  const loadManagedShares = useCallback(async () => {
    if (!isRemoteConnected || !activeAdapter || !activeProject) return;
    setLoadingShares(true);
    setSharesError(null);
    try {
      const list = await activeAdapter.listShares(getStorageConfig(), activeProject.id);
      setManagedShares(list);
    } catch (err) {
      setSharesError(formatProviderError(err, 'Could not fetch share links from storage.'));
    } finally {
      setLoadingShares(false);
    }
  }, [isRemoteConnected, activeAdapter, activeProject, getStorageConfig]);

  useEffect(() => {
    if (open && modeTab === 'live' && isRemoteConnected) {
      void loadManagedShares();
    }
  }, [open, modeTab, isRemoteConnected, loadManagedShares]);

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

  useEffect(() => {
    if (!open || !activeProject || modeTab !== 'snapshot') return;
    let cancelled = false;
    setGeneratingSnapshot(true);

    encodeSharePayload(activeProject, permissions, {
      shareLabel,
      expiresAt: computedExpiresAt,
    })
      .then((res) => {
        if (cancelled) return;
        setSnapshotOutput({
          url: res.url,
          byteLength: res.byteLength,
          compressed: res.compressed,
        });
        setGeneratingSnapshot(false);
      })
      .catch(() => {
        if (!cancelled) setGeneratingSnapshot(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, modeTab, activeProject, permissions, shareLabel, computedExpiresAt]);

  if (!open || !activeProject) return null;

  const copyText = async (text: string, id: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      addToast({ message: 'Share link copied to clipboard', type: 'success' });
      setTimeout(() => setCopiedId(null), 2200);
    } catch {
      addToast({ message: 'Could not copy automatically — copy manually.', type: 'info' });
    }
  };

  const handlePublishLiveLink = async () => {
    if (!activeAdapter || !isRemoteConnected) return;
    setPublishingLive(true);
    setSharesError(null);
    setSyncState('syncing', null);
    try {
      const passcodeHash = passcode.trim() ? await sha256Hex(passcode.trim()) : undefined;
      const created = await activeAdapter.createShare(getStorageConfig(), {
        project: activeProject,
        permissions,
        shareLabel: shareLabel.trim() || undefined,
        expiresAt: computedExpiresAt,
        passcodeHash,
        rawPasscode: passcode.trim() || undefined,
      });
      const url = encodeLiveShareUrl(created.pointer);
      setPublishedLiveUrl(url);
      setManagedShares((prev) => [created, ...prev]);
      setSyncState('synced', null);
      addToast({
        message: `Published live share link on ${PROVIDER_LABELS[storageProvider]}`,
        type: 'success',
      });
    } catch (err) {
      const msg = formatProviderError(err, 'Failed to publish live share link.');
      setSyncState('error', msg);
      setSharesError(msg);
      addToast({ message: msg, type: 'error' });
    } finally {
      setPublishingLive(false);
    }
  };

  const handleToggleRevoke = async (record: CloudShareRecord) => {
    if (!activeAdapter) return;
    setBusyToken(record.token);
    try {
      const updated = await activeAdapter.updateShare(getStorageConfig(), {
        token: record.token,
        projectId: record.projectId,
        revoked: !record.revoked,
        projectSnapshot: activeProject,
      });
      setManagedShares((prev) => prev.map((s) => (s.token === record.token ? updated : s)));
      addToast({
        message: updated.revoked
          ? 'Link access revoked remotely!'
          : 'Link access restored cleanly.',
        type: 'info',
      });
    } catch (err) {
      addToast({ message: formatProviderError(err), type: 'error' });
    } finally {
      setBusyToken(null);
    }
  };

  const handleDeleteShare = async (record: CloudShareRecord) => {
    if (!activeAdapter) return;
    setBusyToken(record.token);
    try {
      await activeAdapter.deleteShare(getStorageConfig(), record.token, record.projectId);
      setManagedShares((prev) => prev.filter((s) => s.token !== record.token));
      if (editingToken === record.token) setEditingToken(null);
      addToast({ message: 'Live share link permanently deleted', type: 'info' });
    } catch (err) {
      addToast({ message: formatProviderError(err), type: 'error' });
    } finally {
      setBusyToken(null);
    }
  };

  const startEditingShare = (record: CloudShareRecord) => {
    setEditingToken(record.token);
    setEditPermissions(record.permissions);
    setEditLabel(record.shareLabel ?? '');
    if (record.expiresAt) {
      setEditExpiryPreset('custom');
      setEditCustomExpiry(record.expiresAt.slice(0, 10));
    } else {
      setEditExpiryPreset('never');
      setEditCustomExpiry('');
    }
    setEditNewPasscode('');
    setEditClearPasscode(false);
  };

  const handleSaveEditedShare = async (record: CloudShareRecord) => {
    if (!activeAdapter) return;
    setBusyToken(record.token);
    try {
      const newExpiry = computeExpiryIso(editExpiryPreset, editCustomExpiry);
      const passcodeHash = editNewPasscode.trim()
        ? await sha256Hex(editNewPasscode.trim())
        : undefined;

      const updated = await activeAdapter.updateShare(getStorageConfig(), {
        token: record.token,
        projectId: record.projectId,
        shareLabel: editLabel.trim(),
        permissions: editPermissions,
        ...(editClearPasscode
          ? { clearPasscode: true }
          : passcodeHash
          ? { passcodeHash, rawPasscode: editNewPasscode.trim() || undefined }
          : {}),
        ...(editExpiryPreset === 'never'
          ? { clearExpiry: true }
          : newExpiry
          ? { expiresAt: newExpiry }
          : {}),
        projectSnapshot: activeProject,
      });

      setManagedShares((prev) => prev.map((s) => (s.token === record.token ? updated : s)));
      setEditingToken(null);
      addToast({
        message: 'Updated live permissions without changing the link URL',
        type: 'success',
      });
    } catch (err) {
      addToast({ message: formatProviderError(err), type: 'error' });
    } finally {
      setBusyToken(null);
    }
  };

  const activeUrl = modeTab === 'live' ? publishedLiveUrl : snapshotOutput.url;
  const sizeKb = (snapshotOutput.byteLength / 1024).toFixed(1);

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-project-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 backdrop-blur-xs sm:p-4 dark:bg-slate-950/75"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-slate-900 dark:ring-1 dark:ring-white/5"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <Share2 className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h3
                id="share-project-title"
                className="font-display truncate text-base font-bold text-slate-900 dark:text-white"
              >
                Share &ldquo;{activeProject.name}&rdquo;
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {t('shareModalSubtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share settings"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 dark:border-slate-800 dark:bg-slate-900/70">
          <div className="inline-grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setModeTab('live')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                modeTab === 'live'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              {t('liveRevocableLink')}
            </button>
            <button
              type="button"
              onClick={() => setModeTab('snapshot')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                modeTab === 'snapshot'
                  ? 'bg-indigo-600 text-white shadow-xs dark:bg-indigo-500'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              <Link2 className="h-3.5 w-3.5" />
              {t('staticSnapshot')}
            </button>
          </div>

          {modeTab === 'live' && isRemoteConnected && (
            <div className="inline-grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setLiveSubTab('create')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  liveSubTab === 'create'
                    ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {t('createLink')}
              </button>
              <button
                type="button"
                onClick={() => setLiveSubTab('manage')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  liveSubTab === 'manage'
                    ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {t('manageLinks')} ({n(managedShares.length)})
              </button>
            </div>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {modeTab === 'live' && !isRemoteConnected && (
            <div className="space-y-4 rounded-2xl border border-indigo-200/80 bg-indigo-50/50 p-5 text-center dark:border-indigo-900/50 dark:bg-indigo-950/25">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-sm">
                <Database className="h-6 w-6" />
              </div>
              <div className="mx-auto max-w-md space-y-1.5">
                <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  Connect Your Own Storage for Live Control
                </h4>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  MizWork never hosts your projects. Connect your own Supabase, Firebase, Google
                  Drive, or REST server to get instant remote link revocation, live permission
                  updates, passcode lock, and real-time collaboration.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenStorageSettings();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 dark:hover:bg-indigo-500"
                >
                  <Cloud className="h-3.5 w-3.5" />
                  {t('connectStorageByod')}
                </button>
                <button
                  type="button"
                  onClick={() => setModeTab('snapshot')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-700"
                >
                  {t('useStaticSnapshotInstead')}
                </button>
              </div>
            </div>
          )}

          {modeTab === 'live' && isRemoteConnected && liveSubTab === 'create' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-3.5 py-2 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/30">
                <span className="flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-200">
                  <Check className="h-3.5 w-3.5" />
                  Publishing to your {PROVIDER_LABELS[storageProvider]} storage
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenStorageSettings();
                  }}
                  className="text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Storage Settings
                </button>
              </div>

              <SharePermissionsEditor
                permissions={permissions}
                onChange={(next) => {
                  setPublishedLiveUrl('');
                  setPermissions(next);
                }}
                shareLabel={shareLabel}
                onShareLabelChange={setShareLabel}
                expiryPreset={expiryPreset}
                onExpiryPresetChange={setExpiryPreset}
                customExpiryDate={customExpiryDate}
                onCustomExpiryDateChange={setCustomExpiryDate}
                isLiveMode
                supportsWriteBack={supportsWriteBack}
              />

              {/* Passcode Lock */}
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-800/30">
                <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <KeyRound className="h-3.5 w-3.5 text-indigo-500" />
                  Passcode Protection (Optional)
                </label>
                <input
                  type="password"
                  value={passcode}
                  onChange={(e) => {
                    setPublishedLiveUrl('');
                    setPasscode(e.target.value);
                  }}
                  placeholder="Leave empty for direct link access, or enter a secret passcode"
                  autoComplete="new-password"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-indigo-400"
                />
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Hashed locally before storing in your database; visitors must enter the passcode
                  to unlock this live link.
                </p>
              </div>

              {sharesError && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{sharesError}</span>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={publishingLive}
                  onClick={handlePublishLiveLink}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
                >
                  {publishingLive ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Radio className="h-4 w-4" />
                  )}
                  {t('publishLiveLink')}
                </button>
              </div>
            </>
          )}

          {modeTab === 'live' && isRemoteConnected && liveSubTab === 'manage' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Revoke, restore, or edit permissions remotely for any live link of{' '}
                  <strong className="text-slate-700 dark:text-slate-200">
                    {activeProject.name}
                  </strong>
                  .
                </p>
                <button
                  type="button"
                  disabled={loadingShares}
                  onClick={() => void loadManagedShares()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-700"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingShares ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>

              {sharesError && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{sharesError}</span>
                </div>
              )}

              {loadingShares && managedShares.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500 dark:text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
                  Loading live links from {PROVIDER_LABELS[storageProvider]}...
                </div>
              ) : managedShares.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  No live links created for this project yet. Switch to{' '}
                  <button
                    type="button"
                    onClick={() => setLiveSubTab('create')}
                    className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    Create Link
                  </button>{' '}
                  to publish one.
                </div>
              ) : (
                <div className="space-y-3">
                  {managedShares.map((rec) => {
                    const isExpired = Boolean(
                      rec.expiresAt && Number.isFinite(Date.parse(rec.expiresAt)) && Date.now() > Date.parse(rec.expiresAt)
                    );
                    const liveUrl = encodeLiveShareUrl(rec.pointer);
                    const isBusy = busyToken === rec.token;
                    const isEditing = editingToken === rec.token;

                    return (
                      <div
                        key={rec.token}
                        className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-800/35"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-bold text-slate-900 dark:text-white">
                                {rec.shareLabel || 'Untitled Live Share'}
                              </span>
                              {rec.revoked ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                                  <Ban className="h-2.5 w-2.5" />
                                  Revoked
                                </span>
                              ) : isExpired ? (
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                                  Expired
                                </span>
                              ) : (
                                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                                  Active
                                </span>
                              )}
                              {rec.hasPasscode && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                                  <Lock className="h-2.5 w-2.5" />
                                  Passcode
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                              <span>Role: {SHARE_ROLE_LABELS[rec.permissions.role]}</span>
                              <span>· Views: {rec.accessCount ?? 0}</span>
                              {rec.permissions.allowLiveWriteBack && supportsWriteBack && (
                                <span>· Live Sync ON</span>
                              )}
                              {rec.expiresAt && <span>· Exp: {rec.expiresAt.slice(0, 10)}</span>}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => copyText(liveUrl, rec.token)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800"
                            >
                              {copiedId === rec.token ? (
                                <Check className="h-3 w-3 text-emerald-500" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              {copiedId === rec.token ? 'Copied' : 'Copy'}
                            </button>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                isEditing ? setEditingToken(null) : startEditingShare(rec)
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800"
                            >
                              <SlidersHorizontal className="h-3 w-3" />
                              {isEditing ? 'Close' : 'Permissions'}
                            </button>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleToggleRevoke(rec)}
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-50 ${
                                rec.revoked
                                  ? 'bg-emerald-600 text-white hover:bg-emerald-700 dark:hover:bg-emerald-500'
                                  : 'bg-rose-600 text-white hover:bg-rose-700 dark:hover:bg-rose-500'
                              }`}
                            >
                              {rec.revoked ? (
                                <>
                                  <RotateCcw className="h-3 w-3" />
                                  Restore
                                </>
                              ) : (
                                <>
                                  <Ban className="h-3 w-3" />
                                  Revoke
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDeleteShare(rec)}
                              title="Delete link permanently"
                              aria-label="Delete share link"
                              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {isEditing && (
                          <div className="mt-3 space-y-3 border-t border-slate-200 pt-3 dark:border-slate-700">
                            <SharePermissionsEditor
                              compact
                              permissions={editPermissions}
                              onChange={setEditPermissions}
                              shareLabel={editLabel}
                              onShareLabelChange={setEditLabel}
                              expiryPreset={editExpiryPreset}
                              onExpiryPresetChange={setEditExpiryPreset}
                              customExpiryDate={editCustomExpiry}
                              onCustomExpiryDateChange={setEditCustomExpiry}
                              isLiveMode
                              supportsWriteBack={supportsWriteBack}
                            />

                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <input
                                type="password"
                                value={editNewPasscode}
                                onChange={(e) => {
                                  setEditNewPasscode(e.target.value);
                                  if (e.target.value) setEditClearPasscode(false);
                                }}
                                placeholder={
                                  rec.hasPasscode
                                    ? 'Enter new passcode to change (leave blank to keep)'
                                    : 'Set optional passcode'
                                }
                                autoComplete="new-password"
                                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-indigo-400"
                              />
                              {rec.hasPasscode && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditClearPasscode((v) => !v);
                                    setEditNewPasscode('');
                                  }}
                                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                                    editClearPasscode
                                      ? 'border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200'
                                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                                  }`}
                                >
                                  <Unlock className="h-3.5 w-3.5" />
                                  {editClearPasscode
                                    ? 'Passcode Will Be Removed'
                                    : 'Remove Existing Passcode'}
                                </button>
                              )}
                            </div>

                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingToken(null)}
                                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-800"
                              >
                                {tr('Cancel')}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleSaveEditedShare(rec)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
                              >
                                {isBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                {tr('Save Live Changes')}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {modeTab === 'snapshot' && (
            <SharePermissionsEditor
              permissions={permissions}
              onChange={(next) => {
                setCopiedId(null);
                setPermissions(next);
              }}
              shareLabel={shareLabel}
              onShareLabelChange={(val) => {
                setCopiedId(null);
                setShareLabel(val);
              }}
              expiryPreset={expiryPreset}
              onExpiryPresetChange={(p) => {
                setCopiedId(null);
                setExpiryPreset(p);
              }}
              customExpiryDate={customExpiryDate}
              onCustomExpiryDateChange={(d) => {
                setCopiedId(null);
                setCustomExpiryDate(d);
              }}
              isLiveMode={false}
              supportsWriteBack={false}
            />
          )}
        </div>

        {/* Footer: Generated Link + Copy & Preview */}
        {(modeTab === 'snapshot' || (modeTab === 'live' && publishedLiveUrl)) && (
          <div className="space-y-2 border-t border-slate-100 bg-slate-50/90 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900/95">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                type="text"
                readOnly
                value={
                  modeTab === 'snapshot' && generatingSnapshot
                    ? 'Generating compressed link...'
                    : activeUrl
                }
                onFocus={(e) => e.currentTarget.select()}
                aria-label="Generated shareable link"
                className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-[11px] text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:focus:border-indigo-400"
              />
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void copyText(activeUrl, 'footer-url')}
                  disabled={!activeUrl || (modeTab === 'snapshot' && generatingSnapshot)}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50 sm:flex-initial dark:hover:bg-indigo-500"
                >
                  {copiedId === 'footer-url' ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedId === 'footer-url' ? t('copied') : t('copyLink')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => activeUrl && window.open(activeUrl, '_blank', 'noopener,noreferrer')}
                  disabled={!activeUrl || (modeTab === 'snapshot' && generatingSnapshot)}
                  title="Open share link in new tab"
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>{t('preview')}</span>
                </button>
              </div>
            </div>

            {modeTab === 'live' ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-700 dark:text-emerald-300">
                <span>
                  Live decentralized pointer ({activeUrl.length} chars) — revoke or change roles
                  anytime in &ldquo;Manage Links&rdquo;
                </span>
                <span>Hosted on your {PROVIDER_LABELS[storageProvider]}</span>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>
                    {snapshotOutput.compressed ? 'Deflate compressed' : 'Base64URL encoded'} ·{' '}
                    <strong>{sizeKb} KB</strong> · {activeProject.nodes.length} cards
                  </span>
                  <span>Static snapshot link — cannot be revoked once shared</span>
                </div>

                {snapshotOutput.byteLength > 24000 && (
                  <div className="flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      This static link is over 24 KB; connect your own storage in Live mode to get a
                      short revocable link.
                    </span>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
