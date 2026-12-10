import { useEffect } from 'react';
import { BootSkeleton } from './components/common/BootSkeleton';
import { ModalHost } from './components/layout/ModalHost';
import { ToastStack } from './components/layout/ToastStack';
import { TopBar } from './components/layout/TopBar';
import { DraftPage } from './features/draft/DraftPage';
import { LobbyPage } from './features/lobby/LobbyPage';
import { LoginPage } from './features/login/LoginPage';
import { SummaryPage } from './features/summary/SummaryPage';
import { VetoPage } from './features/veto/VetoPage';
import { useMatchStore } from './store/useMatchStore';

export function App() {
  const booting = useMatchStore((s) => s.booting);
  const serverState = useMatchStore((s) => s.serverState);
  const bootstrap = useMatchStore((s) => s.bootstrap);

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
    if (serverState.phase === 'summary') {
      return <SummaryPage />;
    }
    return <LobbyPage />;
  };

  return (
    <div className="app-canvas flex min-h-dvh flex-col">
      <TopBar />
      <main className="flex-1 pb-10">{renderBody()}</main>
      <ModalHost />
      <ToastStack />
    </div>
  );
}
