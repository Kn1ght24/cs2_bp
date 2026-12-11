import { useState } from 'react';
import { getMaxPlayers } from '../../constants/game';
import { useMatchStore } from '../../store/useMatchStore';
import { ModalShell } from '../common/ModalShell';

interface BulkImportModalProps {
  onClose: () => void;
}

export function BulkImportModal({ onClose }: BulkImportModalProps) {
  const serverState = useMatchStore((s) => s.serverState);
  const sendAction = useMatchStore((s) => s.sendAction);
  const maxPlayers = getMaxPlayers(serverState);

  const initialText = serverState
    ? serverState.players.map((p) => `${p.name}, ${p.elo}, ${p.role}`).join('\n')
    : '';
  const [text, setText] = useState(initialText);
  const [submitting, setSubmitting] = useState(false);

  const handleImport = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await sendAction('player:bulkImport', { text });
      if (res.ok) {
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      title={`批量导入参赛名单（最多 ${maxPlayers} 人）`}
      subtitle="每行格式：玩家ID, ELO分数(500~4000), 擅长位置"
      wide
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
            onClick={() => void handleImport()}
            className="rounded-lg bg-[#ff5500] px-4 py-1.5 text-xs font-bold text-white transition hover:bg-[#ff6b22] active:scale-[0.98] cursor-pointer disabled:opacity-50"
          >
            确认导入名单
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-xs leading-relaxed text-slate-400">
          支持逗号或 Tab 分隔；已入房且昵称匹配的在线玩家将自动保留身份绑定与头像，导入后进度将重置到大厅阶段。
        </p>
        <textarea
          rows={10}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="例如：Kn1ght24, 2480, IGL 指挥"
          className="font-mono-num w-full rounded-xl border border-white/12 bg-[#0d0f15] p-3 text-xs leading-relaxed text-slate-100 placeholder-slate-500 outline-none transition focus:border-[#ff5500]"
        />
      </div>
    </ModalShell>
  );
}
