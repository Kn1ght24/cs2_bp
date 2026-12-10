import { BO5_VETO_STEPS, canActAsTeam, getVetoTeam } from '../../constants/game';
import { useMatchStore } from '../../store/useMatchStore';
import { PickemPanel } from '../summary/PickemPanel';
import { MapPillarCard } from './MapPillarCard';
import { SidePickBanner } from './SidePickBanner';
import { VetoHeader } from './VetoHeader';

export function VetoPage() {
  const serverState = useMatchStore((s) => s.serverState);
  const userId = useMatchStore((s) => s.userId);

  if (!serverState) return null;

  const isHost = Boolean(userId && serverState.hostUserId === userId);
  const currStep = BO5_VETO_STEPS[serverState.veto.stepIndex] || null;
  const activeTeam = currStep ? getVetoTeam(serverState, currStep.team) : null;
  const canActCurr = Boolean(activeTeam && canActAsTeam(serverState, userId, activeTeam));

  return (
    <section className="mx-auto max-w-[1400px] px-4 py-5 sm:px-6 space-y-5">
      <VetoHeader state={serverState} isHost={isHost} activeTeam={activeTeam} />
      <SidePickBanner state={serverState} userId={userId} />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
        {serverState.activeMapIds.map((mapId) => (
          <MapPillarCard
            key={mapId}
            state={serverState}
            mapId={mapId}
            activeTeam={activeTeam}
            canActCurr={canActCurr}
            isHost={isHost}
          />
        ))}
      </div>

      {serverState.draft.completed ? (
        <PickemPanel state={serverState} userId={userId} compact />
      ) : null}
    </section>
  );
}
