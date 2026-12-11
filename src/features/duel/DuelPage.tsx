import { useState } from 'react';
import {
  ArrowRight,
  FlagCheckered,
  Lightning,
  PlusCircle,
  Trophy
} from '@phosphor-icons/react';
import { canManageRoom } from '../../constants/game';
import { useMatchStore } from '../../store/useMatchStore';
import type { DuelMatch, DuelParticipant, DuelStanding } from '../../types/match';
import { DuelMatchesPanel } from './DuelMatchesPanel';
import { DuelPickemCard } from './DuelPickemCard';
import { DuelStageCard } from './DuelStageCard';
import { DuelStandingsTable } from './DuelStandingsTable';
import { DuelSwissPoolDiagram } from './DuelSwissPoolDiagram';

export function DuelPage() {
  const serverState = useMatchStore((s) => s.serverState);
  const userId = useMatchStore((s) => s.userId);
  const isAdmin = useMatchStore((s) => s.isAdmin);
  const sendAction = useMatchStore((s) => s.sendAction);
  const openModal = useMatchStore((s) => s.openModal);
  const [focusedStage, setFocusedStage] = useState<number | null>(null);

  if (!serverState) return null;

  const handleFocusStage = (stageNum: number) => {
    setFocusedStage(stageNum);
    const el = document.getElementById(`duel-stage-${stageNum}`);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    window.setTimeout(() => {
      setFocusedStage((prev) => (prev === stageNum ? null : prev));
    }, 1800);
  };

  const isHost = canManageRoom(serverState, userId, isAdmin);
  const duel = serverState.duel;
  const myPlayer = serverState.players.find((p) => p.ownerUserId === userId) || null;
  const myPlayerId = myPlayer?.id || null;

  const participantById = new Map<string, DuelParticipant>(
    duel.participants.map((p) => [p.playerId, p])
  );
  const standingById = new Map<string, DuelStanding>(
    duel.standings.map((st) => [st.playerId, st])
  );
  const matchById = new Map<string, DuelMatch>(duel.matches.map((m) => [m.id, m]));

  const currentRoundMatches = duel.matches.filter((m) => m.round === duel.currentRound);
  const queuedMatches = currentRoundMatches
    .filter((m) => m.status === 'queued')
    .sort((a, b) => a.orderInRound - b.orderInRound);

  const busyPlayerIds = new Set<string>();
  const openStageNums: number[] = [];
  for (const slot of duel.stages) {
    const m = slot.matchId ? matchById.get(slot.matchId) || null : null;
    if (m && (m.status === 'live' || m.status === 'pending_confirm')) {
      busyPlayerIds.add(m.p1Id);
      if (m.p2Id) busyPlayerIds.add(m.p2Id);
    } else {
      openStageNums.push(slot.stage);
    }
  }

  const completedInRound = currentRoundMatches.filter(
    (m) => m.status === 'completed' || m.status === 'bye'
  ).length;
  const activePlayersCount = duel.participants.filter((p) => !p.withdrawn).length;
  const canExtendRound =
    duel.started &&
    !duel.completed &&
    duel.currentRoundDone &&
    activePlayersCount >= 2 &&
    duel.currentRound >= duel.config.totalRounds &&
    duel.currentRound < 7;

  return (
    <section className="mx-auto max-w-[1400px] px-4 py-5 sm:px-6 space-y-5">
      {/* Duel Top Banner */}
      <div className="esports-panel rounded-2xl border-t-2 border-t-[#ff5500] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-num rounded bg-[#ff5500]/20 px-2 py-0.5 text-[11px] font-bold text-[#ff884d]">
              1V1 SOLO RANKED // 三舞台瑞士轮
            </span>
            <span className="font-mono-num rounded border border-emerald-400/35 bg-emerald-500/12 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
              {duel.config.ruleNote}
            </span>
            <span className="font-mono-num rounded border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 text-[11px] text-sky-200">
              起始排位分 {duel.config.startRating}（5E ELO 作种子排序）
            </span>
          </div>

          <h2 className="font-display text-lg font-bold text-white sm:text-xl">
            第 {duel.currentRound} / {duel.config.totalRounds} 轮
            <span className="font-mono-num ml-2.5 text-sm font-semibold text-slate-400">
              本轮进度 {completedInRound}/{currentRoundMatches.length} 场 ·{' '}
              {duel.config.allowPlayerReport ? '已开启选手自助报分' : '仅房主/裁判录分'}
            </span>
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isHost && duel.canNextRound ? (
            <button
              type="button"
              onClick={() => void sendAction('duel:nextRound')}
              className="font-display inline-flex items-center gap-1.5 rounded-xl bg-[#ff5500] px-4 py-2 text-xs font-bold text-white shadow-[0_6px_18px_rgba(255,85,0,0.3)] transition hover:bg-[#ff6b22] active:scale-[0.98] cursor-pointer"
            >
              <Lightning size={14} weight="fill" />
              <span>生成第 {duel.currentRound + 1} 轮对阵</span>
              <ArrowRight size={13} weight="bold" />
            </button>
          ) : null}

          {isHost && canExtendRound ? (
            <button
              type="button"
              onClick={() => void sendAction('duel:nextRound', { extendRound: true })}
              className="font-display inline-flex items-center gap-1.5 rounded-xl border border-amber-400/45 bg-amber-500/12 px-3.5 py-2 text-xs font-bold text-amber-200 transition hover:bg-amber-500/25 cursor-pointer"
            >
              <PlusCircle size={14} weight="bold" />
              <span>加赛第 {duel.currentRound + 1} 轮</span>
            </button>
          ) : null}

          {isHost ? (
            <button
              type="button"
              onClick={() =>
                openModal({
                  kind: 'confirm',
                  title: '封盘结榜确认',
                  message: duel.currentRoundDone
                    ? `当前第 ${duel.currentRound} 轮已全部完赛，确定结束排位赛并生成最终荣誉总览与导出战报吗？`
                    : `当前第 ${duel.currentRound} 轮仍有未完赛对局，确定提前封盘结榜并进入赛果总览吗？`,
                  confirmLabel: '确认结榜',
                  onConfirm: async () => {
                    await sendAction('duel:finish');
                  }
                })
              }
              className={`font-display inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition active:scale-[0.98] cursor-pointer ${
                duel.currentRoundDone && !duel.canNextRound
                  ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400 shadow-[0_6px_18px_rgba(16,185,129,0.28)]'
                  : 'border border-emerald-400/45 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/25'
              }`}
            >
              <FlagCheckered size={14} weight="fill" />
              <span>{duel.completed ? '查看赛果总览' : '结束排位并结榜'}</span>
            </button>
          ) : duel.completed ? (
            <span className="inline-flex items-center gap-1 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-300">
              <Trophy size={14} weight="fill" />
              排位赛已结榜
            </span>
          ) : null}
        </div>
      </div>

      {/* 3 Parallel Stages Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {duel.stages.map((slot) => {
          const match = slot.matchId ? matchById.get(slot.matchId) || null : null;
          return (
            <DuelStageCard
              key={slot.stage}
              stageNum={slot.stage}
              state={serverState}
              match={match}
              queuedMatches={queuedMatches}
              busyPlayerIds={busyPlayerIds}
              standingById={standingById}
              participantById={participantById}
              myPlayerId={myPlayerId}
              userId={userId}
              isHost={isHost}
              highlighted={focusedStage === slot.stage}
            />
          );
        })}
      </div>

      {/* Interactive Swiss Pool Diagram */}
      <DuelSwissPoolDiagram
        duel={duel}
        myPlayerId={myPlayerId}
        isHost={isHost}
        openStageNums={openStageNums}
        busyPlayerIds={busyPlayerIds}
        onFocusStage={handleFocusStage}
      />

      {/* Standings + Queue & Results */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <DuelStandingsTable
            standings={duel.standings}
            myPlayerId={myPlayerId}
            isHost={isHost}
            completed={duel.completed}
          />
        </div>
        <div className="xl:col-span-5">
          <DuelMatchesPanel
            matches={duel.matches}
            currentRound={duel.currentRound}
            openStageNums={openStageNums}
            busyPlayerIds={busyPlayerIds}
            participantById={participantById}
            isHost={isHost}
            completed={duel.completed}
          />
        </div>
      </div>

      {/* Pick'Em Leaderboard */}
      <DuelPickemCard leaders={duel.pickemLeaderboard} />
    </section>
  );
}
