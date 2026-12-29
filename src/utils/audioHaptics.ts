export type HapticPattern = 'tap' | 'lock' | 'save' | 'clear' | 'error';
export type SoundEffect = 'click' | 'lock' | 'save' | 'clear' | 'error';

export interface FeedbackOptions {
  soundEnabled?: boolean;
  hapticEnabled?: boolean;
}

const HAPTIC_PATTERNS: Record<HapticPattern, number | number[]> = {
  tap: 10,
  lock: [18, 30, 24],
  save: [20, 35, 35],
  clear: 16,
  error: [30, 40, 30],
};

let sharedAudioContext: AudioContext | null = null;

interface WindowWithAudio {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

/**
 * Checks whether the Vibration API is available in the current environment.
 */
export function isHapticsSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

/**
 * Checks whether Web Audio playback is available in the current environment.
 */
export function isAudioSupported(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const win = window as unknown as WindowWithAudio;
  return typeof (win.AudioContext ?? win.webkitAudioContext) === 'function';
}

function getAudioContext(): AudioContext | null {
  if (!isAudioSupported()) {
    return null;
  }

  try {
    let ctx = sharedAudioContext;
    if (!ctx || ctx.state === 'closed') {
      const win = window as unknown as WindowWithAudio;
      const AudioCtor = win.AudioContext ?? win.webkitAudioContext;
      if (!AudioCtor) {
        return null;
      }
      ctx = new AudioCtor();
      sharedAudioContext = ctx;
    }

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => undefined);
    }

    return ctx;
  } catch {
    return null;
  }
}

/**
 * Triggers a safe device vibration if supported and enabled.
 */
export function triggerHaptic(
  pattern: HapticPattern | number | number[] = 'tap',
  enabled = true
): boolean {
  if (!enabled || !isHapticsSupported()) {
    return false;
  }

  const resolved =
    typeof pattern === 'string' ? HAPTIC_PATTERNS[pattern] : pattern;

  try {
    return navigator.vibrate(resolved);
  } catch {
    return false;
  }
}

function scheduleTone(
  ctx: AudioContext,
  options: {
    type: OscillatorType;
    startFreq: number;
    endFreq?: number;
    startTime: number;
    duration: number;
    gain: number;
  }
): void {
  const { type, startFreq, endFreq, startTime, duration, gain } = options;
  const oscillator = ctx.createOscillator();
  const gainNode = ctx.createGain();

  oscillator.type = type;
  oscillator.frequency.setValueAtTime(startFreq, startTime);
  if (endFreq !== undefined && endFreq !== startFreq) {
    oscillator.frequency.exponentialRampToValueAtTime(
      Math.max(endFreq, 20),
      startTime + duration
    );
  }

  gainNode.gain.setValueAtTime(0.0001, startTime);
  gainNode.gain.linearRampToValueAtTime(gain, startTime + Math.min(0.012, duration * 0.25));
  gainNode.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  oscillator.connect(gainNode);
  gainNode.connect(ctx.destination);

  oscillator.start(startTime);
  oscillator.stop(startTime + duration + 0.01);
}

/**
 * Plays a subtle synthesized UI sound using Web Audio (no external assets).
 */
export function playSound(effect: SoundEffect, enabled = true): boolean {
  if (!enabled) {
    return false;
  }

  const ctx = getAudioContext();
  if (!ctx) {
    return false;
  }

  try {
    const now = ctx.currentTime;

    switch (effect) {
      case 'click':
        scheduleTone(ctx, {
          type: 'triangle',
          startFreq: 680,
          endFreq: 340,
          startTime: now,
          duration: 0.045,
          gain: 0.045,
        });
        break;

      case 'lock':
        scheduleTone(ctx, {
          type: 'sine',
          startFreq: 587.33, // D5
          startTime: now,
          duration: 0.065,
          gain: 0.055,
        });
        scheduleTone(ctx, {
          type: 'sine',
          startFreq: 880, // A5
          startTime: now + 0.055,
          duration: 0.095,
          gain: 0.06,
        });
        break;

      case 'save':
        scheduleTone(ctx, {
          type: 'sine',
          startFreq: 523.25, // C5
          startTime: now,
          duration: 0.08,
          gain: 0.05,
        });
        scheduleTone(ctx, {
          type: 'sine',
          startFreq: 659.25, // E5
          startTime: now + 0.065,
          duration: 0.09,
          gain: 0.05,
        });
        scheduleTone(ctx, {
          type: 'sine',
          startFreq: 783.99, // G5
          startTime: now + 0.13,
          duration: 0.16,
          gain: 0.055,
        });
        break;

      case 'clear':
        scheduleTone(ctx, {
          type: 'triangle',
          startFreq: 420,
          endFreq: 260,
          startTime: now,
          duration: 0.09,
          gain: 0.04,
        });
        break;

      case 'error':
        scheduleTone(ctx, {
          type: 'sawtooth',
          startFreq: 190,
          endFreq: 150,
          startTime: now,
          duration: 0.09,
          gain: 0.03,
        });
        scheduleTone(ctx, {
          type: 'sawtooth',
          startFreq: 165,
          endFreq: 130,
          startTime: now + 0.11,
          duration: 0.1,
          gain: 0.025,
        });
        break;
    }

    return true;
  } catch {
    return false;
  }
}

export function feedbackTap(options: FeedbackOptions = {}): void {
  triggerHaptic('tap', options.hapticEnabled ?? true);
  playSound('click', options.soundEnabled ?? true);
}

export function feedbackLock(options: FeedbackOptions = {}): void {
  triggerHaptic('lock', options.hapticEnabled ?? true);
  playSound('lock', options.soundEnabled ?? true);
}

export function feedbackSave(options: FeedbackOptions = {}): void {
  triggerHaptic('save', options.hapticEnabled ?? true);
  playSound('save', options.soundEnabled ?? true);
}

export function feedbackClear(options: FeedbackOptions = {}): void {
  triggerHaptic('clear', options.hapticEnabled ?? true);
  playSound('clear', options.soundEnabled ?? true);
}

export function feedbackError(options: FeedbackOptions = {}): void {
  triggerHaptic('error', options.hapticEnabled ?? true);
  playSound('error', options.soundEnabled ?? true);
}

/**
 * Unlocks the shared Web Audio context on a user gesture (useful on iOS Safari).
 */
export function unlockAudio(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => undefined);
  }
}
