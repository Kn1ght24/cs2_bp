import { useMatchStore } from '../../store/useMatchStore';
import { MatchupBanner } from './MatchupBanner';
import { RosterGrid } from './RosterGrid';

export function LobbyPage() {
  const serverState = useMatchStore((s) => s.serverState);
  const userId = useMatchStore((s) => s.userId);

  if (!serverState) return null;
  const isHost = Boolean(userId && serverState.hostUserId === userId);

  return (
    <section className="mx-auto max-w-[1400px] px-4 py-5 sm:px-6 space-y-5">
      <MatchupBanner state={serverState} isHost={isHost} />
      <RosterGrid state={serverState} userId={userId} isHost={isHost} />
    </section>
  );
}
