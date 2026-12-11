import { useState } from 'react';
import {
  CaretDown,
  CaretUp,
  CheckCircle,
  Crown,
  Eye,
  Lock,
  LockOpen,
  Trophy,
  Users
} from '@phosphor-icons/react';
import { Avatar } from '../../components/common/Avatar';
import {
  calcAvgElo,
  canManageRoom,
  computeMyRole,
  computePickemStats,
  computeSeriesSummary,
  evaluatePickemVote,
  getPickemScoreOptions,
  getSeriesFormat,
  getTeamName
} from '../../constants/game';
import { useMatchStore } from '../../store/useMatchStore';
import type { PickemOutcome, PickemScoreOption, PublicRoomState, TeamKey } from '../../types/match';

interface PickemPanelProps {
  state: PublicRoomState;
  userId: string | null;
  compact?: boolean;
}

const OUTCOME_BADGE: Record<Exclude<PickemOutcome, 'PENDING'>, { label: string; cls: string }> = {
  EXACT: {
    label: '精准命中',
    cls: 'border-amber-400/55 bg-amber-400/18 text-amber-300'
  },
  HIT: {
    label: '猜中胜方',
    cls: 'border-emerald-400/50 bg-emerald-400/15 text-emerald-300'
  },
  MISS: {
    label: '预测落空',
    cls: 'border-white/12 bg-white/5 text-slate-400'
  }
};

