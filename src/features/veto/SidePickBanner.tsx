import { Shield, Sword } from '@phosphor-icons/react';
import { canActAsTeam, getTeamName } from '../../constants/game';
import { getMapMeta } from '../../constants/maps';
import { useMatchStore } from '../../store/useMatchStore';
import type { PublicRoomState } from '../../types/match';

interface SidePickBannerProps {
  state: PublicRoomState;
  userId: string | null;
}

export function SidePickBanner({ state, userId }: SidePickBannerProps) {
  const isAdmin = useMatchStore((s) => s.isAdmin);
  const sendAction = useMatchStore((s) => s.sendAction);
  const pending = state.veto.awaitingSide;

  if (!pending) return null;

  const mapMeta = getMapMeta(pending.mapId);
  const canSide = canActAsTeam(state, userId, pending.sidePicker, isAdmin);

  return (
    <div className="esports-panel-elevated rounded-2xl border-[#ff5500]/50 bg-gradient-to-r from-[#ff5500]/12 via-[#191c26] to-[#191c26] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          {mapMeta ? (
            <img
              src={mapMeta.image}
              alt={mapMeta.name}
              className="h-14 w-11 shrink-0 rounded-lg border border-white/15 object-cover"
            />
          ) : null}
          <div>
            <div className="font-mono-num text-xs font-bold text-[#ff884d]">
              MAP {pending.mapNum} · {mapMeta ? `${mapMeta.name} (${mapMeta.cn})` : pending.mapId}
            </div>
            <div className="font-display mt-0.5 text-lg font-bold text-white sm:text-xl">
              <span className={pending.sidePicker === 'A' ? 'text-sky-400' : 'text-amber-400'}>
                {getTeamName(state, pending.sidePicker)}
              </span>{' '}
              选择开局阵营
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={!canSide}
            onClick={() => void sendAction('veto:side', { side: 'CT' })}
            className="font-display inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-bold text-slate-950 shadow-[0_6px_18px_rgba(56,189,248,0.28)] transition hover:bg-sky-400 active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            <Shield size={15} weight="fill" />
            <span>START CT (反恐精英)</span>
          </button>
          <button
            type="button"
            disabled={!canSide}
            onClick={() => void sendAction('veto:side', { side: 'T' })}
            className="font-display inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-slate-950 shadow-[0_6px_18px_rgba(245,158,11,0.28)] transition hover:bg-amber-400 active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            <Sword size={15} weight="fill" />
            <span>START T (恐怖分子)</span>
          </button>
        </div>
      </div>
    </div>
  );
}
