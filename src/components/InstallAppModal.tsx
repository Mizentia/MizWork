import { useEffect } from 'react';
import { PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { useT } from '../i18n/translations';
import { MizWorkLogo } from './MizWorkLogo';

interface InstallAppModalProps {
  open: boolean;
  isIos: boolean;
  onClose: () => void;
}

export function InstallAppModal({ open, isIos, onClose }: InstallAppModalProps) {
  const { language, n } = useT();
  const isBn = language === 'bn';

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="install-app-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-slate-900 dark:ring-1 dark:ring-white/5"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <h2 id="install-app-modal-title" className="sr-only">
              Install MizWork App
            </h2>
            <MizWorkLogo size="lg" showWordmark showTagline />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install guide"
            className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="rounded-2xl border border-indigo-100 bg-indigo-50/70 p-3.5 text-xs leading-relaxed text-indigo-900 dark:border-indigo-900/50 dark:bg-indigo-950/40 dark:text-indigo-200">
            {isBn ? (
              <>
                দ্রুত ওপেন, ফুল-স্ক্রিন এডিটিং এবং অ্যাপ আইকন পেতে আপনার ডিভাইসের হোম স্ক্রিনে{' '}
                <strong>MizWork</strong> ইনস্টল করুন।
              </>
            ) : (
              <>
                Install <strong>MizWork</strong> on your device home screen for instant launch,
                full-screen workspace editing, and the MizWork app icon.
              </>
            )}
          </div>

          {isIos ? (
            <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-200">
              <li className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-[11px] font-bold text-white">
                  {n(1)}
                </span>
                <div>
                  {isBn ? (
                    <>
                      Safari টুলবারের <Share className="mx-0.5 inline h-3.5 w-3.5 text-indigo-500" />{' '}
                      <strong>Share</strong> বাটনে ট্যাপ করুন।
                    </>
                  ) : (
                    <>
                      Tap the <Share className="mx-0.5 inline h-3.5 w-3.5 text-indigo-500" />{' '}
                      <strong>Share</strong> button in Safari&apos;s toolbar.
                    </>
                  )}
                </div>
              </li>
              <li className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-[11px] font-bold text-white">
                  {n(2)}
                </span>
                <div>
                  {isBn ? (
                    <>
                      নিচে স্ক্রল করে{' '}
                      <PlusSquare className="mx-0.5 inline h-3.5 w-3.5 text-indigo-500" />{' '}
                      <strong>Add to Home Screen</strong>-এ ট্যাপ করুন।
                    </>
                  ) : (
                    <>
                      Scroll down and tap{' '}
                      <PlusSquare className="mx-0.5 inline h-3.5 w-3.5 text-indigo-500" />{' '}
                      <strong>Add to Home Screen</strong>.
                    </>
                  )}
                </div>
              </li>
              <li className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-[11px] font-bold text-white">
                  {n(3)}
                </span>
                <div>
                  {isBn ? (
                    <>
                      <strong>MizWork</strong> নামটি নিশ্চিত করে <strong>Add</strong> চাপুন।
                    </>
                  ) : (
                    <>
                      Confirm the name <strong>MizWork</strong> and tap <strong>Add</strong>.
                    </>
                  )}
                </div>
              </li>
            </ol>
          ) : (
            <div className="flex items-start gap-3 rounded-xl bg-slate-50 p-3.5 text-xs text-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
              <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500" />
              <p>
                {isBn ? (
                  <>
                    ব্রাউজার মেনু খুলে <strong>Install app</strong> বা{' '}
                    <strong>Add to Home screen</strong> বেছে নিয়ে <strong>MizWork</strong> ইনস্টল
                    করুন।
                  </>
                ) : (
                  <>
                    Open your browser menu and select <strong>Install app</strong> or{' '}
                    <strong>Add to Home screen</strong> to install <strong>MizWork</strong>.
                  </>
                )}
              </p>
            </div>
          )}

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 dark:hover:bg-indigo-500"
            >
              {isBn ? 'বুঝেছি' : 'Got it'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
