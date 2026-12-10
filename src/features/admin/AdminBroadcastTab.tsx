import { useEffect, useState, type FormEvent } from 'react';
import { Megaphone, ShieldCheck, Trash } from '@phosphor-icons/react';
import { useMatchStore } from '../../store/useMatchStore';
import type { PublicRoomState } from '../../types/match';

interface AdminBroadcastTabProps {
  state: PublicRoomState;
}

function formatTs(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString('zh-CN', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  } catch {
    return '--:--:--';
  }
}

export function AdminBroadcastTab({ state }: AdminBroadcastTabProps) {
  const sendAction = useMatchStore((s) => s.sendAction);
  const [bannerText, setBannerText] = useState(state.adminControl.refereeBanner || '');

  useEffect(() => {
    setBannerText(state.adminControl.refereeBanner || '');
  }, [state.adminControl.refereeBanner]);

  const handlePublishBanner = async (e: FormEvent) => {
    e.preventDefault();
    await sendAction('admin:setBanner', { message: bannerText.trim() });
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => void handlePublishBanner(e)}
        className="rounded-xl border border-white/10 bg-[#0d0f15] p-3.5 space-y-2.5"
      >
        <div className="font-mono-num flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
          <Megaphone size={13} weight="fill" />
          <span>全房置顶裁判公告横幅</span>
        </div>
        <textarea
          rows={2}
          maxLength={140}
          value={bannerText}
          onChange={(e) => setBannerText(e.target.value)}
          placeholder="输入全房广播公告（例如：等 A 队狙击手重启 Steam，暂停 2 分钟）"
          className="w-full resize-none rounded-lg border border-white/12 bg-[#141720] px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-amber-400"
        />
        <div className="flex items-center justify-end gap-2">
          {state.adminControl.refereeBanner ? (
            <button
              type="button"
              onClick={() => void sendAction('admin:setBanner', { message: '' })}
              className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-white/12 cursor-pointer"
            >
              <Trash size={12} />
              <span>撤下公告</span>
            </button>
          ) : null}
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
          >
            <Megaphone size={13} weight="bold" />
            <span>发布公告</span>
          </button>
        </div>
      </form>

      <div className="rounded-xl border border-white/10 bg-[#0d0f15] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-mono-num text-[11px] font-bold uppercase tracking-wider text-slate-300">
            实时审计日志 ({state.auditLog.length})
          </span>
          <span className="text-[10px] text-slate-500">全房透明可查</span>
        </div>

        {state.auditLog.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500">暂无管理员干涉记录</div>
        ) : (
          <div className="max-h-[48vh] space-y-2 overflow-y-auto pr-1">
            {state.auditLog.map((item) => (
              <div
                key={item.id}
                className="rounded-lg border border-white/6 bg-[#141720] px-3 py-2 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 rounded bg-purple-500/20 px-1.5 py-0.5 text-[10px] font-bold text-purple-300">
                    <ShieldCheck size={11} weight="fill" />
                    {item.action}
                  </span>
                  <span className="font-mono-num text-[10px] text-slate-500">
                    {formatTs(item.ts)}
                  </span>
                </div>
                <div className="text-xs text-slate-200 leading-relaxed">{item.detail}</div>
                <div className="text-[10px] text-slate-400">操作人：{item.actorName}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
