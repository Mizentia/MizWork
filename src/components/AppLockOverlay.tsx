import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, Loader2, Lock } from 'lucide-react';
import { useT } from '../i18n/translations';
import { useStorageStore, type SecretBundle } from '../store/useStorageStore';
import { unlockAppWithPin } from '../utils/appLock';

interface AppLockOverlayProps {
  onUnlocked: () => void;
}

export function AppLockOverlay({ onUnlocked }: AppLockOverlayProps) {
  const { language } = useT();
  const isBn = language === 'bn';
  const applyUnlockedVaultSecrets = useStorageStore((s) => s.applyUnlockedVaultSecrets);

  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!pin.trim() || unlocking) return;
    setUnlocking(true);
    setError(null);
    try {
      const res = await unlockAppWithPin<SecretBundle>(pin);
      if (!res.ok) {
        setError(res.message);
        return;
      }
      if (res.secrets) {
        applyUnlockedVaultSecrets(res.secrets);
      }
      setPin('');
      onUnlocked();
    } finally {
      setUnlocking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-md">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-3xl border border-slate-700/80 bg-slate-900 p-6 text-center text-white shadow-2xl ring-1 ring-white/10"
      >
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-600/20 text-indigo-400 ring-1 ring-indigo-500/40">
          <Lock className="h-7 w-7" />
        </div>
        <h2 className="font-display text-lg font-bold text-white">
          {isBn ? 'MizWork লক করা আছে' : 'MizWork is Locked'}
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
          {isBn
            ? 'আপনার এনক্রিপ্টেড ক্রেডেনশিয়াল ভল্ট ও ওয়ার্কস্পেস খুলতে App Lock PIN দিন।'
            : 'Enter your App Lock PIN to decrypt your credential vault and unlock MizWork.'}
        </p>

        <div className="relative mt-5 flex items-center">
          <input
            type={showPin ? 'text' : 'password'}
            autoFocus
            value={pin}
            onChange={(e) => {
              setPin(e.target.value);
              setError(null);
            }}
            placeholder={isBn ? 'App Lock PIN লিখুন...' : 'Enter App Lock PIN...'}
            className="w-full rounded-xl border border-slate-700 bg-slate-800 py-2.5 pr-10 pl-3.5 font-mono text-sm text-white outline-none placeholder:text-slate-500 focus:border-indigo-400"
          />
          <button
            type="button"
            onClick={() => setShowPin((v) => !v)}
            aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
            className="absolute right-2.5 rounded p-1 text-slate-400 hover:text-white"
          >
            {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>

        {error && <p className="mt-2.5 text-left text-xs font-semibold text-rose-400">{error}</p>}

        <button
          type="submit"
          disabled={unlocking || !pin.trim()}
          className="mt-5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-50"
        >
          {unlocking ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
          {isBn ? 'আনলক করুন' : 'Unlock MizWork'}
        </button>
      </form>
    </div>
  );
}
