import { useEffect, useRef } from 'react';
import {
  getDraftTurnTeam,
  getPlayer,
  getVetoSteps,
  getVetoTeam
} from '../constants/game';
import { playSound, unlockAudio } from '../services/sound';
import { useMatchStore } from '../store/useMatchStore';
import type { PublicRoomState, TeamKey } from '../types/match';

const DEFAULT_TITLE = 'CS2 INHOUSE HUB // 5EPL Draft & BO3/BO5 Veto';

function isCaptainOfTeam(state: PublicRoomState, userId: string | null, team: TeamKey): boolean {
  if (!userId) return false;
  const capId = state.captains[team];
  const cap = capId ? getPlayer(state, capId) : null;
  return Boolean(cap && cap.ownerUserId === userId);
}

export function useMatchNotifier(): void {
  const serverState = useMatchStore((s) => s.serverState);
  const userId = useMatchStore((s) => s.userId);
  const timerSec = useMatchStore((s) => s.timerSec);
  const timerRunning = useMatchStore((s) => s.timerRunning);
  const vetoTimerSec = useMatchStore((s) => s.vetoTimerSec);
  const vetoTimerRunning = useMatchStore((s) => s.vetoTimerRunning);
  const soundMuted = useMatchStore((s) => s.soundMuted);

  const prevSnapshotRef = useRef<{
    roomId: string;
    coinFlippedAt: number;
    readyCheckAt: number;
    bansLen: number;
    picksLen: number;
    draftLen: number;
    myTurnKey: string;
  } | null>(null);

  const prevTickRef = useRef<{ scope: string; sec: number } | null>(null);

  useEffect(() => {
    const handleUnlock = () => unlockAudio();
    window.addEventListener('pointerdown', handleUnlock, { passive: true });
    window.addEventListener('keydown', handleUnlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
    };
  }, []);

  let myTurnKey = '';
  let alertTitle = '';

  if (serverState && userId) {
    const myPlayer = serverState.players.find((p) => p.ownerUserId === userId) || null;
    const frozen = Boolean(serverState.adminControl?.frozen);

    if (
      serverState.phase === 'draft' &&
      serverState.draft.started &&
      !serverState.draft.completed &&
      !frozen
    ) {
      const turnTeam = getDraftTurnTeam(serverState, serverState.draft.stepIndex);
      if (turnTeam && isCaptainOfTeam(serverState, userId, turnTeam)) {
        myTurnKey = `draft:${serverState.draft.stepIndex}:${turnTeam}`;
        alertTitle = '【轮到你选人！】CS2 INHOUSE HUB';
      }
    } else if (
      serverState.phase === 'veto' &&
      serverState.veto.started &&
      !serverState.veto.completed &&
      !frozen
    ) {
      if (serverState.veto.awaitingSide) {
        if (isCaptainOfTeam(serverState, userId, serverState.veto.awaitingSide.sidePicker)) {
          myTurnKey = `side:${serverState.veto.awaitingSide.mapNum}:${serverState.veto.awaitingSide.sidePicker}`;
          alertTitle = '【轮到你选边！】CS2 INHOUSE HUB';
        }
      } else {
        const steps = getVetoSteps(serverState);
        const currStep = steps[serverState.veto.stepIndex];
        if (currStep) {
          const activeTeam = getVetoTeam(serverState, currStep.team);
          if (isCaptainOfTeam(serverState, userId, activeTeam)) {
            myTurnKey = `veto:${serverState.veto.stepIndex}:${activeTeam}`;
            alertTitle = '【轮到你 BP！】CS2 INHOUSE HUB';
          }
        }
      }
    } else if (
      serverState.phase === 'lobby' &&
      !serverState.draft.started &&
      (serverState.room.readyCheckAt || 0) > 0 &&
      myPlayer &&
      !myPlayer.ready
    ) {
      alertTitle = '【请点击准备！】CS2 INHOUSE HUB';
    }
  }

  useEffect(() => {
    if (!serverState) {
      prevSnapshotRef.current = null;
      return;
    }

    const nextSnapshot = {
      roomId: serverState.roomId,
      coinFlippedAt: serverState.room.coinFlippedAt || 0,
      readyCheckAt: serverState.room.readyCheckAt || 0,
      bansLen: serverState.veto.bans.length,
      picksLen: serverState.veto.picks.length,
      draftLen: serverState.draft.history.length,
      myTurnKey
    };

    const prev = prevSnapshotRef.current;
    prevSnapshotRef.current = nextSnapshot;

    if (!prev || prev.roomId !== nextSnapshot.roomId) {
      return;
    }

    if (nextSnapshot.coinFlippedAt > prev.coinFlippedAt) {
      playSound('coinFlip', soundMuted);
    }
    if (nextSnapshot.readyCheckAt > prev.readyCheckAt) {
      playSound('readyPing', soundMuted);
    }
    if (nextSnapshot.bansLen > prev.bansLen) {
      playSound('banHammer', soundMuted);
    } else if (
      nextSnapshot.picksLen > prev.picksLen ||
      nextSnapshot.draftLen > prev.draftLen
    ) {
      playSound('pickConfirm', soundMuted);
    }

    if (nextSnapshot.myTurnKey && nextSnapshot.myTurnKey !== prev.myTurnKey) {
      playSound('turnAlert', soundMuted);
    }
  }, [serverState, myTurnKey, soundMuted]);

  useEffect(() => {
    if (!serverState) {
      prevTickRef.current = null;
      return;
    }

    const activeScope =
      serverState.phase === 'draft' && timerRunning
        ? 'draft'
        : serverState.phase === 'veto' && vetoTimerRunning
        ? 'veto'
        : '';
    const activeSec = activeScope === 'draft' ? timerSec : activeScope === 'veto' ? vetoTimerSec : 0;

    if (!activeScope) {
      prevTickRef.current = null;
      return;
    }

    const prev = prevTickRef.current;
    prevTickRef.current = { scope: activeScope, sec: activeSec };
    if (
      prev &&
      prev.scope === activeScope &&
      activeSec < prev.sec &&
      activeSec >= 1 &&
      activeSec <= 5
    ) {
      playSound('tickUrgent', soundMuted);
    }
  }, [serverState, timerSec, timerRunning, vetoTimerSec, vetoTimerRunning, soundMuted]);

  useEffect(() => {
    if (!alertTitle) {
      document.title = DEFAULT_TITLE;
      return;
    }

    let showAlert = true;
    document.title = alertTitle;
    const timer = window.setInterval(() => {
      showAlert = !showAlert;
      document.title = showAlert ? alertTitle : DEFAULT_TITLE;
    }, 1000);

    return () => {
      window.clearInterval(timer);
      document.title = DEFAULT_TITLE;
    };
  }, [alertTitle]);
}
