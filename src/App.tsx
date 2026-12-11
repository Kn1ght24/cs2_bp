import { useEffect } from 'react';
import { Lock, Megaphone, Play, Snowflake } from '@phosphor-icons/react';
import { BootSkeleton } from './components/common/BootSkeleton';
import { ModalHost } from './components/layout/ModalHost';
import { ToastStack } from './components/layout/ToastStack';
import { TopBar } from './components/layout/TopBar';
import { AdminDrawer } from './features/admin/AdminDrawer';
import { DraftPage } from './features/draft/DraftPage';
import { DuelPage } from './features/duel/DuelPage';
import { LobbyPage } from './features/lobby/LobbyPage';
import { LoginPage } from './features/login/LoginPage';
import { SummaryPage } from './features/summary/SummaryPage';
import { VetoPage } from './features/veto/VetoPage';
import { useMatchNotifier } from './hooks/useMatchNotifier';
import { useMatchStore } from './store/useMatchStore';

export function App() {
  useMatchNotifier();
  const booting = useMatchStore((s) => s.booting);
  const serverState = useMatchStore((s) => s.serverState);
  const isAdmin = useMatchStore((s) => s.isAdmin);
  const bootstrap = useMatchStore((s) => s.bootstrap);
  const sendAction = useMatchStore((s) => s.sendAction);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const renderBody = () => {
    if (booting) {
      return <BootSkeleton />;
    }
    if (!serverState) {
      return <LoginPage />;
    }
    if (serverState.phase === 'lobby') {
      return <LobbyPage />;
    }
    if (serverState.phase === 'draft') {
      return <DraftPage />;
    }
    if (serverState.phase === 'veto') {
      return <VetoPage />;
    }
    if (serverState.phase === 'duel') {
      return <DuelPage />;
    }
    if (serverState.phase === 'summary') {
      return <SummaryPage />;
    }
    return <LobbyPage />;
  };

  return (
    <div className="app-canvas flex min-h-dvh flex-col">
      <TopBar />

      {serverState &&
      (serverState.adminControl.frozen ||
        serverState.adminControl.refereeBanner ||
        serverState.adminControl.roomLocked) ? (
        <div className="mx-auto w-full max-w-[1400px] px-4 pt-3 sm:px-6 space-y-2">
          {serverState.adminControl.frozen ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/50 bg-rose-500/15 px-4 py-2.5 text-xs font-semibold text-rose-100">
              <div className="flex items-center gap-2">
                <Snowflake size={16} weight="fill" className="shrink-0 text-rose-300 animate-pulse" />
                <span>
                  裁判已冻结比赛流程（选人、地图 BP 与单挑报分已暂停）
                  {serverState.adminControl.frozenReason
                    ? ` · 原因：${serverState.adminControl.frozenReason}`
                    : ''}
                </span>
              </div>
              {isAdmin ? (
                <button
                  type="button"
                  onClick={() => void sendAction('admin:toggleFreeze', { frozen: false })}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                >
                  <Play size={12} weight="fill" />
                  <span>解除冻结</span>
                </button>
              ) : null}
            </div>
          ) : null}

          {serverState.adminControl.refereeBanner ? (
            <div className="flex items-center gap-2 rounded-xl border border-amber-400/45 bg-amber-500/14 px-4 py-2.5 text-xs font-semibold text-amber-100">
              <Megaphone size={16} weight="fill" className="shrink-0 text-amber-300" />
              <span>裁判公告：{serverState.adminControl.refereeBanner}</span>
            </div>
          ) : null}

          {serverState.adminControl.roomLocked && isAdmin ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-purple-400/35 bg-purple-500/10 px-4 py-2 text-[11px] font-medium text-purple-200">
              <span className="inline-flex items-center gap-1.5">
                <Lock size={13} weight="fill" className="text-purple-300" />
                当前房间已开启准入锁：陌生人无法凭密码进入，需管理员解锁或通过定向直通邀请加入
              </span>
              <button
                type="button"
                onClick={() => void sendAction('admin:toggleRoomLock', { locked: false })}
                className="rounded border border-purple-400/45 bg-purple-500/20 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-purple-500/35 cursor-pointer"
              >
                快速解锁
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <main className="flex-1 pb-10">{renderBody()}</main>
      <AdminDrawer />
      <ModalHost />
      <ToastStack />
    </div>
  );
}
