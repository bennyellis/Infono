import { clone, defaultChannelEffects } from '../audio/defaults';
import type { AudioSnapshot } from '../types/audio';
import { AUDIO_CHANNELS } from '../types/audio';
import type { DialAction, DialLockMode, DialSensitivity, DialSide } from '../types/device';
import { DIAL_ROTATION_CHANNEL } from '../types/device';

export const DIAL_ACTION_LABELS: Record<DialAction, string> = {
  muteChannel: 'Mute / unmute channel',
  toggleAnc: 'Toggle ANC',
  playPause: 'Play / pause',
  nextTrack: 'Next track',
  previousTrack: 'Previous track',
  switchPreset: 'Switch preset',
  conversationMode: 'Conversation mode',
  toggleNoiseGate: 'Toggle noise gate',
  toggleEq: 'Toggle EQ',
  resetEffects: 'Reset audio effects',
  none: 'No action',
};

export const DIAL_ACTIONS: readonly DialAction[] = [
  'muteChannel',
  'toggleAnc',
  'playPause',
  'nextTrack',
  'previousTrack',
  'switchPreset',
  'conversationMode',
  'toggleNoiseGate',
  'toggleEq',
  'resetEffects',
  'none',
];

/** Volume change (in %) per dial detent. */
export const SENSITIVITY_STEP: Record<DialSensitivity, number> = { low: 2, medium: 4, high: 8 };

export const rotationLocked = (lock: DialLockMode): boolean => lock === 'rotation' || lock === 'full';
export const pressLocked = (lock: DialLockMode): boolean => lock === 'press' || lock === 'full';

/**
 * Applies the audio-parameter part of a dial press action.
 * Returns the new snapshot, or null if the action does not change audio parameters
 * (playback, preset and conversation actions are handled elsewhere).
 */
export function applyAudioDialAction(audio: AudioSnapshot, action: DialAction, side: DialSide): AudioSnapshot | null {
  const next = clone(audio);
  switch (action) {
    case 'muteChannel': {
      const ch = DIAL_ROTATION_CHANNEL[side];
      next.muted[ch] = !next.muted[ch];
      return next;
    }
    case 'toggleAnc':
      next.anc = !next.anc;
      return next;
    case 'toggleNoiseGate': {
      const anyOn = AUDIO_CHANNELS.some((c) => next.effects[c].gate.enabled);
      AUDIO_CHANNELS.forEach((c) => (next.effects[c].gate.enabled = !anyOn));
      return next;
    }
    case 'toggleEq': {
      const anyOn = AUDIO_CHANNELS.some((c) => next.effects[c].eq.enabled);
      AUDIO_CHANNELS.forEach((c) => (next.effects[c].eq.enabled = !anyOn));
      return next;
    }
    case 'resetEffects':
      next.effects = { environment: defaultChannelEffects(), music: defaultChannelEffects() };
      return next;
    default:
      return null;
  }
}