export function PickemPanel({ state, userId, compact = false }: PickemPanelProps) {
  const isAdmin = useMatchStore((s) => s.isAdmin);
  const sendAction = useMatchStore((s) => s.sendAction);
  const pushToast = useMatchStore((s) => s.pushToast);

  const [pendingScore, setPendingScore] = useState<PickemScoreOption | null>(null);
  const [showVotesInCompact, setShowVotesInCompact] = useState(false);

  const isHost = canManageRoom(state, userId, isAdmin);
  const myRole = computeMyRole(state, userId, isAdmin);
  const ownsPlayerSlot = Boolean(userId && state.players.some((p) => p.ownerUserId === userId));
  const amISpectator = !ownsPlayerSlot && (myRole === 'spectator' || myRole === 'admin');

  const seriesFormat = getSeriesFormat(state);
  const scoreOptions = getPickemScoreOptions(state);
  const summary = computeSeriesSummary(state);
  const stats = computePickemStats(state, summary);
  const myVote = state.pickem.votes.find((v) => v.userId === userId) || null;
  const activeScoreChoice: PickemScoreOption | null = myVote ? myVote.seriesScore : pendingScore;

  const canVote =
    state.draft.completed &&
    !state.pickem.locked &&
    (!state.pickem.spectatorOnly || amISpectator);

  const avgA = calcAvgElo(state, state.draft.teamA);
  const avgB = calcAvgElo(state, state.draft.teamB);

  const handlePickWinner = async (winner: TeamKey) => {
    if (!canVote) return;
    const seriesScore = myVote ? myVote.seriesScore : pendingScore;
    const res = await sendAction('pickem:vote', { winner, seriesScore });
    if (res.ok) {
      setPendingScore(null);
    }
  };

  const handlePickScore = async (seriesScore: PickemScoreOption | null) => {
    if (!canVote) return;
    if (myVote) {
      await sendAction('pickem:vote', {
        winner: myVote.winner,
        seriesScore
      });
      return;
    }
    setPendingScore(seriesScore);
    if (seriesScore !== null) {
      pushToast(`已预选比分 ${seriesScore}，请点击上方支持队伍完成投票`, 'info');
    }
  };

  const showVotesList = !compact || showVotesInCompact;

  return (
    <div className="esports-panel rounded-2xl overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 bg-[#141720] px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-amber-400/35 bg-amber-400/12 text-amber-300">
            <Trophy size={15} weight="bold" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-display text-sm font-bold tracking-wide text-white">
                SPECTATOR PICK&apos;EM // 胜负竞猜
              </h3>
              <span
                className={`font-mono-num rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                  state.pickem.locked
                    ? 'border-[#ff5500]/45 bg-[#ff5500]/15 text-[#ff884d]'
                    : 'border-emerald-400/40 bg-emerald-400/12 text-emerald-300'
                }`}
              >
                {state.pickem.locked ? '已封盘锁定' : '竞猜开放中'}
              </span>
              {state.pickem.spectatorOnly ? (
                <span className="font-mono-num rounded-md border border-violet-400/40 bg-violet-400/12 px-2 py-0.5 text-[10px] font-semibold text-violet-300">
                  仅观战席
                </span>
              ) : null}
            </div>
            <div className="font-mono-num mt-0.5 text-[11px] text-slate-400">
              观战席 {stats.spectatorTotal} 票 · 全房总计 {stats.totalVotes} 票
              {state.spectators.length > 0 ? ` · 当前观战席在线 ${state.spectators.length} 人` : ''}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isHost ? (
            <>
              <button
                type="button"
                onClick={() =>
                  void sendAction('pickem:setMode', {
                    spectatorOnly: !state.pickem.spectatorOnly
                  })
                }
                className="font-mono-num inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-white/25 hover:bg-white/10 cursor-pointer"
                title="切换仅观战席可投或全员可投"
              >
                {state.pickem.spectatorOnly ? (
                  <Eye size={13} weight="bold" className="text-violet-300" />
                ) : (
                  <Users size={13} weight="bold" className="text-sky-300" />
                )}
                <span>{state.pickem.spectatorOnly ? '仅观战席可投' : '全员可参与'}</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  void sendAction('pickem:toggleLock', { locked: !state.pickem.locked })
                }
                className={`font-mono-num inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
                  state.pickem.locked
                    ? 'border-emerald-400/40 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20'
                    : 'border-[#ff5500]/45 bg-[#ff5500]/12 text-[#ff884d] hover:bg-[#ff5500]/22'
                }`}
              >
                {state.pickem.locked ? (
                  <>
                    <LockOpen size={13} weight="bold" />
                    <span>重新开放</span>
                  </>
                ) : (
                  <>
                    <Lock size={13} weight="bold" />
                    <span>立即封盘</span>
                  </>
                )}
              </button>
            </>
          ) : null}

          {compact ? (
            <button
              type="button"
              onClick={() => setShowVotesInCompact((prev) => !prev)}
              className="font-mono-num inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] text-slate-300 transition hover:bg-white/10 cursor-pointer"
            >
              <span>{showVotesInCompact ? '收起明细' : `查看明细 (${stats.totalVotes})`}</span>
              {showVotesInCompact ? <CaretUp size={12} /> : <CaretDown size={12} />}
            </button>
          ) : null}
        </div>
      </div>

      <div className="space-y-4 p-4 sm:p-5">
        {/* Voting Controls */}
        {state.pickem.spectatorOnly && !amISpectator ? (
          <div className="rounded-xl border border-violet-400/30 bg-violet-500/8 px-3.5 py-2.5 text-xs text-violet-200">
            房主已开启「仅观战席竞猜」模式，当前参赛选手仅可浏览实时支持率风向；如需全员互动可由房主切换为「全员可参与」。
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {(['A', 'B'] as const).map((teamKey) => {
                const isA = teamKey === 'A';
                const isSelected = myVote?.winner === teamKey;
                const votesCount = isA ? stats.teamAVotes : stats.teamBVotes;
                const pct = isA ? stats.teamAPct : stats.teamBPct;
                const avgElo = isA ? avgA : avgB;

                return (
                  <button
                    key={teamKey}
                    type="button"
                    disabled={!canVote}
                    onClick={() => void handlePickWinner(teamKey)}
                    className={`group relative flex items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition ${
                      isSelected
                        ? isA
                          ? 'team-a-glow bg-sky-500/12'
                          : 'team-b-glow bg-amber-500/12'
                        : 'border-white/10 bg-[#0d0f15] hover:border-white/25 hover:bg-[#141720]'
                    } disabled:cursor-not-allowed disabled:opacity-65 cursor-pointer`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-mono-num rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            isA
                              ? 'bg-sky-500/20 text-sky-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          TEAM {teamKey}
                        </span>
                        <span className="font-mono-num text-[11px] text-slate-400">
                          AVG {avgElo}
                        </span>
                        {isSelected ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                            <CheckCircle size={11} weight="fill" />
                            <span>我的支持</span>
                          </span>
                        ) : null}
                      </div>
                      <div className="font-display mt-1.5 truncate text-base font-bold text-white">
                        {getTeamName(state, teamKey)}
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <div
                        className={`font-mono-num text-lg font-bold ${
                          isA ? 'text-sky-400' : 'text-amber-400'
                        }`}
                      >
                        {stats.totalVotes > 0 ? `${pct}%` : '--'}
                      </div>
                      <div className="font-mono-num text-[11px] text-slate-400">
                        {votesCount} 票
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Score Prediction Chips */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/8 bg-[#0d0f15] px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono-num text-[11px] font-semibold text-slate-400">
                  {seriesFormat} 比分预测（可选）：
                </span>
                <button
                  type="button"
                  disabled={!canVote}
                  onClick={() => void handlePickScore(null)}
                  className={`font-mono-num rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                    activeScoreChoice === null
                      ? 'border-white/30 bg-white/12 text-white'
                      : 'border-white/10 bg-white/4 text-slate-400 hover:border-white/20 hover:text-slate-200'
                  }`}
                >
                  仅猜胜负
                </button>
                {scoreOptions.map((scoreOpt) => {
                  const active = activeScoreChoice === scoreOpt;
                  return (
                    <button
                      key={scoreOpt}
                      type="button"
                      disabled={!canVote}
                      onClick={() => void handlePickScore(scoreOpt)}
                      className={`font-mono-num rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                        active
                          ? 'border-[#ff5500]/70 bg-[#ff5500]/20 text-[#ff884d]'
                          : 'border-white/10 bg-white/4 text-slate-300 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      {scoreOpt}
                    </button>
                  );
                })}
              </div>

              {myVote ? (
                <div className="font-mono-num text-[11px] text-slate-300">
                  当前已投：<span className="font-bold text-white">{getTeamName(state, myVote.winner)}</span>
                  {myVote.seriesScore ? ` · ${myVote.seriesScore}` : ' · 仅胜负'}
                </div>
              ) : (
                <div className="font-mono-num text-[11px] text-slate-500">
                  {state.pickem.locked ? '竞猜已锁定，等待赛果验票' : '点击上方阵营即可提交/改投'}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Distribution Bars */}
        <div className="space-y-3 rounded-xl border border-white/8 bg-[#0d0f15] p-3.5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs font-bold">
              <span className="font-mono-num truncate text-sky-400">
                {state.room.teamAName} · {stats.totalVotes > 0 ? `${stats.teamAPct}%` : '0%'} ({stats.teamAVotes})
              </span>
              <span className="font-mono-num shrink-0 text-[10px] uppercase tracking-wider text-slate-400">
                全房风向 ({stats.totalVotes})
              </span>
              <span className="font-mono-num truncate text-amber-400">
                ({stats.teamBVotes}) {stats.totalVotes > 0 ? `${stats.teamBPct}%` : '0%'} · {state.room.teamBName}
              </span>
            </div>
            <progress
              max={Math.max(1, stats.totalVotes)}
              value={stats.totalVotes === 0 ? 0 : stats.teamAVotes}
              aria-label="全房胜负竞猜支持率对比"
              className={
                stats.totalVotes === 0 ? 'pickem-progress pickem-progress-empty block' : 'pickem-progress block'
              }
            />
          </div>

          {stats.spectatorTotal > 0 || state.spectators.length > 0 ? (
            <div className="space-y-1.5 border-t border-white/6 pt-2.5">
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                <span className="font-mono-num truncate text-sky-300">
                  观战 A: {stats.spectatorTotal > 0 ? `${stats.spectatorAPct}%` : '0%'} ({stats.spectatorAVotes})
                </span>
                <span className="font-mono-num shrink-0 text-[10px] text-violet-300">
                  观战席专属风向 ({stats.spectatorTotal})
                </span>
                <span className="font-mono-num truncate text-amber-300">
                  ({stats.spectatorBVotes}) {stats.spectatorTotal > 0 ? `${stats.spectatorBPct}%` : '0%'} :观战 B
                </span>
              </div>
              <progress
                max={Math.max(1, stats.spectatorTotal)}
                value={stats.spectatorTotal === 0 ? 0 : stats.spectatorAVotes}
                aria-label="观战席胜负竞猜支持率对比"
                className={
                  stats.spectatorTotal === 0
                    ? 'pickem-progress pickem-progress-empty block'
                    : 'pickem-progress block'
                }
              />
            </div>
          ) : null}
        </div>

        {/* Post-Match Settlement Banner */}
        {summary.seriesWinner && stats.totalVotes > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-200">
              <Crown size={15} weight="fill" className="text-amber-300" />
              <span>
                赛果已出（{getTeamName(state, summary.seriesWinner)} {summary.winsA}:{summary.winsB}）· 自动验票结算
              </span>
            </div>
            <div className="font-mono-num flex flex-wrap items-center gap-2 text-[11px]">
              <span className="rounded bg-amber-400/20 px-2 py-0.5 font-bold text-amber-200">
                精准命中 {stats.exactCount}
              </span>
              <span className="rounded bg-emerald-400/20 px-2 py-0.5 font-bold text-emerald-200">
                猜中胜方 {stats.hitCount}
              </span>
              <span className="rounded bg-white/8 px-2 py-0.5 text-slate-300">
                落空 {stats.missCount}
              </span>
            </div>
          </div>
        ) : null}

        {/* Prediction Wall */}
        {showVotesList ? (
          state.pickem.votes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 bg-[#0d0f15]/70 px-4 py-4 text-center text-xs text-slate-400">
              暂无竞猜记录——欢迎观战席与双方队员抢先预测本轮胜负与 {seriesFormat} 比分！
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {state.pickem.votes.map((vote) => {
                const outcome = evaluatePickemVote(vote, summary);
                const isTeamA = vote.winner === 'A';

                return (
                  <div
                    key={vote.userId}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                      vote.userId === userId
                        ? 'border-[#ff5500]/45 bg-[#ff5500]/8'
                        : 'border-white/8 bg-[#0d0f15]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Avatar name={vote.voterName} color={vote.voterColor} size="sm" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-bold text-white">
                            {vote.voterName}
                          </span>
                          <span
                            className={`font-mono-num shrink-0 rounded px-1 py-0.5 text-[9px] font-semibold ${
                              vote.isSpectator
                                ? 'bg-violet-500/20 text-violet-300'
                                : 'bg-white/8 text-slate-300'
                            }`}
                          >
                            {vote.isSpectator ? '观战' : '队员'}
                          </span>
                        </div>
                        <div className="font-mono-num mt-0.5 flex items-center gap-1.5 text-[11px]">
                          <span className={isTeamA ? 'text-sky-400 font-bold' : 'text-amber-400 font-bold'}>
                            {getTeamName(state, vote.winner)}
                          </span>
                          {vote.seriesScore ? (
                            <span className="rounded bg-white/8 px-1.5 py-0.2 text-[10px] text-slate-200">
                              {vote.seriesScore}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    {outcome !== 'PENDING' ? (
                      <span
                        className={`font-mono-num shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-bold ${OUTCOME_BADGE[outcome].cls}`}
                      >
                        {OUTCOME_BADGE[outcome].label}
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}
