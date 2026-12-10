import { CheckCircle, Info, Warning, X, XCircle } from '@phosphor-icons/react';
import { useMatchStore } from '../../store/useMatchStore';
import type { ToastType } from '../../types/match';

const TOAST_STYLES: Record<
  ToastType,
  { border: string; text: string; Icon: typeof Info }
> = {
  info: {
    border: 'border-l-[#38bdf8]',
    text: 'text-sky-200',
    Icon: Info
  },
  success: {
    border: 'border-l-emerald-500',
    text: 'text-emerald-200',
    Icon: CheckCircle
  },
  warn: {
    border: 'border-l-amber-500',
    text: 'text-amber-200',
    Icon: Warning
  },
  error: {
    border: 'border-l-rose-500',
    text: 'text-rose-200',
    Icon: XCircle
  }
};

export function ToastStack() {
  const toasts = useMatchStore((s) => s.toasts);
  const dismissToast = useMatchStore((s) => s.dismissToast);

  if (!toasts.length) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 pointer-events-none max-w-[calc(100vw-2rem)] sm:max-w-sm"
      aria-live="polite"
    >
      {toasts.map((item) => {
        const meta = TOAST_STYLES[item.type] || TOAST_STYLES.info;
        const Icon = meta.Icon;
        return (
          <div
            key={item.id}
            className={`toast-enter pointer-events-auto flex items-center gap-2.5 rounded-xl border border-white/10 border-l-4 ${meta.border} bg-[#191c26]/95 backdrop-blur-md px-3.5 py-2.5 shadow-[0_14px_32px_rgba(0,0,0,0.55)]`}
          >
            <Icon size={17} weight="fill" className={`shrink-0 ${meta.text}`} />
            <span className="flex-1 text-xs font-medium leading-snug text-slate-100">
              {item.message}
            </span>
            <button
              type="button"
              onClick={() => dismissToast(item.id)}
              aria-label="关闭通知"
              className="shrink-0 rounded p-0.5 text-slate-400 transition hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X size={13} weight="bold" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
