import { useEffect, useState } from 'react';
import {
  Code,
  Copy,
  Crown,
  DownloadSimple,
  FloppyDisk,
  Lock,
  LockOpen,
  Medal,
  Sparkle,
  Trash
} from '@phosphor-icons/react';
import { Avatar } from '../../components/common/Avatar';
import { EloBadge } from '../../components/common/EloBadge';
import {
  canManageRoom,
  computeMvpTally,
  computeSeriesSummary,
  getDeciderMapNum,
  getTeamName,
  resolvePickSides
} from '../../constants/game';
import { getMapMeta } from '../../constants/maps';
import {
  buildPostmatchExportJson,
  buildPostmatchReportText,
  copyToClipboard,
  downloadTextFile
} from '../../services/export';
import { useMatchStore } from '../../store/useMatchStore';
import type { PublicRoomState, TeamKey } from '../../types/match';

interface PostmatchPanelProps {
  state: PublicRoomState;
  userId: string | null;
}

type DraftScoreMap = Record<number, { a: string; b: string }>;

function buildScoreDrafts(state: PublicRoomState): DraftScoreMap {
  const next: DraftScoreMap = {};
  const totalMaps = getDeciderMapNum(state);
  for (let mapNum = 1; mapNum <= totalMaps; mapNum += 1) {
    const rec = state.postmatch.mapScores.find((m) => m.mapNum === mapNum);
    next[mapNum] = {
      a: rec ? String(rec.scoreA) : '',
      b: rec ? String(rec.scoreB) : ''
    };
  }
  return next;
}

