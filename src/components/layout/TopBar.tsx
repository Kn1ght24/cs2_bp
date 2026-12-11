import {
  Check,
  ClipboardText,
  Crosshair,
  GlobeHemisphereWest,
  Key,
  SignOut,
  SlidersHorizontal,
  SpeakerHigh,
  SpeakerSlash,
  WifiSlash
} from '@phosphor-icons/react';
import { canManageRoom, getSeriesFormat, isDuelFormat } from '../../constants/game';
import { useMatchStore } from '../../store/useMatchStore';
import type { NavPhase, UserRole } from '../../types/match';
import { Avatar } from '../common/Avatar';
import { StatusDot } from '../common/StatusDot';

const NAV_TABS: Array<{ id: NavPhase; code: string; label: string }> = [
  { id: 'login', code: '01', label: '进入房间' },
  { id: 'lobby', code: '02', label: '房间大厅' },
  { id: 'draft', code: '03', label: '5EPL 选人' },
  { id: 'veto', code: '04', label: 'BO5 BP' },
  { id: 'summary', code: '05', label: '对阵总览' }
];

const ROLE_META: Record<UserRole, { label: string; badgeClass: string }> = {
  admin: {
    label: 'ADMIN / 裁判',
    badgeClass: 'admin-badge-glow border-purple-400/60 bg-purple-500/20 text-purple-200'
  },
  host: {
    label: '房主 / 裁判',
    badgeClass: 'border-[#ff5500]/45 bg-[#ff5500]/14 text-[#ff884d]'
  },
  captainA: {
    label: '队长 A',
    badgeClass: 'border-sky-400/45 bg-sky-400/12 text-sky-300'
  },
  captainB: {
    label: '队长 B',
    badgeClass: 'border-amber-400/45 bg-amber-400/12 text-amber-300'
  },
  player: {
    label: '房间队员',
    badgeClass: 'border-white/15 bg-white/6 text-slate-200'
  },
  spectator: {
    label: '观战席',
    badgeClass: 'border-white/10 bg-white/4 text-slate-400'
  }
};

