import { AlertTriangle, CheckCircle2, Sparkles, X } from 'lucide-react';
import { translateDynamicMessage } from '../i18n/translations';
import { useWorkflowStore } from '../store/useWorkflowStore';

export function ToastContainer() {
  const toasts = useWorkflowStore((s) => s.toasts);
  const dismissToast = useWorkflowStore((s) => s.dismissToast);
  const language = useWorkflowStore((s) => s.language);

  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-50 flex w-full max-w-md -translate-x-1/2 flex-col-reverse items-center gap-2 px-4">
      {toasts.map((activeToast) => {
        const Icon =
          activeToast.type === 'success'
            ? CheckCircle2
            : activeToast.type === 'error'
            ? AlertTriangle
            : Sparkles;
        const iconColor =
          activeToast.type === 'success'
            ? 'text-emerald-500'
            : activeToast.type === 'error'
            ? 'text-rose-500'
            : 'text-indigo-500';

        return (
          <div
            key={activeToast.id}
            role="status"
            className="animate-toast-in pointer-events-auto flex w-full items-center gap-2.5 rounded-2xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-800 shadow-xl sm:bg-white/95 sm:backdrop-blur-md dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 sm:dark:bg-slate-900/95"
          >
            <Icon className={`h-4 w-4 shrink-0 ${iconColor}`} />
            <span className="flex-1 break-words">
              {translateDynamicMessage(activeToast.message, language)}
            </span>

            {activeToast.actionLabel && activeToast.onAction && (
              <button
                type="button"
                onClick={() => {
                  activeToast.onAction?.();
                  dismissToast(activeToast.id);
                }}
                className="shrink-0 rounded-lg bg-indigo-50 px-2 py-1 text-[11px] font-bold text-indigo-600 transition hover:bg-indigo-100 dark:bg-indigo-950/70 dark:text-indigo-300 dark:hover:bg-indigo-900/70"
              >
                {translateDynamicMessage(activeToast.actionLabel, language)}
              </button>
            )}

            <button
              type="button"
              onClick={() => dismissToast(activeToast.id)}
              aria-label="Dismiss notification"
              className="shrink-0 rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
