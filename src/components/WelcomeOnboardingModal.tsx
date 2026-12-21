import { Cloud, HardDrive, QrCode, ShieldCheck, X } from 'lucide-react';
import { useT } from '../i18n/translations';
import { MizWorkLogo } from './MizWorkLogo';

const ONBOARDING_DONE_KEY = 'mizwork-onboarding-done-v1';

export function isOnboardingCompleted(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(ONBOARDING_DONE_KEY) === '1';
  } catch {
    return true;
  }
}

export function markOnboardingCompleted(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ONBOARDING_DONE_KEY, '1');
  } catch {
    // ignore
  }
}

interface WelcomeOnboardingModalProps {
  open: boolean;
  onChooseCloudLogin: () => void;
  onChooseDeviceLogin: () => void;
  onContinueLocal: () => void;
}

export function WelcomeOnboardingModal({
  open,
  onChooseCloudLogin,
  onChooseDeviceLogin,
  onContinueLocal,
}: WelcomeOnboardingModalProps) {
  const { language } = useT();
  const isBn = language === 'bn';

  if (!open) return null;

  const finishAnd = (cb: () => void) => {
    markOnboardingCompleted();
    cb();
  };

  return (
    <div
      onClick={() => finishAnd(onContinueLocal)}
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to MizWork"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs dark:bg-slate-950/80"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <MizWorkLogo size="sm" showWordmark />
          <button
            type="button"
            onClick={() => finishAnd(onContinueLocal)}
            aria-label="Close welcome"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              {isBn ? 'MizWork-এ স্বাগতম!' : 'Welcome to MizWork'}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {isBn
                ? 'কীভাবে শুরু করতে চান? যেকোনো সময় TopBar-এর "লগইন" বাটন থেকে পরিবর্তন করতে পারবেন।'
                : 'Choose how you want to start. You can switch or connect cloud storage anytime from the top bar.'}
            </p>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => finishAnd(onChooseCloudLogin)}
              className="flex w-full items-start gap-3.5 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 text-left transition hover:border-indigo-400 hover:bg-indigo-50 dark:border-indigo-900/70 dark:bg-indigo-950/35 dark:hover:border-indigo-700"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
                <Cloud className="h-5 w-5" />
              </span>
              <div>
                <span className="block text-xs font-bold text-slate-900 dark:text-white">
                  {isBn ? '১. ক্লাউড স্টোরেজ দিয়ে লগইন করুন' : '1. Login with Cloud Storage'}
                </span>
                <span className="mt-0.5 block text-[11px] text-slate-600 dark:text-slate-300">
                  {isBn
                    ? 'Supabase, Firebase RTDB, Google Drive বা Custom REST API কানেক্ট করে রিয়েল-টাইম সিঙ্ক চালু করুন।'
                    : 'Connect Supabase, Firebase RTDB, Google Drive, or Custom REST API with live multi-device sync.'}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => finishAnd(onChooseDeviceLogin)}
              className="flex w-full items-start gap-3.5 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 text-left transition hover:border-emerald-400 hover:bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:hover:border-emerald-700"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
                <QrCode className="h-5 w-5" />
              </span>
              <div>
                <span className="block text-xs font-bold text-slate-900 dark:text-white">
                  {isBn ? '২. অন্য ডিভাইসের QR / অনুমতি দিয়ে লগইন' : '2. Login from Another Device (QR / Approval)'}
                </span>
                <span className="mt-0.5 block text-[11px] text-slate-600 dark:text-slate-300">
                  {isBn
                    ? 'কোনো ডাটাবেজ তথ্য ছাড়াই পুরনো ডিভাইস থেকে QR স্ক্যান বা অ্যাপ্রুভাল দিয়ে লগইন করুন।'
                    : 'Sign in without entering DB credentials using in-app QR scan or live E2E approval.'}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => finishAnd(onContinueLocal)}
              className="flex w-full items-start gap-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-left transition hover:border-slate-300 hover:bg-slate-100/70 dark:border-slate-800 dark:bg-slate-800/40 dark:hover:border-slate-700"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-700 text-white shadow-xs dark:bg-slate-700">
                <HardDrive className="h-5 w-5" />
              </span>
              <div>
                <span className="block text-xs font-bold text-slate-900 dark:text-white">
                  {isBn ? '৩. অফলাইন লোকাল ব্রাউজার মোডে চালিয়ে যান' : '3. Continue Offline (Local Browser)'}
                </span>
                <span className="mt-0.5 block text-[11px] text-slate-600 dark:text-slate-300">
                  {isBn
                    ? 'কোনো অ্যাকাউন্ট ছাড়াই ব্রাউজারে সরাসরি কাজ শুরু করুন।'
                    : 'Start working immediately in your browser with zero setup.'}
                </span>
              </div>
            </button>
          </div>

          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            <span>
              {isBn
                ? 'সব ডেটা আপনার নিজের ব্রাউজার বা আপনার নিজস্ব ক্লাউড ডাটাবেজেই থাকে।'
                : 'Zero-server privacy: your data stays in your browser or your own cloud backend.'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
