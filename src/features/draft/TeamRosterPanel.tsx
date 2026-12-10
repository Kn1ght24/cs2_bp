import { Star } from '@phosphor-icons/react';
import { Avatar } from '../../components/common/Avatar';
import { EloBadge } from '../../components/common/EloBadge';
import { getPlayer, getTeamName } from '../../constants/game';
import type { PublicRoomState, TeamKey } from '../../types/match';

interface TeamRosterPanelProps {
  state: PublicRoomState;
  teamKey: TeamKey;
  playerIds: string[];
  avgElo: number;
  isTurn: boolean;
}

export function TeamRosterPanel({
  state,
  teamKey,
  playerIds,
  avgElo,
  isTurn
}: TeamRosterPanelProps) {
  const isA = teamKey === 'A';
  const glowCls = isTurn ? (isA ? 'team-a-glow' : 'team-b-glow') : '';
  const accentTop = isA ? 'border-t-2 border-t-sky-400' : 'border-t-2 border-t-amber-400';

  return (
    <div className={`esports-panel rounded-2xl overflow-hidden transition ${accentTop} ${glowCls}`}>
      <div className="flex items-center justify-between gap-3 border-b border-white/8 bg-[#141720] px-4 py-3.5">
        <div className="min-w-0">
          <div
            className={`font-mono-num text-[10px] font-bold tracking-wider ${
              isA ? 'text-sky-400' : 'text-amber-400'
            }`}
          >
            TEAM {teamKey}
            {isTurn ? ' · PICKING NOW' : ''}
          </div>
          <h3 className="font-display truncate text-base font-bold text-white">
            {getTeamName(state, teamKey)}
          </h3>
        </div>
        <div className="text-right shrink-0">
          <div className="font-mono-num text-[10px] text-slate-400">AVG ELO</div>
          <div className="font-mono-num text-lg font-bold text-white">{avgElo}</div>
        </div>
      </div>

      <div className="space-y-2 p-3.5">
        {[0, 1, 2, 3, 4].map((slotIdx) => {
          const pid = playerIds[slotIdx] || null;
          const player = getPlayer(state, pid);
          if (!player) {
            return (
              <div
                key={slotIdx}
                className="font-mono-num flex items-center justify-between rounded-xl border border-dashed border-white/10 bg-[#0d0f15]/60 px-3.5 py-3 text-xs text-slate-500"
              >
                <span>SLOT 0{slotIdx + 1}</span>
                <span>WAITING...</span>
              </div>
            );
          }

          const isCaptain = slotIdx === 0;
          return (
            <div
              key={player.id}
              className="flex items-center justify-between gap-2.5 rounded-xl border border-white/8 bg-[#0d0f15] px-3 py-2.5"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <Avatar
                  name={player.name}
                  color={player.color}
                  avatarUrl={player.avatarUrl}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {isCaptain ? (
                      <Star
                        size={12}
                        weight="fill"
                        className={isA ? 'shrink-0 text-sky-400' : 'shrink-0 text-amber-400'}
                      />
                    ) : null}
                    <span className="truncate text-sm font-bold text-white">{player.name}</span>
                  </div>
                  <div className="font-mono-num text-[11px] text-slate-400">{player.role}</div>
                </div>
              </div>
              <EloBadge elo={player.elo} compact />
            </div>
          );
        })}
      </div>
    </div>
  );
}
