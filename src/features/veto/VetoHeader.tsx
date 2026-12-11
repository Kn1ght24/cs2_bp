import {
  ArrowCounterClockwise,
  ArrowRight,
  Play,
  SlidersHorizontal,
  Snowflake
} from '@phosphor-icons/react';
import {
  getDeciderMapNum,
  getSeriesFormat,
  getTeamName,
  getVetoSteps,
  getVetoTeam
} from '../../constants/game';
import { useMatchStore } from '../../store/useMatchStore';
import type { PublicRoomState, TeamKey } from '../../types/match';
import { VetoTimer } from './VetoTimer';

interface VetoHeaderProps {
  state: PublicRoomState;
  isHost: boolean;
  isAdmin?: boolean;
  activeTeam: TeamKey | null;
}

export function VetoHeader({ state, isHost, isAdmin = false, activeTeam }: VetoHeaderProps) {
  const sendAction = useMatchStore((s) => s.sendAction);
  const openModal = useMatchStore((s) => s.openModal);
  const setAdminDrawerOpen = useMatchStore((s) => s.setAdminDrawerOpen);
  const steps = getVetoSteps(state);
  const seriesFormat = getSeriesFormat(state);
  const deciderMapNum = getDeciderMapNum(state);
  const currStep = steps[state.veto.stepIndex] || null;
  const pending = state.veto.awaitingSide;

  return (
    <div className="esports-panel rounded-2xl overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 bg-[#141720] px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-2.5">
          <span className="font-display text-sm font-bold text-sky-400 sm:text-base">
            {state.room.teamAName}
          </span>
          <span className="font-mono-num rounded-md border border-white/15 bg-white/6 px-2 py-0.5 text-[11px] font-bold text-slate-200">
            {seriesFormat}
          </span>
          <span className="font-display text-sm font-bold text-amber-400 sm:text-base">
            {state.room.teamBName}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {state.veto.completed ? (
            <span className="font-display rounded-md border border-emerald-400/40 bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-300">
              VETO COMPLETE // BP 已锁定
            </span>
          ) : pending ? (
            <span className="font-display rounded-md border border-[#ff5500]/50 bg-[#ff5500]/18 px-3 py-1 text-xs font-bold text-[#ff884d]">
              {getTeamName(state, pending.sidePicker)} 选边 · MAP {pending.mapNum}
            </span>
          ) : currStep && activeTeam ? (
            <div className="inline-flex items-center gap-2">
              <span
                className={`font-display text-sm font-bold ${
                  activeTeam === 'A' ? 'text-sky-400' : 'text-amber-400'
                }`}
              >
                {getTeamName(state, activeTeam)}
              </span>
              <span
                className={`font-display rounded-md px-2.5 py-0.5 text-xs font-bold ${
                  currStep.type === 'BAN'
                    ? 'bg-rose-500 text-white'
                    : 'bg-emerald-500 text-slate-950'
                }`}
              >
                {currStep.type === 'BAN' ? 'BAN 地图' : `PICK MAP ${currStep.mapNum}`}
              </span>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!state.veto.completed ? <VetoTimer isHost={isHost} /> : null}

          {isHost ? (
            <button
              type="button"
              disabled={!(state.veto.history.length || pending)}
              onClick={() => void sendAction('veto:undo')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-white/10 active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <ArrowCounterClockwise size={14} weight="bold" />
              <span>撤销</span>
            </button>
          ) : null}

          {state.veto.completed && isHost ? (
            <button
              type="button"
              onClick={() => void sendAction('phase:set', { phase: 'summary' })}
              className="font-display inline-flex items-center gap-1.5 rounded-lg bg-[#ff5500] px-3.5 py-1.5 text-xs font-bold text-white shadow-[0_4px_16px_rgba(255,85,0,0.3)] transition hover:bg-[#ff6b22] active:scale-[0.98] cursor-pointer"
            >
              <span>对阵总览</span>
              <ArrowRight size={14} weight="bold" />
            </button>
          ) : null}

          {isAdmin ? (
            <>
              <button
                type="button"
                onClick={() =>
                  void sendAction('admin:toggleFreeze', { frozen: !state.adminControl.frozen })
                }
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                  state.adminControl.frozen
                    ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                    : 'border-rose-500/45 bg-rose-500/12 text-rose-200 hover:bg-rose-500/25'
                }`}
              >
                {state.adminControl.frozen ? (
                  <>
                    <Play size={12} weight="fill" />
                    <span>解冻</span>
                  </>
                ) : (
                  <>
                    <Snowflake size={12} weight="fill" />
                    <span>冻结</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() =>
                  openModal({
                    kind: 'confirm',
                    title: `仅重置 ${seriesFormat} 地图 BP`,
                    message: '保留 5v5 阵容与 Pick\'Em，仅清空地图 Ban/Pick 记录重选地图？',
                    confirmLabel: '仅重 BP',
                    danger: true,
                    onConfirm: async () => {
                      await sendAction('admin:resetVetoOnly');
                    }
                  })
                }
                className="inline-flex items-center gap-1 rounded-lg border border-purple-400/45 bg-purple-500/14 px-2.5 py-1.5 text-xs font-semibold text-purple-200 hover:bg-purple-500/25 cursor-pointer"
              >
                <span>仅重 BP</span>
              </button>
              <button
                type="button"
                onClick={() => setAdminDrawerOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-purple-400/45 bg-purple-500/20 px-2.5 py-1.5 text-xs font-bold text-purple-100 hover:bg-purple-500/35 cursor-pointer"
              >
                <SlidersHorizontal size={12} weight="bold" />
                <span>干涉台</span>
              </button>
            </>
          ) : null}
        </div>
      </div>

      {/* 7-step Veto Track */}
      <div className="grid grid-cols-4 divide-x divide-y divide-white/8 bg-[#0d0f15] sm:grid-cols-7 sm:divide-y-0">
        {steps.map((st, idx) => {
          const team = getVetoTeam(state, st.team);
          const done = idx < state.veto.stepIndex;
          const curr = idx === state.veto.stepIndex && !state.veto.completed;

          return (
            <div
              key={st.index}
              className={`px-2.5 py-2.5 text-center transition ${
                curr
                  ? 'bg-[#ff5500]/14 ring-1 ring-inset ring-[#ff5500]/50'
                  : done
                  ? 'opacity-45'
                  : ''
              }`}
            >
              <div
                className={`font-mono-num text-[10px] font-bold ${
                  st.type === 'BAN' ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
                {st.label}
              </div>
              <div
                className={`font-display mt-0.5 truncate text-xs font-bold ${
                  team === 'A' ? 'text-sky-400' : 'text-amber-400'
                }`}
              >
                {getTeamName(state, team)}
              </div>
            </div>
          );
        })}

        <div
          className={`col-span-2 px-2.5 py-2.5 text-center transition sm:col-span-1 ${
            state.veto.decider
              ? 'bg-[#ff5500]/16 ring-1 ring-inset ring-[#ff5500]/50'
              : ''
          }`}
        >
          <div className="font-mono-num text-[10px] font-bold text-[#ff884d]">
            MAP {deciderMapNum}
          </div>
          <div className="font-display mt-0.5 text-xs font-bold text-slate-200">DECIDER</div>
        </div>
      </div>
    </div>
  );
}
