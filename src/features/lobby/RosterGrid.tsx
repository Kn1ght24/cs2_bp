import {
  ArrowsLeftRight,
  CheckCircle,
  Clock,
  Crown,
  Eye,
  PencilSimple,
  Plus,
  ShareNetwork,
  ShieldCheck,
  Trash,
  UserMinus,
  UserPlus
} from '@phosphor-icons/react';
import { Avatar } from '../../components/common/Avatar';
import { EloBadge } from '../../components/common/EloBadge';
import { StatusDot } from '../../components/common/StatusDot';
import {
  MAX_SPECTATORS,
  getMaxPlayers,
  isDuelFormat,
  isMatchStarted
} from '../../constants/game';
import { copyToClipboard } from '../../services/export';
import { useMatchStore } from '../../store/useMatchStore';
import type { PublicRoomState } from '../../types/match';

interface RosterGridProps {
  state: PublicRoomState;
  userId: string | null;
  isHost: boolean;
  isAdmin?: boolean;
}

export function RosterGrid({ state, userId, isHost, isAdmin = false }: RosterGridProps) {
  const sendAction = useMatchStore((s) => s.sendAction);
  const openModal = useMatchStore((s) => s.openModal);
  const pushToast = useMatchStore((s) => s.pushToast);

  const maxPlayers = getMaxPlayers(state);
  const maxSpectators = state.maxSpectators || MAX_SPECTATORS;
  const isDuelMode = isDuelFormat(state);
  const matchStarted = isMatchStarted(state);
  const emptyPlayerCount = Math.max(0, maxPlayers - state.players.length);
  const emptySpecCount = Math.max(0, maxSpectators - state.spectators.length);
  const inviteUrl = `${window.location.origin}/?room=${encodeURIComponent(state.roomId)}`;

  const amIPlayer = Boolean(userId && state.players.some((p) => p.ownerUserId === userId));
  const amISpectator = Boolean(userId && state.spectators.some((s) => s.userId === userId));
  const canSwitchSeat = !matchStarted;

  const boundPlayers = state.players.filter((p) => Boolean(p.ownerUserId));
  const readyCount = boundPlayers.filter((p) => p.ready).length;

  const handleEmptyPlayerSlotClick = async () => {
    if (amISpectator && canSwitchSeat) {
      await sendAction('seat:switch', { target: 'player' });
      return;
    }
    if (isHost) {
      openModal({ kind: 'player', player: null });
      return;
    }
    const ok = await copyToClipboard(inviteUrl);
    pushToast(
      ok ? '已复制房间链接，发给好友补齐空位' : '复制失败，请手动复制',
      ok ? 'success' : 'error'
    );
  };

  return (
    <div className="space-y-5">
      {/* 10 Player Seats */}
      <div className="esports-panel rounded-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 bg-[#141720] px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5">
            <h3 className="font-display text-sm font-bold tracking-wide text-white">
              LOBBY PLAYERS // 参赛席位
            </h3>
            <span className="font-mono-num rounded-md border border-white/12 bg-white/5 px-2 py-0.5 text-xs font-bold text-slate-200">
              {state.players.length} / {maxPlayers}
            </span>
            {boundPlayers.length > 0 ? (
              <span
                className={`font-mono-num rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                  readyCount === boundPlayers.length
                    ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300'
                    : 'border-white/10 bg-white/4 text-slate-300'
                }`}
              >
                已准备 {readyCount}/{boundPlayers.length}
              </span>
            ) : null}
          </div>
          <div className="font-mono-num text-xs text-slate-400">
            在线 {state.onlineCount || 0} 人 · 观战席 {state.spectatorCount || 0}/{maxSpectators} 人
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 p-4 md:grid-cols-2">
          {state.players.map((player, idx) => {
            const isCapA = !isDuelMode && state.captains.A === player.id;
            const isCapB = !isDuelMode && state.captains.B === player.id;
            const isMe = Boolean(player.ownerUserId && player.ownerUserId === userId);
            const canEditThis = isHost || isMe;

            const cardTone = isCapA
              ? 'border-sky-400/40 bg-sky-500/[0.06]'
              : isCapB
              ? 'border-amber-400/40 bg-amber-500/[0.06]'
              : 'border-white/8 bg-[#0d0f15] hover:border-white/16';

            return (
              <div
                key={player.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition ${cardTone}`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="font-mono-num w-5 shrink-0 text-[11px] font-semibold text-slate-500">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <StatusDot
                    status={player.online ? 'online' : 'offline'}
                    title={
                      player.online
                        ? '玩家已联机在线'
                        : player.ownerUserId
                        ? '玩家离线'
                        : '预留槽位（待好友认领）'
                    }
                  />
                  <Avatar
                    name={player.name}
                    color={player.color}
                    avatarUrl={player.avatarUrl}
                    size="md"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-bold text-white">{player.name}</span>
                      {isMe ? (
                        <span className="font-mono-num rounded bg-[#ff5500]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#ff884d]">
                          YOU
                        </span>
                      ) : null}
                      {isCapA ? (
                        <span className="font-display inline-flex items-center gap-0.5 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                          <Crown size={10} weight="fill" />
                          <span>CAP A</span>
                        </span>
                      ) : null}
                      {isCapB ? (
                        <span className="font-display inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                          <Crown size={10} weight="fill" />
                          <span>CAP B</span>
                        </span>
                      ) : null}
                      {player.ownerUserId ? (
                        <span
                          className={`font-mono-num inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            player.ready
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-white/6 text-slate-400'
                          }`}
                        >
                          {player.ready ? (
                            <>
                              <CheckCircle size={10} weight="fill" />
                              <span>已就绪</span>
                            </>
                          ) : (
                            <>
                              <Clock size={10} weight="bold" />
                              <span>未准备</span>
                            </>
                          )}
                        </span>
                      ) : (
                        <span className="font-mono-num rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-slate-500">
                          待认领
                        </span>
                      )}
                    </div>
                    <div className="font-mono-num mt-0.5 text-[11px] text-slate-400">
                      {player.role}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <EloBadge elo={player.elo} />

                  {isMe && !matchStarted ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void sendAction('player:toggleReady')}
                        className={`font-mono-num inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-bold transition active:scale-[0.97] cursor-pointer ${
                          player.ready
                            ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                            : 'border-[#ff5500]/55 bg-[#ff5500]/18 text-[#ff884d] hover:bg-[#ff5500] hover:text-white'
                        }`}
                      >
                        <CheckCircle size={12} weight={player.ready ? 'fill' : 'bold'} />
                        <span>{player.ready ? '取消准备' : '准备'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={state.spectators.length >= maxSpectators}
                        title={
                          state.spectators.length >= maxSpectators
                            ? `观众席已满（${maxSpectators}/${maxSpectators}）`
                            : '让出当前参赛席并切去观战席'
                        }
                        onClick={() => void sendAction('seat:switch', { target: 'spectator' })}
                        className="inline-flex items-center gap-1 rounded-md border border-white/12 bg-white/5 px-2 py-1 text-[11px] font-semibold text-slate-300 transition hover:border-violet-400/50 hover:text-violet-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <Eye size={12} weight="bold" />
                        <span>去观战</span>
                      </button>
                    </>
                  ) : null}

                  {isHost && !isDuelMode ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void sendAction('captain:set', { slot: 'A', playerId: player.id })}
                        className={`font-display rounded-md border px-2 py-1 text-[11px] font-bold transition active:scale-[0.97] cursor-pointer ${
                          isCapA
                            ? 'border-sky-400 bg-sky-500 text-slate-950'
                            : 'border-white/12 bg-white/5 text-slate-300 hover:border-sky-400/50 hover:text-sky-300'
                        }`}
                      >
                        队A
                      </button>
                      <button
                        type="button"
                        onClick={() => void sendAction('captain:set', { slot: 'B', playerId: player.id })}
                        className={`font-display rounded-md border px-2 py-1 text-[11px] font-bold transition active:scale-[0.97] cursor-pointer ${
                          isCapB
                            ? 'border-amber-400 bg-amber-500 text-slate-950'
                            : 'border-white/12 bg-white/5 text-slate-300 hover:border-amber-400/50 hover:text-amber-300'
                        }`}
                      >
                        队B
                      </button>
                    </div>
                  ) : null}

                  {canEditThis ? (
                    <button
                      type="button"
                      title={isMe ? '编辑个人资料与 ELO' : '编辑玩家昵称与位置'}
                      aria-label={`编辑 ${player.name}`}
                      onClick={() => openModal({ kind: 'player', player })}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/10 bg-white/5 text-slate-300 transition hover:border-white/25 hover:bg-white/10 hover:text-white cursor-pointer"
                    >
                      <PencilSimple size={14} weight="bold" />
                    </button>
                  ) : null}

                  {isHost ? (
                    <button
                      type="button"
                      title="移除玩家"
                      aria-label={`移除 ${player.name}`}
                      onClick={() =>
                        openModal({
                          kind: 'confirm',
                          title: '移除玩家确认',
                          message: `确定要将「${player.name}」移出当前房间名单吗？如已开始选人或 BP，进度将被重置。`,
                          confirmLabel: '确认移除',
                          danger: true,
                          onConfirm: async () => {
                            await sendAction('player:remove', { playerId: player.id });
                          }
                        })
                      }
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-rose-500/30 bg-rose-500/10 text-rose-300 transition hover:border-rose-500/60 hover:bg-rose-500/25 hover:text-white cursor-pointer"
                    >
                      <Trash size={14} weight="bold" />
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}

          {Array.from({ length: emptyPlayerCount }).map((_, offset) => {
            const slotNum = state.players.length + offset + 1;
            const spectatorCanJoin = amISpectator && canSwitchSeat;
            return (
              <button
                key={`empty-${slotNum}`}
                type="button"
                onClick={() => void handleEmptyPlayerSlotClick()}
                className="flex items-center justify-between rounded-xl border border-dashed border-white/12 bg-white/[0.015] px-4 py-3 text-left transition hover:border-[#ff5500]/45 hover:bg-[#ff5500]/[0.05] cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono-num text-[11px] font-semibold text-slate-600">
                    {String(slotNum).padStart(2, '0')}
                  </span>
                  <span className="text-xs font-medium text-slate-400">
                    {spectatorCanJoin ? '点击切入此参赛席位' : '等待队员加入或房主录入...'}
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#ff7733]">
                  {spectatorCanJoin ? (
                    <>
                      <ArrowsLeftRight size={13} weight="bold" />
                      <span>坐入参赛</span>
                    </>
                  ) : isHost ? (
                    <>
                      <Plus size={13} weight="bold" />
                      <span>添加队员</span>
                    </>
                  ) : (
                    <>
                      <ShareNetwork size={13} weight="bold" />
                      <span>复制链接</span>
                    </>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Fixed 6 Spectator Seats */}
      <div className="esports-panel rounded-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 bg-[#141720] px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5">
            <Eye size={16} weight="bold" className="text-violet-300" />
            <h3 className="font-display text-sm font-bold tracking-wide text-white">
              SPECTATOR SEATS // 观众席位
            </h3>
            <span className="font-mono-num rounded-md border border-violet-400/30 bg-violet-500/12 px-2 py-0.5 text-xs font-bold text-violet-200">
              {state.spectators.length} / {maxSpectators}
            </span>
          </div>
          <div className="font-mono-num text-xs text-slate-400">
            {canSwitchSeat
              ? '开赛前可在参赛席与观众席之间自由切座'
              : '比赛已开始，席位已锁定'}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {state.spectators.map((sp, idx) => {
            const isMe = Boolean(userId && sp.userId === userId);
            const canJoinPlayer = isMe && canSwitchSeat && state.players.length < maxPlayers;
            return (
              <div
                key={sp.userId}
                className={`flex items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 transition ${
                  isMe
                    ? 'border-violet-400/50 bg-violet-500/10'
                    : 'border-white/10 bg-[#0d0f15]'
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span className="font-mono-num w-5 shrink-0 text-[11px] font-semibold text-violet-400">
                    S{idx + 1}
                  </span>
                  <StatusDot status={sp.online ? 'online' : 'offline'} />
                  <Avatar
                    name={sp.name}
                    color={sp.color}
                    avatarUrl={sp.avatarUrl}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-bold text-white">{sp.name}</span>
                      {isMe ? (
                        <span className="font-mono-num rounded bg-violet-500/25 px-1.5 py-0.2 text-[9px] font-bold text-violet-200">
                          YOU
                        </span>
                      ) : null}
                    </div>
                    <div className="font-mono-num mt-0.5 text-[10px] text-slate-400">
                      {sp.role || '观战席'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {typeof sp.elo === 'number' ? <EloBadge elo={sp.elo} compact /> : null}

                  {isMe && canSwitchSeat ? (
                    <button
                      type="button"
                      disabled={!canJoinPlayer}
                      title={
                        canJoinPlayer
                          ? '切换至参赛席位'
                          : `参赛席已满 ${maxPlayers} 人`
                      }
                      onClick={() => void sendAction('seat:switch', { target: 'player' })}
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-400/45 bg-emerald-500/15 px-2 py-1 text-[11px] font-bold text-emerald-200 transition hover:bg-emerald-500 hover:text-slate-950 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <UserPlus size={11} weight="bold" />
                      <span>加入参赛</span>
                    </button>
                  ) : null}

                  {isAdmin && canSwitchSeat && state.players.length < maxPlayers ? (
                    <button
                      type="button"
                      title={`将 ${sp.name} 调入参赛席`}
                      onClick={() => void sendAction('admin:moveToPlayer', { userId: sp.userId })}
                      className="rounded bg-emerald-500/20 p-1 text-emerald-300 hover:bg-emerald-500 hover:text-slate-950 cursor-pointer"
                    >
                      <UserPlus size={12} weight="bold" />
                    </button>
                  ) : null}

                  {isAdmin ? (
                    <button
                      type="button"
                      title={`将 ${sp.name} 踢出房间`}
                      onClick={() =>
                        void sendAction('admin:kickMember', {
                          targetType: 'spectator',
                          targetId: sp.userId,
                          ban: false
                        })
                      }
                      className="rounded bg-rose-500/20 p-1 text-rose-300 hover:bg-rose-500 hover:text-white cursor-pointer"
                    >
                      <UserMinus size={12} weight="bold" />
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}

          {Array.from({ length: emptySpecCount }).map((_, offset) => {
            const slotNum = state.spectators.length + offset + 1;
            const canClickToSpectate = amIPlayer && canSwitchSeat;

            if (canClickToSpectate) {
              return (
                <button
                  key={`spec-empty-${slotNum}`}
                  type="button"
                  onClick={() => void sendAction('seat:switch', { target: 'spectator' })}
                  className="flex items-center justify-between rounded-xl border border-dashed border-violet-400/25 bg-violet-500/[0.03] px-3.5 py-2.5 text-left transition hover:border-violet-400/60 hover:bg-violet-500/10 cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono-num text-[11px] font-semibold text-violet-400/70">
                      S{slotNum}
                    </span>
                    <span className="text-xs font-medium text-slate-300">点击切去观战席</span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-300">
                    <Eye size={12} weight="bold" />
                    <span>去观战</span>
                  </span>
                </button>
              );
            }

            return (
              <div
                key={`spec-empty-${slotNum}`}
                className="flex items-center justify-between rounded-xl border border-dashed border-white/10 bg-white/[0.015] px-3.5 py-2.5"
              >
                <div className="flex items-center gap-2.5">
                  <span className="font-mono-num text-[11px] font-semibold text-slate-600">
                    S{slotNum}
                  </span>
                  <span className="text-xs text-slate-500">空闲观众席位</span>
                </div>
                <span className="font-mono-num text-[10px] text-slate-600">OPEN</span>
              </div>
            );
          })}
        </div>

        {state.admins && state.admins.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-white/8 bg-[#0d0f15] px-4 py-3 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-semibold text-purple-300">
              <ShieldCheck size={14} weight="fill" />
              <span>超级裁判席（不占 {maxPlayers}+{maxSpectators} 名额）：</span>
            </span>
            {state.admins.map((adm) => (
              <span
                key={adm.userId}
                className="inline-flex items-center gap-1.5 rounded-md border border-purple-400/35 bg-purple-500/12 px-2.5 py-1 text-xs text-purple-100"
              >
                <StatusDot status={adm.online ? 'online' : 'offline'} />
                <span>{adm.name}</span>
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
