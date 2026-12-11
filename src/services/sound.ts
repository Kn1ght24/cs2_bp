export type SoundEffect =
  | 'readyPing'
  | 'coinFlip'
  | 'turnAlert'
  | 'tickUrgent'
  | 'banHammer'
  | 'pickConfirm';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    audioCtx = new Ctor();
  }
  return audioCtx;
}

export function unlockAudio(): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  } catch {
    // 忽略浏览器音频上下文限制
  }
}

function playTone(
  ctx: AudioContext,
  {
    freq,
    endFreq,
    startOffset = 0,
    duration = 0.12,
    gain = 0.08,
    type = 'sine'
  }: {
    freq: number;
    endFreq?: number;
    startOffset?: number;
    duration?: number;
    gain?: number;
    type?: OscillatorType;
  }
): void {
  const start = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), start + duration);
  }

  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(gain, start + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(amp);
  amp.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

export function playSound(effect: SoundEffect, muted = false): void {
  if (muted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    switch (effect) {
      case 'readyPing':
        playTone(ctx, { freq: 880, duration: 0.09, gain: 0.07, type: 'triangle' });
        playTone(ctx, { freq: 1175, startOffset: 0.09, duration: 0.15, gain: 0.08, type: 'triangle' });
        break;
      case 'coinFlip':
        playTone(ctx, { freq: 523, duration: 0.07, gain: 0.06, type: 'sine' });
        playTone(ctx, { freq: 784, startOffset: 0.08, duration: 0.07, gain: 0.06, type: 'sine' });
        playTone(ctx, { freq: 1046, startOffset: 0.16, duration: 0.16, gain: 0.08, type: 'triangle' });
        break;
      case 'turnAlert':
        playTone(ctx, { freq: 660, duration: 0.1, gain: 0.08, type: 'triangle' });
        playTone(ctx, { freq: 988, startOffset: 0.11, duration: 0.18, gain: 0.09, type: 'triangle' });
        break;
      case 'tickUrgent':
        playTone(ctx, { freq: 1046, duration: 0.055, gain: 0.05, type: 'sine' });
        break;
      case 'banHammer':
        playTone(ctx, { freq: 260, endFreq: 120, duration: 0.18, gain: 0.09, type: 'triangle' });
        break;
      case 'pickConfirm':
        playTone(ctx, { freq: 587, duration: 0.08, gain: 0.06, type: 'sine' });
        playTone(ctx, { freq: 880, startOffset: 0.06, duration: 0.14, gain: 0.08, type: 'triangle' });
        break;
    }
  } catch {
    // 忽略音频播放异常，不影响核心流程
  }
}
