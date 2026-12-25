import {
  AlertTriangle,
  CloudUpload,
  FolderKanban,
  HardDrive,
  Loader2,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useT } from '../i18n/translations';

export interface OfflineCloudDiffItem {
  projectId: string;
  name: string;
  color: string;
  changeType: 'modified' | 'deleted';
  localCardCount: number;
  cloudCardCount: number | null;
  localUpdatedAt?: string;
  cloudUpdatedAt?: string;
  cloudAlsoChanged?: boolean;
}

interface OfflineSyncConfirmModalProps {
  open: boolean;
  providerLabel: string;
  items: OfflineCloudDiffItem[];
  workspacesDirty: boolean;
  busyAction: 'sync' | 'discard' | null;
  onConfirmSync: () => void;
  onCancelRestoreCloud: () => void;
}

function formatShortTime(iso?: string, lang: 'en' | 'bn' = 'en'): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  try {
    return new Date(ts).toLocaleString(lang === 'bn' ? 'bn-BD' : undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

export function OfflineSyncConfirmModal({
  open,
  providerLabel,
  items,
  workspacesDirty,
  busyAction,
  onConfirmSync,
  onCancelRestoreCloud,
}: OfflineSyncConfirmModalProps) {
  const { language, n } = useT();
  const isBn = language === 'bn';

  if (!open) return null;

  const isBusy = busyAction !== null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="offline-sync-confirm-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs dark:bg-slate-950/80"
    >
      <div className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-slate-900 dark:ring-1 dark:ring-white/5">
        {/* Header */}
        <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
            <CloudUpload className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h3
              id="offline-sync-confirm-title"
              className="font-display text-base font-bold text-slate-900 dark:text-white"
            >
              {isBn
                ? 'অফলাইনে পরিবর্তিত ক্লাউড প্রজেক্ট সিঙ্ক করবেন?'
                : 'Sync Offline Changes to Cloud?'}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {isBn
                ? `ইন্টারনেট ফিরে এসেছে। অফলাইনে থাকা অবস্থায় আপনার ${providerLabel} ক্লাউডের নিচের প্রজেক্টগুলোতে পরিবর্তন করা হয়েছে। আপনি কনফার্ম করলেই কেবল এগুলো ক্লাউডে আপডেট হবে।`
                : `Your internet connection is back. The following cloud-synced projects from ${providerLabel} were changed while offline. Confirm to push them to the cloud, or cancel to discard offline edits and restore the cloud version.`}
            </p>
          </div>
        </div>

        {/* Affected Cloud Projects List */}
        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          <div className="space-y-2">
            {items.map((item) => {
              const isDeleted = item.changeType === 'deleted';
              return (
                <div
                  key={item.projectId}
                  className="flex items-start gap-3 rounded-2xl border border-slate-200/90 bg-slate-50/75 p-3 dark:border-slate-800 dark:bg-slate-800/45"
                >
                  <span
                    className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white shadow-2xs"
                    style={{ backgroundColor: item.color || '#6366f1' }}
                  >
                    {isDeleted ? (
                      <Trash2 className="h-4 w-4" />
                    ) : (
                      <FolderKanban className="h-4 w-4" />
                    )}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                        {item.name}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          isDeleted
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                            : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                        }`}
                      >
                        {isDeleted
                          ? isBn
                            ? 'অফলাইনে মুছে ফেলা হয়েছে'
                            : 'Deleted offline'
                          : isBn
                          ? 'অফলাইনে পরিবর্তিত'
                          : 'Modified offline'}
                      </span>
                      {item.cloudAlsoChanged && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                          <AlertTriangle className="h-2.5 w-2.5" />
                          {isBn ? 'ক্লাউডেও আপডেট আছে' : 'Cloud also changed'}
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {!isDeleted && (
                        <span>
                          {isBn
                            ? `অফলাইন: ${n(item.localCardCount)}টি কার্ড`
                            : `Offline: ${item.localCardCount} cards`}
                        </span>
                      )}
                      {item.cloudCardCount !== null && (
                        <span>
                          {isBn
                            ? `ক্লাউড: ${n(item.cloudCardCount)}টি কার্ড`
                            : `Cloud: ${item.cloudCardCount} cards`}
                        </span>
                      )}
                      {item.localUpdatedAt && (
                        <span>
                          · {formatShortTime(item.localUpdatedAt, language)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {workspacesDirty && (
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-[11px] font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
                {isBn
                  ? 'ক্লাউড ওয়ার্কস্পেসের নাম বা বিবরণেও অফলাইনে পরিবর্তন রয়েছে।'
                  : 'Cloud workspace metadata changes were also made while offline.'}
              </div>
            )}
          </div>

          {/* Local-Only Projects Protection Notice */}
          <div className="flex items-start gap-2 rounded-2xl border border-emerald-200/80 bg-emerald-50/70 px-3.5 py-2.5 text-[11px] leading-relaxed text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-200">
            <HardDrive className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>
              {isBn
                ? 'আপনার লোকাল স্টোরেজের নিজস্ব প্রজেক্টগুলো সম্পূর্ণ আলাদা ও সুরক্ষিত থাকবে—কনফার্ম বা বাতিল কোনোটাই লোকাল প্রজেক্টের ওপর প্রভাব ফেলবে না।'
                : 'Your local-only browser projects are completely separate and untouched — confirming or canceling will never affect your local projects.'}
            </span>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50/80 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end dark:border-slate-800 dark:bg-slate-900/90">
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancelRestoreCloud}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-rose-800 dark:hover:bg-rose-950/50 dark:hover:text-rose-300"
          >
            {busyAction === 'discard' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RotateCcw className="h-3.5 w-3.5" />
            )}
            <span>
              {isBn ? 'বাতিল করুন ও ক্লাউড ভার্সন রাখুন' : 'Cancel & Restore Cloud'}
            </span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={onConfirmSync}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
          >
            {busyAction === 'sync' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CloudUpload className="h-3.5 w-3.5" />
            )}
            <span>
              {isBn ? 'কনফার্ম ও ক্লাউডে সিঙ্ক করুন' : 'Confirm & Sync to Cloud'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
