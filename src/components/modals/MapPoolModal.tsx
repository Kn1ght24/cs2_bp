import { useState } from 'react';
import { ArrowCounterClockwise, Check } from '@phosphor-icons/react';
import { ALL_CS2_MAPS } from '../../constants/maps';
import { useMatchStore } from '../../store/useMatchStore';
import { ModalShell } from '../common/ModalShell';

interface MapPoolModalProps {
  onClose: () => void;
}

export function MapPoolModal({ onClose }: MapPoolModalProps) {
  const serverState = useMatchStore((s) => s.serverState);
  const sendAction = useMatchStore((s) => s.sendAction);
  const pushToast = useMatchStore((s) => s.pushToast);

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    serverState ? [...serverState.activeMapIds] : []
  );
  const [submitting, setSubmitting] = useState(false);

  const selectedSet = new Set(selectedIds);

  const toggleMap = (mapId: string) => {
    if (selectedSet.has(mapId)) {
      setSelectedIds((prev) => prev.filter((id) => id !== mapId));
      return;
    }
    if (selectedIds.length >= 7) {
      pushToast('BP 地图池需保持 7 张地图', 'warn');
      return;
    }
    setSelectedIds((prev) => [...prev, mapId]);
  };

  const resetDefaultPool = () => {
    setSelectedIds(ALL_CS2_MAPS.filter((m) => m.activeDefault).map((m) => m.id));
  };

  const handleSave = async () => {
    if (selectedIds.length !== 7 || submitting) return;
    setSubmitting(true);
    try {
      const orderedIds = ALL_CS2_MAPS.filter((m) => selectedSet.has(m.id)).map((m) => m.id);
      const res = await sendAction('maps:setPool', { mapIds: orderedIds });
      if (res.ok) {
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      title={`ACTIVE DUTY MAP POOL (${selectedIds.length}/7)`}
      subtitle="从 11 张地图中精选正好 7 张用于 BO3 / BO5 地图 BP"
      wide
      onClose={onClose}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={resetDefaultPool}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#ff7733] transition hover:text-[#ff9966] cursor-pointer"
          >
            <ArrowCounterClockwise size={13} weight="bold" />
            <span>恢复 2026 Major 现役七图</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/12 bg-white/5 px-3.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/10 active:scale-[0.98] cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              disabled={selectedIds.length !== 7 || submitting}
              onClick={() => void handleSave()}
              className={`rounded-lg px-4 py-1.5 text-xs font-bold transition active:scale-[0.98] ${
                selectedIds.length === 7
                  ? 'bg-[#ff5500] text-white hover:bg-[#ff6b22] cursor-pointer'
                  : 'border border-white/10 bg-white/5 text-slate-400 cursor-not-allowed'
              }`}
            >
              保存 ({selectedIds.length}/7)
            </button>
          </div>
        </div>
      }
    >
      <div className="grid max-h-[360px] grid-cols-2 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-3">
        {ALL_CS2_MAPS.map((m) => {
          const checked = selectedSet.has(m.id);
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => toggleMap(m.id)}
              className={`group relative overflow-hidden rounded-xl border p-3 text-left transition cursor-pointer ${
                checked
                  ? 'border-[#ff5500] ring-1 ring-[#ff5500]/40'
                  : 'border-white/10 hover:border-white/25'
              }`}
            >
              <img
                src={m.image}
                alt={m.name}
                className={`absolute inset-0 h-full w-full object-cover transition duration-300 ${
                  checked ? 'opacity-50 scale-105' : 'opacity-25 grayscale group-hover:opacity-40'
                }`}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0b0c10] via-[#0b0c10]/70 to-[#0b0c10]/55" />

              <div className="relative z-10 flex items-start justify-between gap-2">
                <div>
                  <div className="font-display text-sm font-bold text-white">{m.name}</div>
                  <div className="mt-0.5 text-[11px] text-slate-300">{m.cn}</div>
                </div>
                <span
                  className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border text-[11px] font-bold transition ${
                    checked
                      ? 'border-[#ff5500] bg-[#ff5500] text-white'
                      : 'border-white/25 bg-black/50 text-transparent'
                  }`}
                >
                  <Check size={12} weight="bold" />
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </ModalShell>
  );
}
