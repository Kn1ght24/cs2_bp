import {
  calcAvgElo,
  canActAsTeam,
  canManageRoom,
  getDraftPool,
  getDraftTurnTeam
} from '../../constants/game';
import { useMatchStore } from '../../store/useMatchStore';
import { DraftHeader } from './DraftHeader';
import { PlayerPoolPanel } from './PlayerPoolPanel';
import { TeamRosterPanel } from './TeamRosterPanel';

export function DraftPage() {
  const serverState = useMatchStore((s) => s.serverState);
  const userId = useMatchStore((s) => s.userId);
  const isAdmin = useMatchStore((s) => s.isAdmin);

  if (!serverState) return null;

  const isHost = canManageRoom(serverState, userId, isAdmin);
  const turnTeam = serverState.draft.completed
    ? null
    : getDraftTurnTeam(serverState, serverState.draft.stepIndex);
  const pool = getDraftPool(serverState);
  const avgA = calcAvgElo(serverState, serverState.draft.teamA);
  const avgB = calcAvgElo(serverState, serverState.draft.teamB);
  const canPick = Boolean(turnTeam && canActAsTeam(serverState, userId, turnTeam, isAdmin));

  return (
    <section className="mx-auto max-w-[1400px] px-4 py-5 sm:px-6 space-y-5">
      <DraftHeader state={serverState} isHost={isHost} isAdmin={isAdmin} />

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <TeamRosterPanel
            state={serverState}
            teamKey="A"
            playerIds={serverState.draft.teamA}
            avgElo={avgA}
            isTurn={turnTeam === 'A'}
          />
        </div>

        <div className="lg:col-span-4">
          <PlayerPoolPanel
            pool={pool}
            turnTeam={turnTeam}
            canPick={canPick}
            isHost={isHost}
            avgA={avgA}
            avgB={avgB}
          />
        </div>

        <div className="lg:col-span-4">
          <TeamRosterPanel
            state={serverState}
            teamKey="B"
            playerIds={serverState.draft.teamB}
            avgElo={avgB}
            isTurn={turnTeam === 'B'}
          />
        </div>
      </div>
    </section>
  );
}
