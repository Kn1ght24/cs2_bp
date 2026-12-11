import { useEffect, useState } from 'react';
import {
  ArrowCounterClockwise,
  CheckCircle,
  Fire,
  Flag,
  Play,
  ShieldWarning,
  Sparkle,
  Users,
  WarningCircle,
  XCircle
} from '@phosphor-icons/react';
import { Avatar } from '../../components/common/Avatar';
import { StatusDot } from '../../components/common/StatusDot';
import { DUEL_START_RATING, estimateDuelRatingDelta } from '../../constants/game';
import { useMatchStore } from '../../store/useMatchStore';
import type { DuelMatch, DuelParticipant, DuelStanding, PublicRoomState } from '../../types/match';

interface DuelStageCardProps {
  stageNum: number;
  state: PublicRoomState;
  match: DuelMatch | null;
  queuedMatches: DuelMatch[];
  busyPlayerIds: Set<string>;
  standingById: Map<string, DuelStanding>;
  participantById: Map<string, DuelParticipant>;
  myPlayerId: string | null;
  userId: string | null;
  isHost: boolean;
  highlighted?: boolean;
}

export function DuelStageCard({
  stageNum,
  state,
  match,
  queuedMatches,
  busyPlayerIds,
  standingById,
  participantById,
  myPlayerId,
  userId,
  isHost,
  highlighted = false
}: DuelStageCardProps) {
  const sendAction = useMatchStore((s) => s.sendAction);
  const pushToast = useMatchStore((s) => s.pushToast);

  const [score1Draft, setScore1Draft] = useState('');
  const [score2Draft, setScore2Draft] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const duel = state.duel;
  const frozen = Boolean(state.adminControl?.frozen);

  useEffect(() => {
    if (!match) {
      setScore1Draft('');
      setScore2Draft('');
      return;
    }
    if (match.pendingReport) {
      setScore1Draft(String(match.pendingReport.score1));
      setScore2Draft(String(match.pendingReport.score2));
    } else {
      setScore1Draft('');
      setScore2Draft('');
    }
  }, [match?.id, match?.pendingReport?.reportedAt]);

  if (!match) {
    const assignable = queuedMatches.filter(
      (qm) => qm.p1Id && qm.p2Id && !busyPlayerIds.has(qm.p1Id) && !busyPlayerIds.has(qm.p2Id)
    );

    return (
      <div
        id={`duel-stage-${stageNum}`}
        className="esports-panel rounded-2xl border border-dashed border-white/12 flex flex-col justify-between min-h-[290px] overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-white/8 bg-[#141720] px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="font-mono-num rounded bg-white/8 px-2 py-0.5 text-[11px] font-bold text-slate-400">
              STAGE {stageNum}
            </span>
            <span className="font-display text-xs font-bold text-slate-400">舞台空闲待命</span>
          </div>
          <span className="font-mono-num text-[11px] text-slate-500">
            {duel.config.ruleNote}
          </span>
        </div>

        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-5 text-center">
          <div className="rounded-full border border-white/10 bg-white/[0.03] p-3 text-slate-500">
            <Users size={22} weight="bold" />
          </div>
          <div className="space-y-1">
            <div className="text-xs font-semibold text-slate-300">
              {assignable.length > 0
                ? `有 ${assignable.length} 场无冲突对局待上台`
                : queuedMatches.length > 0
                ? '剩余候场选手均正在其他舞台对战中'
                : '本轮对局已全部上台或完赛'}
            </div>
            <div className="text-[11px] text-slate-500">
              {assignable.length > 0
                ? '房主可手动挑选下列对局立即开打'
                : '当其他舞台完赛后将自动补位'}
            </div>
          </div>

          {isHost && assignable.length > 0 ? (
            <div className="w-full max-w-[260px] space-y-1.5 pt-1">
              {assignable.slice(0, 3).map((qm) => {
                const qp1 = participantById.get(qm.p1Id);
                const qp2 = qm.p2Id ? participantById.get(qm.p2Id) : null;
                return (
                  <button
                    key={qm.id}
                    type="button"
                    onClick={() =>
                      void sendAction('duel:assignStage', { matchId: qm.id, stage: stageNum })
                    }
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#ff5500]/35 bg-[#ff5500]/10 px-3 py-1.5 text-xs font-semibold text-slate-100 transition hover:bg-[#ff5500] hover:text-white cursor-pointer"
                  >
                    <span className="truncate">
                      {qp1?.name || qm.p1Id} vs {qp2?.name || qm.p2Id}
                    </span>
                    <Play size={12} weight="fill" className="shrink-0" />
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  const p1 = participantById.get(match.p1Id);
  const p2 = match.p2Id ? participantById.get(match.p2Id) : null;
  const s1 = standingById.get(match.p1Id);
  const s2 = match.p2Id ? standingById.get(match.p2Id) : null;
  const r1 = s1?.rating ?? p1?.startRating ?? duel.config.startRating ?? DUEL_START_RATING;
  const r2 = s2?.rating ?? p2?.startRating ?? duel.config.startRating ?? DUEL_START_RATING;

  const amIPlayingHere = Boolean(myPlayerId && (myPlayerId === match.p1Id || myPlayerId === match.p2Id));
  const canSelfReport = Boolean(
    amIPlayingHere && duel.config.allowPlayerReport && !frozen && !duel.completed
  );
  const canEnterScore = (isHost || canSelfReport) && !duel.completed;
  const isPendingConfirm = match.status === 'pending_confirm' && Boolean(match.pendingReport);
  const iReportedPending = Boolean(
    isPendingConfirm && myPlayerId && match.pendingReport?.reportedByPlayerId === myPlayerId
  );
  const canOpponentConfirm = Boolean(
    isPendingConfirm && amIPlayingHere && !iReportedPending && !frozen && !duel.completed
  );

  const parsed1 = /^\d{1,2}$/.test(score1Draft.trim()) ? Number.parseInt(score1Draft.trim(), 10) : null;
  const parsed2 = /^\d{1,2}$/.test(score2Draft.trim()) ? Number.parseInt(score2Draft.trim(), 10) : null;
  const preview =
    parsed1 !== null && parsed2 !== null ? estimateDuelRatingDelta(r1, r2, parsed1, parsed2) : null;

  const handleSubmitScore = async () => {
    if (submitting || !canEnterScore) return;
    if (parsed1 === null || parsed2 === null) {
      pushToast('请输入 0~99 的整数比分', 'warn');
      return;
    }
    if (parsed1 === parsed2) {
      pushToast('单挑必须分出胜负，不能提交平局比分', 'warn');
      return;
    }
    setSubmitting(true);
    try {
      await sendAction('duel:submitScore', {
        matchId: match.id,
        score1: parsed1,
        score2: parsed2
      });
    } finally {
      setSubmitting(false);
    }
  };

  const myBet = userId ? match.bets.find((b) => b.userId === userId) : null;
  const p1Votes = match.bets.filter((b) => b.pickPlayerId === match.p1Id).length;
  const p2Votes = match.bets.filter((b) => b.pickPlayerId === match.p2Id).length;
  const totalVotes = p1Votes + p2Votes;
  const p1Pct = totalVotes > 0 ? Math.round((p1Votes / totalVotes) * 100) : 50;
  const canBet = Boolean(userId && !amIPlayingHere && !frozen && !duel.completed);

  return (
    <div
      id={`duel-stage-${stageNum}`}
      className={`esports-panel rounded-2xl overflow-hidden flex flex-col justify-between border transition ${
        highlighted
          ? 'border-emerald-400 shadow-[0_0_28px_rgba(16,185,129,0.28)]'
          : amIPlayingHere
          ? 'border-[#ff5500]/75 shadow-[0_0_24px_rgba(255,85,0,0.16)]'
          : isPendingConfirm
          ? 'border-amber-400/55'
          : 'border-white/12'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 bg-[#141720] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span
            className={`font-mono-num rounded px-2 py-0.5 text-[11px] font-bold ${
              stageNum === 1
                ? 'bg-[#ff5500] text-white'
                : 'border border-white/15 bg-white/8 text-slate-200'
            }`}
          >
            STAGE {stageNum}
          </span>
          <span className="font-mono-num text-[11px] font-semibold text-slate-400">
            R{match.round}
          </span>
          <span className="font-mono-num rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] text-slate-300">
            {match.poolKey || '0-0'} 池
          </span>
          {amIPlayingHere ? (
            <span className="font-mono-num inline-flex items-center gap-1 rounded bg-[#ff5500]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#ff884d]">
              <Fire size={10} weight="fill" />
              你的对战
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="font-mono-num rounded border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
            {duel.config.ruleNote}
          </span>
          {isHost ? (
            <button
              type="button"
              title="撤回本轮候场队列"
              onClick={() => void sendAction('duel:unassignStage', { matchId: match.id })}
              className="rounded border border-white/12 bg-white/5 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300 hover:bg-white/12 cursor-pointer"
            >
              撤下
            </button>
          ) : null}
        </div>
      </div>

      {/* Matchup Players */}
      <div className="p-4 space-y-3.5">
        <div className="grid grid-cols-11 items-center gap-2">
          {/* P1 */}
          <div className="col-span-5 rounded-xl border border-sky-400/25 bg-sky-500/[0.05] p-2.5 text-center space-y-1">
            <div className="flex items-center justify-center gap-1.5">
              <StatusDot status={p1?.online ? 'online' : 'offline'} />
              <Avatar name={p1?.name || '?'} color={p1?.color} avatarUrl={p1?.avatarUrl} size="md" />
            </div>
            <div className="truncate text-xs font-bold text-white" title={p1?.name}>
              {p1?.name || match.p1Id}
            </div>
            <div className="font-mono-num flex items-center justify-center gap-1 text-[11px]">
              <span className="font-bold text-sky-300">{r1}</span>
              <span className="text-slate-500">
                ({s1?.wins ?? 0}W-{s1?.losses ?? 0}L)
              </span>
            </div>
            {p1 ? (
              <div className="font-mono-num text-[10px] text-slate-400">
                种子 #{p1.seedRank} · 5E {p1.seedElo}
              </div>
            ) : null}
          </div>

          {/* VS */}
          <div className="col-span-1 flex flex-col items-center justify-center">
            <span className="font-display text-xs font-extrabold text-slate-500">VS</span>
          </div>

          {/* P2 */}
          <div className="col-span-5 rounded-xl border border-amber-400/25 bg-amber-500/[0.05] p-2.5 text-center space-y-1">
            <div className="flex items-center justify-center gap-1.5">
              <StatusDot status={p2?.online ? 'online' : 'offline'} />
              <Avatar name={p2?.name || '?'} color={p2?.color} avatarUrl={p2?.avatarUrl} size="md" />
            </div>
            <div className="truncate text-xs font-bold text-white" title={p2?.name}>
              {p2?.name || match.p2Id}
            </div>
            <div className="font-mono-num flex items-center justify-center gap-1 text-[11px]">
              <span className="font-bold text-amber-300">{r2}</span>
              <span className="text-slate-500">
                ({s2?.wins ?? 0}W-{s2?.losses ?? 0}L)
              </span>
            </div>
            {p2 ? (
              <div className="font-mono-num text-[10px] text-slate-400">
                种子 #{p2.seedRank} · 5E {p2.seedElo}
              </div>
            ) : null}
          </div>
        </div>

        {/* Pending Self-Report Banner */}
        {isPendingConfirm && match.pendingReport ? (
          <div className="rounded-xl border border-amber-400/45 bg-amber-500/12 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1 font-bold text-amber-200">
                <WarningCircle size={14} weight="fill" className="text-amber-300 shrink-0" />
                <span>
                  {match.pendingReport.reportedByName} 上报比分：
                  <strong className="font-mono-num ml-1 text-white">
                    {match.pendingReport.score1} : {match.pendingReport.score2}
                  </strong>
                </span>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canOpponentConfirm || isHost ? (
                <button
                  type="button"
                  onClick={() => void sendAction('duel:confirmScore', { matchId: match.id })}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                >
                  <CheckCircle size={13} weight="fill" />
                  <span>{isHost ? '批准生效' : '同意确认'}</span>
                </button>
              ) : null}
              {amIPlayingHere || isHost ? (
                <button
                  type="button"
                  onClick={() => void sendAction('duel:disputeScore', { matchId: match.id })}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-rose-400/45 bg-rose-500/15 px-2.5 py-1.5 text-[11px] font-bold text-rose-200 hover:bg-rose-500 hover:text-white cursor-pointer"
                >
                  <XCircle size={13} weight="bold" />
                  <span>{iReportedPending && !isHost ? '撤回重填' : '有异议'}</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Score Entry */}
        {canEnterScore ? (
          <div className="rounded-xl border border-white/10 bg-[#0d0f15] p-3 space-y-2.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>{isHost ? '房主/裁判直接录入赛果' : '选手自助提交赛果'}</span>
              <span className="font-mono-num text-[10px] text-slate-500">
                {duel.config.ruleNote}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                max={99}
                value={score1Draft}
                onChange={(e) => setScore1Draft(e.target.value)}
                aria-label={`${p1?.name || 'P1'} 比分`}
                placeholder="35"
                className="font-mono-num w-16 rounded-lg border border-sky-400/35 bg-[#141720] px-2 py-1.5 text-center text-sm font-bold text-white outline-none focus:border-sky-400"
              />
              <span className="font-mono-num text-sm font-bold text-slate-500">:</span>
              <input
                type="number"
                min={0}
                max={99}
                value={score2Draft}
                onChange={(e) => setScore2Draft(e.target.value)}
                aria-label={`${p2?.name || 'P2'} 比分`}
                placeholder="35"
                className="font-mono-num w-16 rounded-lg border border-amber-400/35 bg-[#141720] px-2 py-1.5 text-center text-sm font-bold text-white outline-none focus:border-amber-400"
              />
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmitScore()}
                className="font-display flex-1 rounded-lg bg-[#ff5500] px-3 py-1.5 text-xs font-bold text-white transition hover:bg-[#ff6b22] active:scale-[0.98] disabled:opacity-50 cursor-pointer"
              >
                {isHost ? '确认赛果' : '提交比分'}
              </button>
            </div>

            {preview ? (
              <div className="font-mono-num flex items-center justify-between rounded-lg border border-emerald-400/25 bg-emerald-500/8 px-2.5 py-1 text-[10px] text-emerald-200">
                <span className="inline-flex items-center gap-1">
                  <Sparkle size={11} weight="fill" className="text-emerald-300" />
                  <span>
                    胜者：{preview.winnerNum === 1 ? p1?.name : p2?.name} (+{preview.delta} 分)
                  </span>
                </span>
                <span>分差倍率 ×{preview.multiplier.toFixed(2)}</span>
              </div>
            ) : null}

            {isHost ? (
              <div className="flex items-center justify-between gap-2 border-t border-white/8 pt-2">
                <span className="inline-flex items-center gap-1 text-[10px] text-slate-500">
                  <Flag size={11} />
                  <span>弃权判负 (FF)：</span>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      void sendAction('duel:forfeit', { matchId: match.id, winnerId: match.p1Id })
                    }
                    className="rounded border border-sky-400/35 bg-sky-500/12 px-2 py-0.5 text-[10px] font-bold text-sky-300 hover:bg-sky-500 hover:text-slate-950 cursor-pointer"
                  >
                    判 {p1?.name} 胜
                  </button>
                  {match.p2Id ? (
                    <button
                      type="button"
                      onClick={() =>
                        void sendAction('duel:forfeit', { matchId: match.id, winnerId: match.p2Id })
                      }
                      className="rounded border border-amber-400/35 bg-amber-500/12 px-2 py-0.5 text-[10px] font-bold text-amber-300 hover:bg-amber-500 hover:text-slate-950 cursor-pointer"
                    >
                      判 {p2?.name} 胜
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="rounded-xl border border-white/8 bg-[#0d0f15] px-3 py-2 text-center text-[11px] text-slate-400">
            {frozen ? (
              <span className="inline-flex items-center gap-1 text-rose-300">
                <ShieldWarning size={13} />
                裁判已冻结流程，暂停选手报分
              </span>
            ) : duel.completed ? (
              '排位赛已封盘结榜'
            ) : (
              '比赛中 · 等待房主录入或选手提交比分'
            )}
          </div>
        )}

        {/* Stage Live Betting (Pick'Em) */}
        <div className="rounded-xl border border-white/8 bg-[#0d0f15]/70 px-3 py-2 space-y-1.5">
          <div className="flex items-center justify-between text-[10px] text-slate-400">
            <span>舞台实时押注（{totalVotes} 人支持）</span>
            <span className="font-mono-num">
              {p1Pct}% vs {100 - p1Pct}%
            </span>
          </div>
          <progress
            max={100}
            value={p1Pct}
            aria-label={`STAGE ${stageNum} 支持率`}
            className="elo-balance-progress block"
          />
          {canBet ? (
            <div className="grid grid-cols-2 gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() =>
                  void sendAction('duel:bet', { matchId: match.id, pickPlayerId: match.p1Id })
                }
                className={`truncate rounded-md border px-2 py-1 text-[10px] font-bold transition cursor-pointer ${
                  myBet?.pickPlayerId === match.p1Id
                    ? 'border-sky-400 bg-sky-500 text-slate-950'
                    : 'border-white/10 bg-white/5 text-slate-200 hover:border-sky-400/50'
                }`}
              >
                押 {p1?.name} ({p1Votes})
              </button>
              {match.p2Id ? (
                <button
                  type="button"
                  onClick={() =>
                    void sendAction('duel:bet', { matchId: match.id, pickPlayerId: match.p2Id })
                  }
                  className={`truncate rounded-md border px-2 py-1 text-[10px] font-bold transition cursor-pointer ${
                    myBet?.pickPlayerId === match.p2Id
                      ? 'border-amber-400 bg-amber-500 text-slate-950'
                      : 'border-white/10 bg-white/5 text-slate-200 hover:border-amber-400/50'
                  }`}
                >
                  押 {p2?.name} ({p2Votes})
                </button>
              ) : null}
            </div>
          ) : amIPlayingHere ? (
            <div className="text-center text-[10px] text-slate-500">
              本场参赛选手本人不可押注自己所在舞台
            </div>
          ) : null}
        </div>
      </div>

      {/* Footer status note */}
      <div className="flex items-center justify-between border-t border-white/8 bg-[#12151d] px-4 py-2 text-[10px] text-slate-500">
        <span>规则：{duel.config.ruleNote}</span>
        {isHost ? (
          <span className="inline-flex items-center gap-1 text-slate-400">
            <ArrowCounterClockwise size={11} />
            完赛后自动补位
          </span>
        ) : null}
      </div>
    </div>
  );
}