export function TopBar() {
  const serverState = useMatchStore((s) => s.serverState);
  const userId = useMatchStore((s) => s.userId);
  const role = useMatchStore((s) => s.role);
  const isAdmin = useMatchStore((s) => s.isAdmin);
  const adminEnabled = useMatchStore((s) => s.adminEnabled);
  const adminDrawerOpen = useMatchStore((s) => s.adminDrawerOpen);
  const connected = useMatchStore((s) => s.connected);
  const reconnecting = useMatchStore((s) => s.reconnecting);
  const soundMuted = useMatchStore((s) => s.soundMuted);
  const toggleSoundMuted = useMatchStore((s) => s.toggleSoundMuted);
  const sendAction = useMatchStore((s) => s.sendAction);
  const exitRoom = useMatchStore((s) => s.exitRoom);
  const openModal = useMatchStore((s) => s.openModal);
  const setAdminDrawerOpen = useMatchStore((s) => s.setAdminDrawerOpen);

  const currentPhase: NavPhase = serverState ? serverState.phase : 'login';
  const isHost = canManageRoom(serverState, userId, isAdmin);
  const seriesFormat = getSeriesFormat(serverState);
  const isDuelMode = isDuelFormat(serverState);
  const rm = role ? ROLE_META[role] : ROLE_META.spectator;

  const navTabs: Array<{ id: NavPhase; code: string; label: string }> = isDuelMode
    ? [
        { id: 'login', code: '01', label: '进入房间' },
        { id: 'lobby', code: '02', label: '单挑大厅' },
        { id: 'duel', code: '03', label: '三舞台排位' },
        { id: 'summary', code: '04', label: '赛果总览' }
      ]
    : NAV_TABS;

  const myPlayer = serverState?.players.find((p) => p.ownerUserId === userId) || null;
  const myAdmin = serverState?.admins?.find((a) => a.userId === userId) || null;
  const mySpectator = serverState?.spectators.find((s) => s.userId === userId) || null;
  const displayName = myPlayer?.name || myAdmin?.name || mySpectator?.name || 'SPECTATOR';
  const displayColor = myPlayer?.color || myAdmin?.color || mySpectator?.color;
  const displayAvatar = myPlayer?.avatarUrl || myAdmin?.avatarUrl || mySpectator?.avatarUrl;

  return (
    <header className="sticky top-0 z-40 border-b border-white/8 bg-[#0b0c10]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1400px] items-center justify-between gap-3 px-3 sm:px-6">
        {/* Brand */}
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#ff5500] text-white shadow-[0_0_18px_rgba(255,85,0,0.35)]">
            <Crosshair size={20} weight="bold" />
          </div>
          <div className="hidden sm:block leading-tight">
            <div className="font-display text-sm font-bold tracking-wider text-white">
              CS2 INHOUSE
            </div>
            <div className="font-mono-num text-[10px] tracking-widest text-slate-400">
              5EPL · BO3/BO5 · 1V1 SOLO
            </div>
          </div>
        </div>

        {/* Phase Stepper */}
        <nav
          className="no-scrollbar flex items-stretch self-stretch overflow-x-auto"
          aria-label="赛事阶段导航"
        >
          {navTabs.map((tab) => {
            const tabLabel =
              tab.id === 'veto'
                ? serverState
                  ? `${seriesFormat} BP`
                  : '地图 BP'
                : tab.label;
            const active = tab.id === currentPhase;
            const done =
              (tab.id === 'login' && Boolean(serverState)) ||
              (tab.id === 'draft' && Boolean(serverState?.draft.completed)) ||
              (tab.id === 'veto' && Boolean(serverState?.veto.completed)) ||
              (tab.id === 'duel' && Boolean(serverState?.duel?.completed));
            const clickable = Boolean(serverState && tab.id !== 'login' && isHost);

            return (
              <button
                key={tab.id}
                type="button"
                disabled={!clickable && !active}
                title={
                  !serverState
                    ? '请先进入房间'
                    : isHost
                    ? `切换到${tabLabel}`
                    : '由房主控制阶段推进'
                }
                onClick={() => {
                  if (clickable) {
                    void sendAction('phase:set', { phase: tab.id });
                  }
                }}
                className={`relative inline-flex items-center gap-1.5 whitespace-nowrap px-2 sm:px-3.5 text-xs font-semibold transition border-b-2 ${
                  active
                    ? 'border-[#ff5500] bg-[#ff5500]/8 text-white'
                    : done
                    ? 'border-transparent text-slate-300 hover:bg-white/5 hover:text-white'
                    : 'border-transparent text-slate-500'
                } ${clickable ? 'cursor-pointer' : 'disabled:opacity-60 disabled:cursor-default'}`}
              >
                <span
                  className={`font-mono-num text-[10px] ${
                    active
                      ? 'text-[#ff7733]'
                      : done
                      ? 'text-emerald-400'
                      : 'text-slate-600'
                  }`}
                >
                  {done && !active ? <Check size={12} weight="bold" /> : tab.code}
                </span>
                <span className={active ? 'inline' : 'hidden sm:inline'}>{tabLabel}</span>
              </button>
            );
          })}
        </nav>

        {/* User / Status Area */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleSoundMuted}
            title={soundMuted ? '已静音（点击开启提示音效）' : '提示音效已开启（点击静音）'}
            aria-label={soundMuted ? '开启提示音效' : '静音提示音效'}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition cursor-pointer ${
              soundMuted
                ? 'border-white/10 bg-white/4 text-slate-500 hover:border-white/25 hover:text-slate-300'
                : 'border-[#ff5500]/35 bg-[#ff5500]/12 text-[#ff884d] hover:bg-[#ff5500]/22'
            }`}
          >
            {soundMuted ? <SpeakerSlash size={15} weight="bold" /> : <SpeakerHigh size={15} weight="bold" />}
          </button>

          {!serverState ? (
            isAdmin ? (
              <button
                type="button"
                onClick={() => openModal({ kind: 'globalRooms' })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/50 bg-purple-500/18 px-2.5 py-1.5 text-[11px] font-bold text-purple-200 transition hover:bg-purple-500/30 cursor-pointer"
              >
                <GlobeHemisphereWest size={14} weight="bold" />
                <span>全局控制台</span>
              </button>
            ) : (
              <span className="font-mono-num rounded-lg border border-white/10 bg-white/4 px-2.5 py-1 text-[11px] font-medium text-slate-400">
                STANDBY
              </span>
            )
          ) : (
            <>
              <div
                className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#12141b] px-2.5 py-1.5 text-[11px] font-medium text-slate-200"
                title="当前房间实时联机状态"
              >
                <StatusDot
                  status={connected ? 'online' : reconnecting ? 'reconnecting' : 'offline'}
                />
                <span className="font-mono-num">
                  {connected ? `LIVE · ${serverState.onlineCount || 1}` : '重连中'}
                </span>
              </div>

              <span
                className={`font-display rounded-lg border px-2.5 py-1 text-[11px] font-bold tracking-wide ${rm.badgeClass}`}
              >
                {rm.label}
              </span>

              {serverState.auditLog.length > 0 ? (
                <button
                  type="button"
                  onClick={() => openModal({ kind: 'auditLog' })}
                  title="查看本房裁判审计日志"
                  aria-label="查看裁判审计日志"
                  className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/5 px-2 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-white/25 hover:text-white cursor-pointer"
                >
                  <ClipboardText size={14} weight="bold" />
                  <span className="font-mono-num hidden lg:inline">
                    {serverState.auditLog.length}
                  </span>
                </button>
              ) : null}

              {isAdmin ? (
                <button
                  type="button"
                  onClick={() => setAdminDrawerOpen(!adminDrawerOpen)}
                  className="admin-badge-glow inline-flex items-center gap-1.5 rounded-lg border border-purple-400/60 bg-purple-600/25 px-2.5 py-1.5 text-xs font-bold text-purple-100 transition hover:bg-purple-600/45 active:scale-[0.98] cursor-pointer"
                >
                  <SlidersHorizontal size={14} weight="bold" />
                  <span>裁判台</span>
                </button>
              ) : adminEnabled ? (
                <button
                  type="button"
                  onClick={() => openModal({ kind: 'adminAuth' })}
                  title="管理员密钥提权"
                  aria-label="管理员密钥提权"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-white/5 text-slate-400 transition hover:border-purple-400/50 hover:bg-purple-500/15 hover:text-purple-200 cursor-pointer"
                >
                  <Key size={14} weight="bold" />
                </button>
              ) : null}

              <div className="hidden sm:flex items-center gap-2 rounded-lg border border-white/10 bg-[#12141b] py-1 pl-1.5 pr-2.5">
                <Avatar
                  name={displayName}
                  color={displayColor}
                  avatarUrl={displayAvatar}
                  size="sm"
                />
                <div className="leading-tight">
                  <div className="max-w-[100px] truncate text-xs font-semibold text-white">
                    {displayName}
                  </div>
                  <div className="font-mono-num text-[10px] text-slate-400">
                    #{serverState.roomId}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void exitRoom()}
                title="退出当前房间"
                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-300 transition hover:border-rose-500/60 hover:bg-rose-500/20 hover:text-white active:scale-[0.98] cursor-pointer"
              >
                <SignOut size={14} weight="bold" />
                <span className="hidden sm:inline">退出</span>
              </button>
            </>
          )}
        </div>
      </div>

      {serverState && reconnecting ? (
        <div className="border-t border-amber-500/25 bg-amber-500/10 px-4 py-1.5 text-center text-xs font-medium text-amber-200">
          <span className="inline-flex items-center gap-1.5">
            <WifiSlash size={14} weight="bold" />
            正在尝试重新连接房间服务器，重连成功后将自动同步最新赛事状态...
          </span>
        </div>
      ) : null}
    </header>
  );
}
