import { useState } from 'react';
import { ModalShell } from '../common/ModalShell';

interface ConfirmModalProps {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}

export function ConfirmModal({
  title,
  message,
  confirmLabel = '确认',
  danger = false,
  onConfirm,
  onClose
}: ConfirmModalProps) {
  const [submitting, setSubmitting] = useState(false);

  const handleConfirm = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      title={title}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/12 bg-white/5 px-3.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/10 active:scale-[0.98] cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleConfirm()}
            className={`rounded-lg px-4 py-1.5 text-xs font-bold transition active:scale-[0.98] cursor-pointer disabled:opacity-50 ${
              danger
                ? 'border border-rose-500/50 bg-rose-500/20 text-rose-200 hover:bg-rose-500 hover:text-white'
                : 'bg-[#ff5500] text-white hover:bg-[#ff6b22]'
            }`}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-slate-300">{message}</p>
    </ModalShell>
  );
}