export function PostmatchPanel({ state, userId }: PostmatchPanelProps) {
  const isAdmin = useMatchStore((s) => s.isAdmin);
  const sendAction = useMatchStore((s) => s.sendAction);
  const pushToast = useMatchStore((s) => s.pushToast);
  const openModal = useMatchStore((s) => s.openModal);

  const isHost = canManageRoom(state, userId, isAdmin);
  const summary = computeSeriesSummary(state);
  const mvp = computeMvpTally(state);
  const myMvpVote = state.postmatch.mvpVotes.find((v) => v.voterUserId === userId) || null;

  const mapScoresKey = JSON.stringify(state.postmatch.mapScores);
  const [draftScores, setDraftScores] = useState<DraftScoreMap>(() => buildScoreDrafts(state));

  useEffect(() => {
    setDraftScores(buildScoreDrafts(state));
    // 仅在服务端比分列表实质变化时刷新输入框草稿，防止其他投票同步打断房主输入
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapScoresKey]);

  const reportText = buildPostmatchReportText(state);

  const handleCopyReport = async () => {
    const ok = await copyToClipboard(reportText);
    pushToast(ok ? '已复制赛后战报' : '复制失败，请手动复制', ok ? 'success' : 'error');
  };

  const handleCopyJson = async () => {
    const json = buildPostmatchExportJson(state);
    const ok = await copyToClipboard(json);
    pushToast(ok ? '已复制赛后战报 JSON' : '复制失败，请手动复制', ok ? 'success' : 'error');
  };

  const handleDownloadJson = () => {
    const json = buildPostmatchExportJson(state);
    const ok = downloadTextFile(`cs2-postmatch-${state.roomId.toLowerCase()}.json`, json);
    pushToast(ok ? '已导出赛后战报 JSON 文件' : '导出文件失败', ok ? 'success' : 'error');
  };

  const handleSaveMapScore = async (mapNum: number) => {
    const entry = draftScores[mapNum] || { a: '', b: '' };
    const aStr = entry.a.trim();
    const bStr = entry.b.trim();

    if (!aStr && !bStr) {
      await sendAction('postmatch:setMapScore', { mapNum, scoreA: null, scoreB: null });
      return;
    }
    if (!aStr || !bStr) {
      pushToast('请同时填写双方回合比分，或点击清除移除该图比分', 'warn');
      return;
    }
    if (!/^\d{1,2}$/.test(aStr) || !/^\d{1,2}$/.test(bStr)) {
      pushToast('回合比分需为 0~99 的整数', 'warn');
      return;
    }

    const res = await sendAction('postmatch:setMapScore', {
      mapNum,
      scoreA: Number.parseInt(aStr, 10),
      scoreB: Number.parseInt(bStr, 10)
    });
    if (res.ok) {
      pushToast(`已保存 MAP ${mapNum} 比分 (${aStr}:${bStr})`, 'success');
    }
  };

  const handleClearSingleScore = async (mapNum: number) => {
    const res = await sendAction('postmatch:setMapScore', {
      mapNum,
      scoreA: null,
      scoreB: null
    });
    if (res.ok) {
      pushToast(`已清除 MAP ${mapNum} 比分`, 'info');
    }
  };

  const handleVoteMvp = async (playerId: string) => {
    if (!state.postmatch.mvpVotingOpen) return;
    await sendAction('postmatch:voteMvp', { playerId });
  };

  const mvpLeaderIds = new Set(mvp.leaders.map((l) => l.player.id));

  return (
    <div className="space-y-5">
      {/* Section 1: Post-Match Scoreboard & Report Export */}
      <div className="esports-panel rounded-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 bg-[#141720] px-4 py-3.5 sm:px-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-sm font-bold tracking-wide text-white">
                POST-MATCH SCOREBOARD &amp; EXPORT // 赛后比分与导出
              </h3>
              {summary.seriesWinner ? (
                <span className="font-mono-num rounded-md border border-emerald-400/45 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                  冠军：{getTeamName(state, summary.seriesWinner)} ({summary.winsA}:{summary.winsB})
                </span>
              ) : (
                <span className="font-mono-num rounded-md border border-white/12 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300">
                  {summary.playedMaps > 0
                    ? `当前大比分 ${summary.winsA}:${summary.winsB}`
                    : '待录入赛果'}
                </span>
              )}
            </div>
            <div className="font-mono-num mt-0.5 text-[11px] text-slate-400">
              总回合统计：{state.room.teamAName} {summary.totalRoundsA} : {summary.totalRoundsB}{' '}
              {state.room.teamBName} · 已录 {summary.playedMaps} 张地图
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyReport()}
              className="font-display inline-flex items-center gap-1.5 rounded-xl bg-[#ff5500] px-3.5 py-2 text-xs font-bold text-white shadow-[0_6px_18px_rgba(255,85,0,0.28)] transition hover:bg-[#ff6b22] active:scale-[0.98] cursor-pointer"
            >
              <Copy size={14} weight="bold" />
              <span>复制赛后战报</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadJson}
              className="font-mono-num inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-white/10 active:scale-[0.98] cursor-pointer"
            >
              <DownloadSimple size={14} weight="bold" />
              <span>下载 JSON</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyJson()}
              className="font-mono-num inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-white/10 active:scale-[0.98] cursor-pointer"
            >
              <Code size={14} weight="bold" />
              <span>复制 JSON</span>
            </button>

            {isHost && summary.playedMaps > 0 ? (
              <button
                type="button"
                onClick={() =>
                  openModal({
                    kind: 'confirm',
                    title: '清空赛后单图比分',
                    message: '确定要清空所有已录入的地图回合比分吗？（不影响选人、地图 BP 与 MVP 投票）',
                    confirmLabel: '确认清空',
                    danger: true,
                    onConfirm: async () => {
                      await sendAction('postmatch:clearScores');
                    }
                  })
                }
                className="font-mono-num inline-flex items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-500/12 px-3 py-2 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/22 cursor-pointer"
              >
                <Trash size={14} weight="bold" />
                <span>清空比分</span>
              </button>
            ) : null}
          </div>
        </div>

        {/* Map-by-Map Score Rows */}
        <div className="space-y-3 p-4 sm:p-5">
          <div className="space-y-2.5">
            {summary.mapResults.map((item) => {
              const meta = getMapMeta(item.mapId);
              const draft = draftScores[item.mapNum] || { a: '', b: '' };
              const sideLabel = item.pick
                ? (() => {
                    const { ctTeamName, tTeamName } = resolvePickSides(item.pick, state);
                    return `${getTeamName(state, item.pick.pickedBy)} PICK · CT ${ctTeamName} / T ${tTeamName}`;
                  })()
                : item.decider?.sideMode === 'KNIFE'
                ? 'DECIDER · 拼刀决边'
                : item.decider?.sideMode === 'A_CT'
                ? `DECIDER · CT ${getTeamName(state, 'A')}`
                : `DECIDER · CT ${getTeamName(state, 'B')}`;

              return (
                <div
                  key={item.mapNum}
                  className="flex flex-col gap-3 rounded-xl border border-white/8 bg-[#0d0f15] px-3.5 py-3 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`font-display shrink-0 rounded-lg px-2.5 py-1 text-xs font-bold ${
                        item.isDecider
                          ? 'bg-[#ff5500] text-white'
                          : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                      }`}
                    >
                      MAP {item.mapNum}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-bold text-white">
                          {meta ? meta.name : item.mapId}
                        </span>
                        {meta?.cn ? (
                          <span className="text-xs text-slate-400">{meta.cn}</span>
                        ) : null}
                        {item.score ? (
                          <span
                            className={`font-mono-num rounded px-2 py-0.5 text-[11px] font-bold ${
                              item.winner === 'A'
                                ? 'bg-sky-500/20 text-sky-300'
                                : item.winner === 'B'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-white/10 text-slate-300'
                            }`}
                          >
                            {item.score.scoreA} : {item.score.scoreB}
                            {item.winner ? ` · ${getTeamName(state, item.winner)} 胜` : ' · 平局'}
                          </span>
                        ) : (
                          <span className="font-mono-num text-[11px] text-slate-500">
                            {summary.seriesWinner ? '未进行' : '未录入'}
                          </span>
                        )}
                      </div>
                      <div className="font-mono-num mt-0.5 truncate text-[11px] text-slate-400">
                        {sideLabel}
                      </div>
                    </div>
                  </div>

                  {isHost ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleSaveMapScore(item.mapNum);
                      }}
                      className="flex flex-wrap items-center gap-2 shrink-0"
                    >
                      <label className="font-mono-num flex items-center gap-1.5 text-[11px] text-sky-300">
                        <span className="max-w-[78px] truncate">{state.room.teamAName}</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={2}
                          value={draft.a}
                          onChange={(e) => {
                            const val = e.target.value.replace(/[^\d]/g, '').slice(0, 2);
                            setDraftScores((prev) => ({
                              ...prev,
                              [item.mapNum]: { ...draft, a: val }
                            }));
                          }}
                          placeholder="13"
                          aria-label={`MAP ${item.mapNum} ${state.room.teamAName} 回合得分`}
                          className="font-mono-num w-12 rounded-lg border border-white/15 bg-[#141720] px-2 py-1 text-center text-xs font-bold text-white outline-none focus:border-sky-400"
                        />
                      </label>

                      <span className="font-mono-num text-xs font-bold text-slate-500">:</span>

                      <label className="font-mono-num flex items-center gap-1.5 text-[11px] text-amber-300">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={2}
                          value={draft.b}
                          onChange={(e) => {
                            const val = e.target.value.replace(/[^\d]/g, '').slice(0, 2);
                            setDraftScores((prev) => ({
                              ...prev,
                              [item.mapNum]: { ...draft, b: val }
                            }));
                          }}
                          placeholder="9"
                          aria-label={`MAP ${item.mapNum} ${state.room.teamBName} 回合得分`}
                          className="font-mono-num w-12 rounded-lg border border-white/15 bg-[#141720] px-2 py-1 text-center text-xs font-bold text-white outline-none focus:border-amber-400"
                        />
                        <span className="max-w-[78px] truncate">{state.room.teamBName}</span>
                      </label>

                      <button
                        type="submit"
                        className="font-mono-num inline-flex items-center gap-1 rounded-lg bg-[#ff5500]/18 border border-[#ff5500]/50 px-2.5 py-1 text-[11px] font-bold text-[#ff884d] transition hover:bg-[#ff5500] hover:text-white cursor-pointer"
                      >
                        <FloppyDisk size={12} weight="bold" />
                        <span>保存</span>
                      </button>

                      {item.score ? (
                        <button
                          type="button"
                          onClick={() => void handleClearSingleScore(item.mapNum)}
                          className="font-mono-num rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-slate-400 transition hover:border-rose-500/40 hover:text-rose-300 cursor-pointer"
                        >
                          清除
                        </button>
                      ) : null}
                    </form>
                  ) : null}
                </div>
              );
            })}
          </div>

          {/* Post-match Report Preview */}
          <div className="space-y-1.5 pt-1">
            <div className="font-mono-num text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              赛后战报预览（可直接复制发送至战队群 / Discord）
            </div>
            <pre className="font-mono-num m-0 overflow-x-auto whitespace-pre-wrap rounded-xl border border-white/8 bg-[#0d0f15] p-3.5 text-xs leading-relaxed text-slate-200">
              {reportText}
            </pre>
          </div>
        </div>
      </div>

      {/* Section 2: Post-Match MVP Voting */}
      <div className="esports-panel rounded-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 bg-[#141720] px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#ff5500]/45 bg-[#ff5500]/15 text-[#ff884d]">
              <Medal size={16} weight="bold" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-display text-sm font-bold tracking-wide text-white">
                  POST-MATCH MVP VOTING // 赛后 MVP 投票
                </h3>
                <span
                  className={`font-mono-num rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                    state.postmatch.mvpVotingOpen
                      ? 'border-emerald-400/40 bg-emerald-400/12 text-emerald-300'
                      : 'border-[#ff5500]/45 bg-[#ff5500]/15 text-[#ff884d]'
                  }`}
                >
                  {state.postmatch.mvpVotingOpen ? '投票进行中' : '已锁定封存'}
                </span>
              </div>
              <div className="font-mono-num mt-0.5 text-[11px] text-slate-400">
                全房（队员与观战席）共 {mvp.totalVotes} 票
                {myMvpVote
                  ? ` · 我投给了 ${mvp.byPlayerId[myMvpVote.playerId]?.player.name || '队员'}`
                  : ' · 点击任意参战队员卡片即可投出 MVP'}
              </div>
            </div>
          </div>

          {isHost ? (
            <button
              type="button"
              onClick={() =>
                void sendAction('postmatch:toggleMvpVoting', {
                  open: !state.postmatch.mvpVotingOpen
                })
              }
              className={`font-mono-num inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
                state.postmatch.mvpVotingOpen
                  ? 'border-[#ff5500]/45 bg-[#ff5500]/12 text-[#ff884d] hover:bg-[#ff5500]/22'
                  : 'border-emerald-400/40 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20'
              }`}
            >
              {state.postmatch.mvpVotingOpen ? (
                <>
                  <Lock size={13} weight="bold" />
                  <span>锁定 MVP 投票</span>
                </>
              ) : (
                <>
                  <LockOpen size={13} weight="bold" />
                  <span>重新开放投票</span>
                </>
              )}
            </button>
          ) : null}
        </div>

        <div className="space-y-4 p-4 sm:p-5">
          {/* MVP Leader Spotlight */}
          {mvp.leaders.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/40 bg-gradient-to-r from-amber-500/12 via-[#ff5500]/10 to-transparent px-4 py-3">
              <div className="flex items-center gap-2.5">
                <Sparkle size={18} weight="fill" className="text-amber-300 shrink-0" />
                <div>
                  <div className="font-mono-num text-[10px] font-bold uppercase tracking-wider text-amber-300">
                    {mvp.leaders.length > 1
                      ? state.postmatch.mvpVotingOpen
                        ? '当前并列领跑 (TIED)'
                        : '本场并列 MVP'
                      : state.postmatch.mvpVotingOpen
                      ? '当前 MVP 领跑'
                      : '本场 OFFICIAL MVP'}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3">
                    {mvp.leaders.map((leader) => (
                      <div key={leader.player.id} className="flex items-center gap-2">
                        <Avatar
                          name={leader.player.name}
                          color={leader.player.color}
                          avatarUrl={leader.player.avatarUrl}
                          size="sm"
                        />
                        <span className="font-display text-sm font-bold text-white">
                          {leader.player.name}
                        </span>
                        <span
                          className={`font-mono-num rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            leader.team === 'A'
                              ? 'bg-sky-500/20 text-sky-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {getTeamName(state, leader.team)} · {leader.votes} 票 ({leader.pct}%)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {/* Two Teams Candidate Cards */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {(['A', 'B'] as const satisfies readonly TeamKey[]).map((teamKey) => {
              const isA = teamKey === 'A';
              const teamCandidates = mvp.candidates.filter((c) => c.team === teamKey);

              return (
                <div
                  key={teamKey}
                  className={`rounded-xl border border-white/8 bg-[#0d0f15] overflow-hidden border-t-2 ${
                    isA ? 'border-t-sky-400' : 'border-t-amber-400'
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-white/8 bg-[#141720] px-3.5 py-2.5">
                    <span className="font-display text-xs font-bold tracking-wide text-white">
                      {getTeamName(state, teamKey)}
                    </span>
                    <span
                      className={`font-mono-num text-[11px] font-bold ${
                        isA ? 'text-sky-400' : 'text-amber-400'
                      }`}
                    >
                      {teamCandidates.reduce((acc, c) => acc + c.votes, 0)} 票
                    </span>
                  </div>

                  <div className="space-y-2 p-3">
                    {teamCandidates.map((cand) => {
                      const isMyChoice = myMvpVote?.playerId === cand.player.id;
                      const isLeader = mvpLeaderIds.has(cand.player.id);
                      const voterPreview = cand.voters.slice(0, 3).map((v) => v.voterName);
                      const extraVoters = cand.voters.length - voterPreview.length;

                      return (
                        <button
                          key={cand.player.id}
                          type="button"
                          disabled={!state.postmatch.mvpVotingOpen}
                          onClick={() => void handleVoteMvp(cand.player.id)}
                          className={`w-full rounded-xl border p-2.5 text-left transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-80 ${
                            isMyChoice
                              ? 'border-[#ff5500]/75 bg-[#ff5500]/12 shadow-[0_0_20px_rgba(255,85,0,0.16)]'
                              : isLeader
                              ? 'border-amber-400/45 bg-amber-500/8 hover:border-amber-400/70'
                              : 'border-white/8 bg-[#12141b] hover:border-white/25 hover:bg-[#191c26]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 flex-1 items-center gap-2.5">
                              <Avatar
                                name={cand.player.name}
                                color={cand.player.color}
                                avatarUrl={cand.player.avatarUrl}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-sm font-bold text-white">
                                    {cand.player.name}
                                  </span>
                                  {isLeader ? (
                                    <Crown
                                      size={13}
                                      weight="fill"
                                      className="shrink-0 text-amber-300"
                                    />
                                  ) : null}
                                  {isMyChoice ? (
                                    <span className="font-mono-num shrink-0 rounded bg-[#ff5500] px-1.5 py-0.5 text-[9px] font-bold text-white">
                                      我的 MVP
                                    </span>
                                  ) : null}
                                </div>
                                <div className="font-mono-num text-[11px] text-slate-400">
                                  {cand.player.role}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2.5 shrink-0">
                              <EloBadge elo={cand.player.elo} compact />
                              <div className="font-mono-num text-right min-w-[54px]">
                                <div className="text-xs font-bold text-white">
                                  {cand.votes} 票
                                </div>
                                <div className="text-[10px] text-slate-400">{cand.pct}%</div>
                              </div>
                            </div>
                          </div>

                          <div className="mt-2 space-y-1">
                            <progress
                              max={Math.max(1, mvp.totalVotes)}
                              value={cand.votes}
                              aria-label={`${cand.player.name} MVP 得票占比`}
                              className="mvp-vote-progress block"
                            />
                            {cand.voters.length > 0 ? (
                              <div className="font-mono-num truncate text-[10px] text-slate-400">
                                投票：{voterPreview.join(', ')}
                                {extraVoters > 0 ? ` +${extraVoters}` : ''}
                              </div>
                            ) : null}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
