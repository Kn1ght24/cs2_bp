import { useState } from 'react';
import { ArrowRight, CheckCircle } from '@phosphor-icons/react';
import { Avatar } from '../../components/common/Avatar';
import { EloBadge } from '../../components/common/EloBadge';
import { ROLES, getSeriesFormat } from '../../constants/game';
import { useMatchStore } from '../../store/useMatchStore';
import type { Player, TeamKey } from '../../types/match';

interface PlayerPoolPanelProps {
  pool: Player[];
  turnTeam: TeamKey | null;
  canPick: boolean;
  isHost: boolean;
  avgA: number;
  avgB: number;
}

export function PlayerPoolPanel({
  pool,
  turnTeam,
  canPick,
  isHost,
  avgA,
  avgB
}: PlayerPoolPanelProps) {
  const serverState = useMatchStore((s) => s.serverState);
  const sendAction = useMatchStore((s) => s.sendAction);
  const seriesFormat = getSeriesFormat(serverState);
  const [roleFilter, setRoleFilter] = useState<string>('ALL');

  const sortedPool = [...pool].sort((a, b) => b.elo - a.elo);
  const filteredPool =
    roleFilter === 'ALL'
      ? sortedPool
      : sortedPool.filter((p) => p.role === roleFilter);

  const hoverClasses = !canPick
    ? 'border-white/8 bg-[#0d0f15] opacity-75 cursor-default'
    : turnTeam === 'A'
    ? 'border-white/10 bg-[#0d0f15] hover:border-sky-400/70 hover:bg-sky-500/[0.08] cursor-pointer active:scale-[0.99]'
    : 'border-white/10 bg-[#0d0f15] hover:border-amber-400/70 hover:bg-amber-500/[0.08] cursor-pointer active:scale-[0.99]';

  return (
    <div className="esports-panel rounded-2xl overflow-hidden flex flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-white/8 bg-[#141720] px-4 py-3.5">
        <div className="flex items-center gap-2">
          <h3 className="font-display text-sm font-bold tracking-wide text-white">
            PLAYER POOL
          </h3>
          <span className="font-mono-num rounded-md border border-white/12 bg-white/5 px-2 py-0.5 text-xs font-bold text-slate-200">
            {pool.length}
          </span>
        </div>
        <span className="font-mono-num text-[11px] text-slate-400">1-2-2-2-1 SNAKE</span>
      </div>

      {pool.length > 0 ? (
        <>
          {/* Compact Role Filter Chips */}
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-b border-white/6 bg-[#101218] px-3.5 py-2.5">
            <button
              type="button"
              onClick={() => setRoleFilter('ALL')}
              className={`shrink-0 rounded-md px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                roleFilter === 'ALL'
                  ? 'bg-[#ff5500] text-white'
                  : 'bg-white/5 text-slate-400 hover:bg-white/10 hover:text-slate-200'
              }`}
            >
              全部
            </button>
            {ROLES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRoleFilter(r)}
                className={`shrink-0 rounded-md px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                  roleFilter === r
                    ? 'bg-[#ff5500] text-white'
                    : 'bg-white/5 text-slate-400 hover:bg-white/10 hover:text-slate-200'
                }`}
              >
                {r.split(' ')[0]}
              </button>
            ))}
          </div>

          <div className="space-y-2 p-3.5">
            {filteredPool.length > 0 ? (
              filteredPool.map((player) => (
                <button
                  key={player.id}
                  type="button"
                  disabled={!canPick}
                  onClick={() => {
                    if (canPick) {
                      void sendAction('draft:pick', { playerId: player.id });
                    }
                  }}
                  className={`group flex w-full items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${hoverClasses}`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <Avatar
                      name={player.name}
                      color={player.color}
                      avatarUrl={player.avatarUrl}
                      size="md"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold text-white">{player.name}</div>
                      <div className="font-mono-num text-[11px] text-slate-400">
                        {player.role}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <EloBadge elo={player.elo} highlight compact />
                    {canPick ? (
                      <span
                        className={`font-display hidden sm:inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold opacity-0 transition group-hover:opacity-100 ${
                          turnTeam === 'A'
                            ? 'bg-sky-500/20 text-sky-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        选入
                      </span>
                    ) : null}
                  </div>
                </button>
              ))
            ) : (
              <div className="rounded-xl border border-dashed border-white/10 py-8 text-center text-xs text-slate-400">
                当前位置筛选下暂无待选队员
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <CheckCircle size={40} weight="fill" className="text-emerald-400" />
          <div className="font-display text-lg font-bold text-emerald-400">
            5EPL 选人全部完成
          </div>
          <div className="font-mono-num rounded-lg border border-white/10 bg-[#0d0f15] px-3 py-1.5 text-xs text-slate-300">
            双队均分差：{Math.abs(avgA - avgB)} ELO
          </div>
          {isHost ? (
            <button
              type="button"
              onClick={() => void sendAction('veto:start')}
              className="font-display mt-2 inline-flex items-center gap-2 rounded-xl bg-[#ff5500] px-5 py-2.5 text-xs font-bold tracking-wider text-white shadow-[0_6px_20px_rgba(255,85,0,0.3)] transition hover:bg-[#ff6b22] active:scale-[0.98] cursor-pointer"
            >
              <span>开始 {seriesFormat} 地图 BP</span>
              <ArrowRight size={14} weight="bold" />
            </button>
          ) : (
            <p className="text-xs text-slate-400">等待房主开启 {seriesFormat} 地图 BP</p>
          )}
        </div>
      )}
    </div>
  );
}
