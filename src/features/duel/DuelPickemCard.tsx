import { Eye, Sparkle } from '@phosphor-icons/react';
import type { DuelPickemLeader } from '../../types/match';

interface DuelPickemCardProps {
  leaders: DuelPickemLeader[];
}

export function DuelPickemCard({ leaders }: DuelPickemCardProps) {
  return (
    <div className="esports-panel rounded-2xl overflow-hidden">
      <div className="flex items-center justify-between border-b border-white/8 bg-[#141720] px-4 py-3">
        <div className="flex items-center gap-2">
          <Sparkle size={15} weight="fill" className="text-violet-300" />
          <h3 className="font-display text-sm font-bold text-white">
            STAGE PICK&apos;EM // 舞台押注预言榜
          </h3>
        </div>
        <span className="font-mono-num text-[10px] text-slate-400">
          他台选手与观战席可实时押注
        </span>
      </div>

      <div className="p-3.5">
        {leaders.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 py-4 text-center text-xs text-slate-500">
            暂无人参与舞台押注，观战席与非本场选手可在上方并排对局卡片直接点击支持选手
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {leaders.slice(0, 9).map((item, idx) => (
              <div
                key={item.userId}
                className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-[#0d0f15] px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono-num text-[11px] font-bold text-violet-300">
                    #{idx + 1}
                  </span>
                  <span className="truncate font-bold text-white">{item.voterName}</span>
                  {item.isSpectator ? (
                    <span className="inline-flex items-center gap-0.5 rounded bg-violet-500/20 px-1.5 py-0.2 text-[9px] font-bold text-violet-200">
                      <Eye size={9} weight="bold" />
                      观战
                    </span>
                  ) : null}
                </div>
                <div className="font-mono-num text-[11px] shrink-0">
                  <span className="font-bold text-emerald-300">
                    {item.hits}/{item.settledBets}
                  </span>
                  <span className="ml-1 text-slate-400">({item.accuracyPct}%)</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
