import { useEffect, useState } from 'react';
import {
  ArrowsLeftRight,
  BellRinging,
  Coins,
  Copy,
  Crosshair,
  MapPin,
  MapTrifold,
  Play,
  ShareNetwork,
  Star,
  UploadSimple,
  UserPlus,
  Users
} from '@phosphor-icons/react';
import {
  DUEL_PRESET_MAPS,
  DUEL_PRESET_RULES,
  getMaxPlayers,
  getPlayer,
  getRecommendedSwissRounds,
  getSeriesFormat,
  isDuelFormat,
  isMatchStarted
} from '../../constants/game';
import { copyToClipboard } from '../../services/export';
import { useMatchStore } from '../../store/useMatchStore';
import type { PublicRoomState, SeriesFormat } from '../../types/match';

interface MatchupBannerProps {
  state: PublicRoomState;
  isHost: boolean;
}

export function MatchupBanner({ state, isHost }: MatchupBannerProps) {
  const enteredPasswordCache = useMatchStore((s) => s.enteredPasswordCache);
  const sendAction = useMatchStore((s) => s.sendAction);
  const pushToast = useMatchStore((s) => s.pushToast);
  const openModal = useMatchStore((s) => s.openModal);

  const [titleDraft, setTitleDraft] = useState(state.room.title);
  const [titleFocused, setTitleFocused] = useState(false);

  const [teamADraft, setTeamADraft] = useState(state.room.teamAName);
  const [teamAFocused, setTeamAFocused] = useState(false);

  const [teamBDraft, setTeamBDraft] = useState(state.room.teamBName);
  const [teamBFocused, setTeamBFocused] = useState(false);

  const [coinAnimating, setCoinAnimating] = useState(false);

  useEffect(() => {
    if (!titleFocused) setTitleDraft(state.room.title);
  }, [state.room.title, titleFocused]);

  useEffect(() => {
    if (!teamAFocused) setTeamADraft(state.room.teamAName);
  }, [state.room.teamAName, teamAFocused]);

  useEffect(() => {
    if (!teamBFocused) setTeamBDraft(state.room.teamBName);
  }, [state.room.teamBName, teamBFocused]);

  const capA = getPlayer(state, state.captains.A);
  const capB = getPlayer(state, state.captains.B);
  const seriesFormat = getSeriesFormat(state);
  const isDuelMode = isDuelFormat(state);
  const maxPlayers = getMaxPlayers(state);
  const matchStarted = isMatchStarted(state);
  const duel = state.duel;

  const [duelMapDraft, setDuelMapDraft] = useState(duel.config.fixedMapName);
  const [duelMapFocused, setDuelMapFocused] = useState(false);
  const [duelRuleDraft, setDuelRuleDraft] = useState(duel.config.ruleNote);
  const [duelRuleFocused, setDuelRuleFocused] = useState(false);

  useEffect(() => {
    if (!duelMapFocused) setDuelMapDraft(duel.config.fixedMapName);
  }, [duel.config.fixedMapName, duelMapFocused]);

  useEffect(() => {
    if (!duelRuleFocused) setDuelRuleDraft(duel.config.ruleNote);
  }, [duel.config.ruleNote, duelRuleFocused]);

  const ready = isDuelMode
    ? state.players.length >= 2 && state.players.length <= maxPlayers
    : Boolean(state.players.length === 10 && capA && capB && capA.id !== capB.id);
  const boundPlayers = state.players.filter((p) => Boolean(p.ownerUserId));
  const readyCount = boundPlayers.filter((p) => p.ready).length;
  const unreadyCount = boundPlayers.length - readyCount;
  const inviteUrl = `${window.location.origin}/?room=${encodeURIComponent(state.roomId)}`;

  const handleCopyInviteLink = async () => {
    const ok = await copyToClipboard(inviteUrl);
    pushToast(
      ok ? '已复制房间直达链接（不含密码）' : '复制失败，请手动复制',
      ok ? 'success' : 'error'
    );
  };

  const handleCopyGroupInvite = async () => {
    const text = `CS2 内战房间已开启 [${seriesFormat}]\n点击加入：${inviteUrl}\n房间号：${state.roomId}\n密码：${enteredPasswordCache}`;
    const ok = await copyToClipboard(text);
    pushToast(
      ok ? '已复制群邀请文案（含链接与密码）' : '复制失败，请手动复制',
      ok ? 'success' : 'error'
    );
  };

  const handleStartDraft = () => {
    if (!isHost || !ready) return;
    if (isDuelMode) {
      if (duel.started) {
        void sendAction('phase:set', { phase: 'duel' });
        return;
      }
      if (unreadyCount > 0) {
        openModal({
          kind: 'confirm',
          title: '仍有选手尚未点击准备',
          message: `当前有 ${unreadyCount} 名已入座真人选手尚未准备就绪（已准备 ${readyCount}/${boundPlayers.length}），确定仍要立即开启 1v1 单挑排位赛吗？`,
          confirmLabel: '仍要开赛',
          onConfirm: async () => {
            await sendAction('duel:start');
          }
        });
        return;
      }
      void sendAction('duel:start');
      return;
    }

    if (unreadyCount > 0) {
      openModal({
        kind: 'confirm',
        title: '仍有选手尚未点击准备',
        message: `当前有 ${unreadyCount} 名已入座真人选手尚未准备就绪（已准备 ${readyCount}/${boundPlayers.length}），确定仍要立即开启 5EPL 队长选人吗？`,
        confirmLabel: '仍要开选',
        onConfirm: async () => {
          await sendAction('draft:start');
        }
      });
      return;
    }
    void sendAction('draft:start');
  };

  const handleDuelMapCommit = () => {
    setDuelMapFocused(false);
    const trimmed = duelMapDraft.trim();
    if (isHost && !duel.started && trimmed && trimmed !== duel.config.fixedMapName) {
      void sendAction('duel:updateConfig', { fixedMapName: trimmed });
    } else {
      setDuelMapDraft(duel.config.fixedMapName);
    }
  };

  const handleDuelRuleCommit = () => {
    setDuelRuleFocused(false);
    const trimmed = duelRuleDraft.trim();
    if (isHost && !duel.started && trimmed && trimmed !== duel.config.ruleNote) {
      void sendAction('duel:updateConfig', { ruleNote: trimmed });
    } else {
      setDuelRuleDraft(duel.config.ruleNote);
    }
  };

  const handleTitleCommit = () => {
    setTitleFocused(false);
    const trimmed = titleDraft.trim();
    if (isHost && trimmed && trimmed !== state.room.title) {
      void sendAction('room:updateMeta', { title: trimmed });
    } else {
      setTitleDraft(state.room.title);
    }
  };

  const handleTeamCommit = (side: 'A' | 'B') => {
    if (side === 'A') {
      setTeamAFocused(false);
      const trimmed = teamADraft.trim();
      if (isHost && trimmed && trimmed !== state.room.teamAName) {
        void sendAction('room:updateMeta', { teamAName: trimmed });
      } else {
        setTeamADraft(state.room.teamAName);
      }
    } else {
      setTeamBFocused(false);
      const trimmed = teamBDraft.trim();
      if (isHost && trimmed && trimmed !== state.room.teamBName) {
        void sendAction('room:updateMeta', { teamBName: trimmed });
      } else {
        setTeamBDraft(state.room.teamBName);
      }
    }
  };

  const handleCoinFlip = () => {
    if (!isHost || state.draft.started) return;
    setCoinAnimating(true);
    window.setTimeout(() => setCoinAnimating(false), 750);
    void sendAction('coin:flip');
  };

  return (
    <div className="esports-panel rounded-2xl overflow-hidden">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 bg-[#141720] px-4 py-3 sm:px-5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="font-mono-num shrink-0 rounded-md border border-[#ff5500]/40 bg-[#ff5500]/14 px-2 py-1 text-xs font-bold text-[#ff884d]">
            #{state.roomId}
          </span>
          <input
            type="text"
            maxLength={60}
            value={titleDraft}
            readOnly={!isHost}
            disabled={!isHost}
            aria-label="赛事房间标题"
            onFocus={() => setTitleFocused(true)}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={handleTitleCommit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
            className="font-display min-w-[180px] flex-1 truncate rounded-md border border-transparent bg-transparent px-2 py-1 text-sm font-bold text-white outline-none transition enabled:hover:border-white/10 enabled:focus:border-[#ff5500] enabled:focus:bg-[#0d0f15]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* BO3 / BO5 / 1V1 Format Switcher */}
          <div
            className="inline-flex items-center rounded-lg border border-white/12 bg-[#0d0f15] p-0.5"
            role="group"
            aria-label="赛事赛制选择"
          >
            {(['BO3', 'BO5', '1V1'] as const satisfies readonly SeriesFormat[]).map((fmt) => {
              const active = seriesFormat === fmt;
              const canSwitch = isHost && !state.veto.started && !matchStarted;
              return (
                <button
                  key={fmt}
                  type="button"
                  disabled={!canSwitch}
                  title={
                    canSwitch
                      ? `切换赛制为 ${fmt === '1V1' ? '1V1 单挑排位' : fmt}`
                      : matchStarted || state.veto.started
                      ? '比赛已开始，请先重置后再切换赛制'
                      : `当前赛制：${seriesFormat}`
                  }
                  onClick={() => {
                    if (canSwitch && !active) {
                      void sendAction('room:updateMeta', { seriesFormat: fmt });
                    }
                  }}
                  className={`font-mono-num rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                    active
                      ? 'bg-[#ff5500] text-white shadow-[0_2px_10px_rgba(255,85,0,0.35)]'
                      : 'text-slate-400 hover:text-white'
                  } ${canSwitch ? 'cursor-pointer' : 'cursor-default opacity-85'}`}
                >
                  {fmt === '1V1' ? '1V1 单挑' : fmt}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => void handleCopyInviteLink()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-white/10 active:scale-[0.98] cursor-pointer"
          >
            <Copy size={13} weight="bold" />
            <span>复制邀请链接</span>
          </button>

          {enteredPasswordCache ? (
            <button
              type="button"
              onClick={() => void handleCopyGroupInvite()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-white/10 active:scale-[0.98] cursor-pointer"
            >
              <ShareNetwork size={13} weight="bold" />
              <span>复制群邀请</span>
            </button>
          ) : null}

          {isHost ? (
            <>
              <button
                type="button"
                disabled={matchStarted}
                onClick={() => void sendAction('lobby:readyCheck')}
                title="向所有已入座未准备队员发送准备提醒"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/12 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/22 active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                <BellRinging size={13} weight="bold" />
                <span>全员点名 ({readyCount}/{boundPlayers.length})</span>
              </button>

              {!isDuelMode ? (
                <button
                  type="button"
                  onClick={() => openModal({ kind: 'mapPool' })}
                  className="font-mono-num inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-white/10 active:scale-[0.98] cursor-pointer"
                >
                  <MapTrifold size={13} weight="bold" />
                  <span>地图池 ({state.activeMapIds.length}/7)</span>
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => openModal({ kind: 'bulkImport' })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-white/10 active:scale-[0.98] cursor-pointer"
              >
                <UploadSimple size={13} weight="bold" />
                <span>批量导入</span>
              </button>

              {state.players.length < maxPlayers ? (
                <button
                  type="button"
                  onClick={() => void sendAction('player:fillDemo')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-white/10 active:scale-[0.98] cursor-pointer"
                >
                  <Users size={13} weight="bold" />
                  <span>
                    {isDuelMode
                      ? state.players.length < 8
                        ? '补至 8 人'
                        : '补满 16 人'
                      : '补满 10 人'}
                  </span>
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => openModal({ kind: 'player', player: null })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#ff5500]/50 bg-[#ff5500]/15 px-3 py-1.5 text-xs font-bold text-[#ff884d] transition hover:bg-[#ff5500] hover:text-white active:scale-[0.98] cursor-pointer"
              >
                <UserPlus size={13} weight="bold" />
                <span>添加玩家</span>
              </button>
            </>
          ) : null}
        </div>
      </div>

      {/* Mode Specific Main Grid */}
      {isDuelMode ? (
        <div className="grid grid-cols-1 divide-y divide-white/8 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* Fixed Map & Rule Setup */}
          <div className="lg:col-span-5 p-5 space-y-3.5 bg-gradient-to-br from-[#ff5500]/[0.06] via-transparent to-transparent">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-num inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-[#ff884d]">
                <MapPin size={13} weight="fill" />
                <span>FIXED ARENA // 固定地图免 BP</span>
              </span>
              <span className="font-mono-num text-[10px] text-slate-400">全员同图三舞台并打</span>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="duel-fixed-map"
                className="font-mono-num block text-[11px] font-semibold text-slate-300"
              >
                单挑固定地图名称
              </label>
              <input
                id="duel-fixed-map"
                type="text"
                maxLength={36}
                disabled={!isHost || duel.started}
                value={duelMapDraft}
                onFocus={() => setDuelMapFocused(true)}
                onChange={(e) => setDuelMapDraft(e.target.value)}
                onBlur={handleDuelMapCommit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                className="w-full rounded-lg border border-white/12 bg-[#0d0f15] px-3 py-2 text-sm font-bold text-white outline-none transition focus:border-[#ff5500] disabled:opacity-65"
              />
              <div className="flex flex-wrap gap-1.5">
                {DUEL_PRESET_MAPS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={!isHost || duel.started}
                    onClick={() =>
                      void sendAction('duel:updateConfig', { fixedMapName: preset })
                    }
                    className={`font-mono-num rounded-md border px-2 py-0.5 text-[10px] font-semibold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                      duel.config.fixedMapName === preset
                        ? 'border-[#ff5500] bg-[#ff5500]/20 text-[#ff884d]'
                        : 'border-white/10 bg-white/4 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="duel-rule-note"
                className="font-mono-num block text-[11px] font-semibold text-slate-300"
              >
                单局胜负规则标注
              </label>
              <input
                id="duel-rule-note"
                type="text"
                maxLength={48}
                disabled={!isHost || duel.started}
                value={duelRuleDraft}
                onFocus={() => setDuelRuleFocused(true)}
                onChange={(e) => setDuelRuleDraft(e.target.value)}
                onBlur={handleDuelRuleCommit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                className="w-full rounded-lg border border-white/12 bg-[#0d0f15] px-3 py-1.5 text-xs text-slate-100 outline-none transition focus:border-[#ff5500] disabled:opacity-65"
              />
              <div className="flex flex-wrap gap-1.5">
                {DUEL_PRESET_RULES.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={!isHost || duel.started}
                    onClick={() =>
                      void sendAction('duel:updateConfig', { ruleNote: preset })
                    }
                    className={`font-mono-num rounded-md border px-2 py-0.5 text-[10px] transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                      duel.config.ruleNote === preset
                        ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                        : 'border-white/10 bg-white/4 text-slate-400 hover:border-white/25'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Swiss Rules & Stage Controls */}
          <div className="lg:col-span-4 p-5 space-y-3.5 bg-[#101218]">
            <div className="font-mono-num flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-sky-400">
              <Crosshair size={13} weight="bold" />
              <span>SWISS RANKED // 瑞士轮三舞台设置</span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl border border-white/10 bg-[#141720] p-2.5 space-y-1">
                <div className="text-[10px] text-slate-400">瑞士轮轮数</div>
                <div className="flex items-center justify-between gap-2">
                  <select
                    aria-label="瑞士轮总轮数"
                    disabled={!isHost || duel.started}
                    value={duel.config.totalRounds}
                    onChange={(e) =>
                      void sendAction('duel:updateConfig', {
                        totalRounds: Number.parseInt(e.target.value, 10),
                        autoRounds: false
                      })
                    }
                    className="font-mono-num rounded border border-white/12 bg-[#0d0f15] px-2 py-1 text-xs font-bold text-white outline-none disabled:opacity-60"
                  >
                    {[1, 2, 3, 4, 5, 6, 7].map((r) => (
                      <option key={r} value={r}>
                        {r} 轮
                      </option>
                    ))}
                  </select>
                  {isHost && !duel.started ? (
                    <button
                      type="button"
                      onClick={() =>
                        void sendAction('duel:updateConfig', { autoRounds: true })
                      }
                      className={`font-mono-num rounded px-1.5 py-0.5 text-[10px] font-bold cursor-pointer ${
                        duel.config.autoRounds
                          ? 'bg-sky-500/20 text-sky-300'
                          : 'bg-white/6 text-slate-400 hover:text-white'
                      }`}
                    >
                      推荐({getRecommendedSwissRounds(state.players.length)})
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#141720] p-2.5 space-y-1">
                <div className="text-[10px] text-slate-400">首轮配对方式</div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    disabled={!isHost || duel.started}
                    onClick={() =>
                      void sendAction('duel:updateConfig', { seedingMode: 'elo' })
                    }
                    className={`flex-1 rounded py-1 text-[11px] font-bold cursor-pointer disabled:opacity-60 ${
                      duel.config.seedingMode === 'elo'
                        ? 'bg-sky-500 text-slate-950'
                        : 'bg-white/6 text-slate-300'
                    }`}
                  >
                    ELO 种子
                  </button>
                  <button
                    type="button"
                    disabled={!isHost || duel.started}
                    onClick={() =>
                      void sendAction('duel:updateConfig', { seedingMode: 'random' })
                    }
                    className={`flex-1 rounded py-1 text-[11px] font-bold cursor-pointer disabled:opacity-60 ${
                      duel.config.seedingMode === 'random'
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-white/6 text-slate-300'
                    }`}
                  >
                    随机
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#141720] px-3 py-2 text-xs">
              <div>
                <div className="font-semibold text-white">选手自助报分 + 对手确认</div>
                <div className="text-[10px] text-slate-400">
                  开启后台上选手可自填比分，对手点确认生效（房主随时可录分/仲裁）
                </div>
              </div>
              <button
                type="button"
                disabled={!isHost || duel.started}
                onClick={() =>
                  void sendAction('duel:updateConfig', {
                    allowPlayerReport: !duel.config.allowPlayerReport
                  })
                }
                className={`font-mono-num shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer disabled:opacity-60 ${
                  duel.config.allowPlayerReport
                    ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300'
                    : 'border-white/12 bg-white/5 text-slate-400'
                }`}
              >
                {duel.config.allowPlayerReport ? '已开启' : '仅房主'}
              </button>
            </div>
          </div>

          {/* Launch Box */}
          <div className="lg:col-span-3 p-5 flex flex-col justify-between gap-3 bg-[#101218]">
            <div className="space-y-1.5">
              <div className="font-mono-num text-[11px] font-bold tracking-wider text-emerald-400">
                RATING // 起始分与实时算分
              </div>
              <p className="text-xs leading-relaxed text-slate-300">
                开赛后锁定每位选手 <strong className="text-white">5E ELO</strong>{' '}
                作为起始单挑排位分；三舞台同时开打，每次录分后结合
                <strong className="text-emerald-300">双方分差倍率</strong>
                全自动实时结算排位分涨跌与瑞士轮榜。
              </p>
            </div>

            <button
              type="button"
              disabled={!isHost || !ready}
              onClick={handleStartDraft}
              className={`font-display inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-bold tracking-wider transition active:scale-[0.98] ${
                ready && isHost
                  ? 'bg-[#ff5500] text-white shadow-[0_6px_20px_rgba(255,85,0,0.3)] hover:bg-[#ff6b22] cursor-pointer'
                  : 'border border-white/10 bg-white/5 text-slate-400 cursor-not-allowed'
              }`}
            >
              <Play size={14} weight="fill" />
              <span>
                {duel.started
                  ? '进入三舞台单挑面板'
                  : isHost
                  ? ready
                    ? unreadyCount > 0
                      ? `开启 1v1 单挑排位 (${state.players.length}人 · ${unreadyCount}未准备)`
                      : `确定人数并开启 1v1 排位 (${state.players.length} 人)`
                    : `至少需 2 名参赛选手 (${state.players.length}/${maxPlayers})`
                  : `等待房主开启 1v1 排位 (${state.players.length} 人)`}
              </span>
            </button>
          </div>
        </div>
      ) : (
        /* VS Grid for 5v5 BO3/BO5 */
        <div className="grid grid-cols-1 divide-y divide-white/8 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
        {/* Team A */}
        <div className="lg:col-span-4 bg-gradient-to-br from-sky-500/[0.08] via-transparent to-transparent p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono-num text-[11px] font-bold tracking-wider text-sky-400">
              CAPTAIN A // BLUE
            </span>
            <span className="font-mono-num rounded border border-white/12 bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-300">
              {state.room.firstPickTeam === 'A' ? '1ST PICK' : '2ND PICK'} ·{' '}
              {state.room.firstVetoTeam === 'A' ? '1ST BAN' : '2ND BAN'}
            </span>
          </div>

          <input
            type="text"
            maxLength={28}
            value={teamADraft}
            readOnly={!isHost}
            disabled={!isHost}
            aria-label="Team A 队名"
            onFocus={() => setTeamAFocused(true)}
            onChange={(e) => setTeamADraft(e.target.value)}
            onBlur={() => handleTeamCommit('A')}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
            className="font-display w-full rounded-lg border border-transparent bg-transparent px-1 py-1 text-2xl font-bold uppercase text-white outline-none transition enabled:hover:border-white/10 enabled:focus:border-sky-400 enabled:focus:bg-[#0d0f15]"
          />

          <div className="flex items-center justify-between text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Star size={14} weight="fill" className="text-sky-400" />
              <span>{capA ? capA.name : '未指定队长 A'}</span>
            </span>
            {capA ? (
              <span className="font-mono-num font-bold text-sky-300">{capA.elo} ELO</span>
            ) : null}
          </div>
        </div>

        {/* Center Toss & Launch */}
        <div className="lg:col-span-4 bg-[#101218] p-5 flex flex-col items-center justify-center gap-3.5 text-center">
          <button
            type="button"
            disabled={!isHost || state.draft.started}
            onClick={handleCoinFlip}
            className="group inline-flex items-center gap-3 rounded-xl border border-white/10 bg-[#191c26] px-4 py-2.5 text-xs font-bold text-slate-100 transition hover:border-[#ff5500]/50 hover:bg-[#212634] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <span
              className={`inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#ff5500]/60 bg-[#ff5500]/20 text-[#ff884d] ${
                coinAnimating ? 'coin-flip-anim' : ''
              }`}
            >
              <Coins size={18} weight="fill" />
            </span>
            <span className="font-display tracking-wide">
              {coinAnimating ? '抛硬币判定中...' : '抛硬币决先手'}
            </span>
          </button>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              disabled={!isHost || state.draft.started}
              onClick={() => void sendAction('order:swap', { target: 'pick' })}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/4 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:bg-white/10 hover:text-white disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
            >
              <ArrowsLeftRight size={12} />
              <span>换选人先手</span>
            </button>
            <button
              type="button"
              disabled={!isHost || state.veto.started}
              onClick={() => void sendAction('order:swap', { target: 'veto' })}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/4 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:bg-white/10 hover:text-white disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
            >
              <ArrowsLeftRight size={12} />
              <span>换 BP 先手</span>
            </button>
          </div>

          {state.room.coinResult ? (
            <div className="font-mono-num w-full rounded-lg border border-[#ff5500]/30 bg-[#ff5500]/10 px-3 py-1.5 text-[11px] font-medium text-amber-200">
              {state.room.coinResult}
            </div>
          ) : null}

          <button
            type="button"
            disabled={!isHost || !ready}
            onClick={handleStartDraft}
            className={`font-display inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold tracking-wider transition active:scale-[0.98] ${
              ready && isHost
                ? 'bg-[#ff5500] text-white shadow-[0_6px_20px_rgba(255,85,0,0.3)] hover:bg-[#ff6b22] cursor-pointer'
                : 'border border-white/10 bg-white/5 text-slate-400 cursor-not-allowed'
            }`}
          >
            <Play size={14} weight="fill" />
            <span>
              {isHost
                ? ready
                  ? unreadyCount > 0
                    ? `开启 5EPL 队长选人 (${unreadyCount} 人未准备)`
                    : '开启 5EPL 队长选人'
                  : `需满 10 人并指定双队长 (${state.players.length}/10)`
                : '等待房主开启 5EPL 选人'}
            </span>
          </button>
        </div>

        {/* Team B */}
        <div className="lg:col-span-4 bg-gradient-to-bl from-amber-500/[0.08] via-transparent to-transparent p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono-num text-[11px] font-bold tracking-wider text-amber-400">
              CAPTAIN B // AMBER
            </span>
            <span className="font-mono-num rounded border border-white/12 bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-300">
              {state.room.firstPickTeam === 'B' ? '1ST PICK' : '2ND PICK'} ·{' '}
              {state.room.firstVetoTeam === 'B' ? '1ST BAN' : '2ND BAN'}
            </span>
          </div>

          <input
            type="text"
            maxLength={28}
            value={teamBDraft}
            readOnly={!isHost}
            disabled={!isHost}
            aria-label="Team B 队名"
            onFocus={() => setTeamBFocused(true)}
            onChange={(e) => setTeamBDraft(e.target.value)}
            onBlur={() => handleTeamCommit('B')}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
            className="font-display w-full rounded-lg border border-transparent bg-transparent px-1 py-1 text-2xl font-bold uppercase text-white outline-none transition enabled:hover:border-white/10 enabled:focus:border-amber-400 enabled:focus:bg-[#0d0f15]"
          />

          <div className="flex items-center justify-between text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Star size={14} weight="fill" className="text-amber-400" />
              <span>{capB ? capB.name : '未指定队长 B'}</span>
            </span>
            {capB ? (
              <span className="font-mono-num font-bold text-amber-300">{capB.elo} ELO</span>
            ) : null}
          </div>
        </div>
      </div>
      )}
    </div>
  );
}
