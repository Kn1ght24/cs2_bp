import {
  getDeciderMapNum,
  getMapVetoStatus,
  getTeamName,
  getVetoSteps,
  resolvePickSides
} from '../../constants/game';
import { getMapMeta } from '../../constants/maps';
import { useMatchStore } from '../../store/useMatchStore';
import type { DeciderSideMode, PublicRoomState, TeamKey } from '../../types/match';

interface MapPillarCardProps {
  state: PublicRoomState;
  mapId: string;
  activeTeam: TeamKey | null;
  canActCurr: boolean;
  isHost: boolean;
}

export function MapPillarCard({
  state,
  mapId,
  activeTeam,
  canActCurr,
  isHost
}: MapPillarCardProps) {
  const sendAction = useMatchStore((s) => s.sendAction);

  const meta = getMapMeta(mapId);
  const mapName = meta?.name || mapId.toUpperCase();
  const mapCn = meta?.cn || '';
  const accentClass = meta?.accentClass || 'map-accent-de_mirage';
  const currStep = getVetoSteps(state)[state.veto.stepIndex] || null;
  const deciderMapNum = getDeciderMapNum(state);
  const pending = state.veto.awaitingSide;

  const vetoStatus = getMapVetoStatus(state, mapId);
  const clickable = Boolean(
    vetoStatus.status === 'AVAILABLE' &&
      !pending &&
      !state.veto.completed &&
      activeTeam &&
      canActCurr
  );

  let cardBorder = 'border-white/10';
  if (vetoStatus.status === 'BANNED') {
    cardBorder = 'border-rose-500/40 opacity-65';
  } else if (vetoStatus.status === 'PICKED') {
    cardBorder = 'border-emerald-400/80 shadow-[0_12px_30px_rgba(16,185,129,0.18)]';
  } else if (vetoStatus.status === 'AWAITING_SIDE') {
    cardBorder = 'border-[#ff5500] shadow-[0_0_24px_rgba(255,85,0,0.28)]';
  } else if (vetoStatus.status === 'DECIDER') {
    cardBorder = 'border-[#ff5500]/90 shadow-[0_12px_30px_rgba(255,85,0,0.22)]';
  } else if (clickable) {
    cardBorder =
      'border-white/15 hover:border-[#ff5500] hover:-translate-y-1 hover:shadow-[0_16px_32px_rgba(0,0,0,0.6)] cursor-pointer';
  }

  const deciderModes: Array<{ mode: DeciderSideMode; label: string; activeCls: string }> = [
    { mode: 'KNIFE', label: '拼刀', activeCls: 'bg-[#ff5500] text-white border-[#ff5500]' },
    { mode: 'A_CT', label: 'A CT', activeCls: 'bg-sky-500 text-slate-950 border-sky-400' },
    { mode: 'A_T', label: 'B CT', activeCls: 'bg-amber-500 text-slate-950 border-amber-400' }
  ];

  const innerContent = (
    <>
      {meta ? (
        <img
          src={meta.image}
          alt={mapName}
          className={`absolute inset-0 h-full w-full object-cover transition duration-500 ${
            vetoStatus.status === 'BANNED'
              ? 'grayscale scale-100'
              : clickable
              ? 'group-hover:scale-105'
              : ''
          }`}
        />
      ) : null}

      {/* Top/Bottom Dark Scrim for High Contrast */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#0b0c10]/70 via-[#0b0c10]/45 to-[#0b0c10]/95" />

      {vetoStatus.status === 'BANNED' ? (
        <div className="ban-diagonal-hatch pointer-events-none absolute inset-0 z-10" />
      ) : null}

      {/* Top Row */}
      <div className="relative z-20 flex items-center justify-between gap-2">
        {vetoStatus.status === 'BANNED' ? (
          <span className="font-display rounded bg-rose-500 px-2 py-0.5 text-[10px] font-bold text-white">
            BANNED
          </span>
        ) : vetoStatus.status === 'PICKED' ? (
          <span className="font-display rounded bg-emerald-500 px-2 py-0.5 text-[10px] font-bold text-slate-950">
            MAP {vetoStatus.data.mapNum}
          </span>
        ) : vetoStatus.status === 'AWAITING_SIDE' ? (
          <span className="font-display rounded bg-[#ff5500] px-2 py-0.5 text-[10px] font-bold text-white">
            MAP {vetoStatus.data.mapNum}
          </span>
        ) : vetoStatus.status === 'DECIDER' ? (
          <span className="font-display rounded bg-[#ff5500] px-2 py-0.5 text-[10px] font-bold text-white">
            MAP {deciderMapNum} · DECIDER
          </span>
        ) : (
          <span className="font-mono-num text-[10px] font-medium text-slate-400">{mapId}</span>
        )}
        <span className={`h-2 w-2 shrink-0 rounded-full ${accentClass}`} />
      </div>

      {/* Center Map Title */}
      <div className="relative z-20 my-auto py-4">
        <div className="font-display text-xl font-bold tracking-wide text-white drop-shadow-sm">
          {mapName}
        </div>
        <div className="mt-1 text-xs font-medium text-slate-300">{mapCn}</div>
      </div>

      {/* Bottom Status / Controls */}
      <div className="relative z-20 border-t border-white/14 pt-2.5">
        {vetoStatus.status === 'BANNED' ? (
          <div className="space-y-0.5">
            <div className="font-mono-num text-[10px] font-bold text-rose-400">REMOVED BY</div>
            <div className="font-display truncate text-xs font-bold text-slate-200">
              {getTeamName(state, vetoStatus.data.by)}
            </div>
          </div>
        ) : vetoStatus.status === 'PICKED' ? (
          (() => {
            const { ctTeamName, tTeamName } = resolvePickSides(vetoStatus.data, state);
            return (
              <div className="font-mono-num space-y-0.5 text-[11px]">
                <div className="truncate font-bold text-emerald-400">
                  PICK: {getTeamName(state, vetoStatus.data.pickedBy)}
                </div>
                <div className="truncate text-sky-300">CT: {ctTeamName}</div>
                <div className="truncate text-amber-300">T: {tTeamName}</div>
              </div>
            );
          })()
        ) : vetoStatus.status === 'AWAITING_SIDE' ? (
          <div className="font-mono-num text-[11px] font-bold text-[#ff884d] animate-pulse">
            SELECTING SIDE...
          </div>
        ) : vetoStatus.status === 'DECIDER' ? (
          <div className="grid grid-cols-3 gap-1">
            {deciderModes.map((item) => {
              const active = vetoStatus.data.sideMode === item.mode;
              return (
                <button
                  key={item.mode}
                  type="button"
                  disabled={!isHost}
                  onClick={() => void sendAction('veto:deciderSide', { mode: item.mode })}
                  className={`font-mono-num rounded border px-1 py-1 text-[10px] font-bold transition ${
                    active
                      ? item.activeCls
                      : 'border-white/15 bg-black/60 text-slate-300 hover:bg-black/80'
                  } ${isHost ? 'cursor-pointer' : 'disabled:opacity-80 cursor-default'}`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono-num text-[10px] font-semibold text-slate-400">OPEN</span>
            {clickable && currStep ? (
              <span
                className={`font-display rounded border px-2 py-0.5 text-[10px] font-bold ${
                  currStep.type === 'BAN'
                    ? 'border-rose-500/60 bg-rose-500/20 text-rose-300'
                    : 'border-emerald-500/60 bg-emerald-500/20 text-emerald-300'
                }`}
              >
                {currStep.type}
              </span>
            ) : null}
          </div>
        )}
      </div>
    </>
  );

  if (clickable) {
    return (
      <button
        type="button"
        onClick={() => void sendAction('veto:map', { mapId })}
        className={`group relative flex min-h-[260px] lg:min-h-[340px] flex-col justify-between overflow-hidden rounded-2xl border-2 bg-[#12141b] p-3.5 text-left transition duration-200 active:scale-[0.99] ${cardBorder}`}
      >
        {innerContent}
      </button>
    );
  }

  return (
    <div
      className={`relative flex min-h-[260px] lg:min-h-[340px] flex-col justify-between overflow-hidden rounded-2xl border-2 bg-[#12141b] p-3.5 text-left transition duration-200 ${cardBorder}`}
    >
      {innerContent}
    </div>
  );
}
