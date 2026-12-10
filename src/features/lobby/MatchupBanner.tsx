import { useEffect, useState } from 'react';
import {
  ArrowsLeftRight,
  Coins,
  Copy,
  MapTrifold,
  Play,
  ShareNetwork,
  Star,
  UploadSimple,
  UserPlus,
  Users
} from '@phosphor-icons/react';
import { getPlayer } from '../../constants/game';
import { copyToClipboard } from '../../services/export';
import { useMatchStore } from '../../store/useMatchStore';
import type { PublicRoomState } from '../../types/match';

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
  const ready = Boolean(
    state.players.length === 10 && capA && capB && capA.id !== capB.id
  );
  const inviteUrl = `${window.location.origin}/?room=${encodeURIComponent(state.roomId)}`;

  const handleCopyInviteLink = async () => {
    const ok = await copyToClipboard(inviteUrl);
    pushToast(
      ok ? '已复制房间直达链接（不含密码）' : '复制失败，请手动复制',
      ok ? 'success' : 'error'
    );
  };

  const handleCopyGroupInvite = async () => {
    const text = `CS2 内战房间已开启\n点击加入：${inviteUrl}\n房间号：${state.roomId}\n密码：${enteredPasswordCache}`;
    const ok = await copyToClipboard(text);
    pushToast(
      ok ? '已复制群邀请文案（含链接与密码）' : '复制失败，请手动复制',
      ok ? 'success' : 'error'
    );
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
                onClick={() => openModal({ kind: 'mapPool' })}
                className="font-mono-num inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-white/10 active:scale-[0.98] cursor-pointer"
              >
                <MapTrifold size={13} weight="bold" />
                <span>地图池 ({state.activeMapIds.length}/7)</span>
              </button>

              <button
                type="button"
                onClick={() => openModal({ kind: 'bulkImport' })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-white/10 active:scale-[0.98] cursor-pointer"
              >
                <UploadSimple size={13} weight="bold" />
                <span>批量导入</span>
              </button>

              {state.players.length < 10 ? (
                <button
                  type="button"
                  onClick={() => void sendAction('player:fillDemo')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-white/10 active:scale-[0.98] cursor-pointer"
                >
                  <Users size={13} weight="bold" />
                  <span>补满 10 人</span>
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

      {/* VS Grid */}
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
            onClick={() => void sendAction('draft:start')}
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
                  ? '开启 5EPL 队长选人'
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
    </div>
  );
}
