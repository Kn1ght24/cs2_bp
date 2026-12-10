import { canManageRoom } from '../../constants/game';
import { useMatchStore } from '../../store/useMatchStore';
import { MatchupBanner } from './MatchupBanner';
import { RosterGrid } from './RosterGrid';

export function LobbyPage() {
  const serverState = useMatchStore((s) => s.serverState);
  const userId = useMatchStore((s) => s.userId);
  const isAdmin = useMatchStore((s) => s.isAdmin);

  if (!serverState) return null;
  const isHost = canManageRoom(serverState, userId, isAdmin);

  return (
    <section className="mx-auto max-w-[1400px] px-4 py-5 sm:px-6 space-y-5">
      <MatchupBanner state={serverState} isHost={isHost} />
      <RosterGrid state={serverState} userId={userId} isHost={isHost} isAdmin={isAdmin} />
    </section>
  );
}
