import { Pause, Play } from '@phosphor-icons/react';
import { useMatchStore } from '../../store/useMatchStore';

interface VetoTimerProps {
  isHost: boolean;
}

export function VetoTimer({ isHost }: VetoTimerProps) {
  const timerSec = useMatchStore((s) => s.vetoTimerSec);
  const timerRunning = useMatchStore((s) => s.vetoTimerRunning);
  const sendAction = useMatchStore((s) => s.sendAction);

  const clamped = Math.max(0, Math.min(120, timerSec));
  const maxVal = Math.max(30, clamped);
  const isDanger = clamped <= 10;

  return (
    <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-[#0d0f15] px-3.5 py-2">
      <div className="min-w-[82px]">
        <div
          id="veto-timer-value"
          className={`font-mono-num text-xl font-bold leading-none ${
            isDanger ? 'text-rose-400 animate-pulse' : 'text-white'
          }`}
        >
          {String(Math.floor(clamped / 60)).padStart(2, '0')}:{String(clamped % 60).padStart(2, '0')}
        </div>
        <progress
          max={maxVal}
          value={clamped}
          aria-label="地图 BP 倒计时"
          className={`timer-progress mt-1.5 block ${isDanger ? 'timer-progress-danger' : ''}`}
        />
      </div>

      {isHost ? (
        <button
          type="button"
          onClick={() => void sendAction('veto:timerToggle')}
          className={`font-mono-num inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition active:scale-[0.97] cursor-pointer ${
            timerRunning
              ? 'border-amber-400/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
              : 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
          }`}
        >
          {timerRunning ? <Pause size={12} weight="fill" /> : <Play size={12} weight="fill" />}
          <span>{timerRunning ? 'PAUSE' : 'START'}</span>
        </button>
      ) : null}
    </div>
  );
}
