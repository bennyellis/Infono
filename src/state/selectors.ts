import { clamp, clone, deepEqual } from '../audio/defaults';
import { curveName } from '../audio/eqCurves';
import type { Preset } from '../audio/presets';
import type { AudioChannel, AudioSnapshot, ChannelEffects, EffectId } from '../types/audio';
import { AUDIO_CHANNELS } from '../types/audio';
import type { SafetyLimits } from '../types/device';
import type { AppState } from './types';

export const volumeLimit = (safety: SafetyLimits, channel: AudioChannel): number =>
  channel === 'music' ? safety.maxMusicVolume : safety.maxEnvironmentVolume;

export function clampToLimits(audio: AudioSnapshot, safety: SafetyLimits): AudioSnapshot {
  const next = clone(audio);
  next.volumes.music = clamp(Math.round(next.volumes.music), 0, safety.maxMusicVolume);
  next.volumes.environment = clamp(Math.round(next.volumes.environment), 0, safety.maxEnvironmentVolume);
  return next;
}

/** Parts of the live state a preset captures (mute states are momentary and excluded). */
export function presetComparable(audio: AudioSnapshot) {
  return { volumes: audio.volumes, anc: audio.anc, effects: audio.effects, backgroundNoise: audio.backgroundNoise };
}

/** Preset snapshot as it would be applied right now (mutes kept, limits enforced). */
export function resolvePresetAudio(preset: Preset, current: AudioSnapshot, safety: SafetyLimits): AudioSnapshot {
  const next = clampToLimits(preset.snapshot, safety);
  next.muted = { ...current.muted };
  return next;
}

export function isAudioDirty(s: Pick<AppState, 'presets' | 'activePresetId' | 'audio' | 'safety'>): boolean {
  const p = s.presets.find((x) => x.id === s.activePresetId);
  if (!p) return false;
  const target = resolvePresetAudio(p, s.audio, s.safety);
  return !deepEqual(presetComparable(target), presetComparable(s.audio));
}

export const isConnected = (s: Pick<AppState, 'device'>): boolean => s.device?.connection === 'connected';

export const activePreset = (s: Pick<AppState, 'presets' | 'activePresetId'>): Preset | undefined =>
  s.presets.find((p) => p.id === s.activePresetId);

function enabledChannels<K extends keyof ChannelEffects>(audio: AudioSnapshot, key: K): AudioChannel[] {
  return AUDIO_CHANNELS.filter((c) => (audio.effects[c][key] as { enabled: boolean }).enabled);
}

const scopeLabel = (chs: AudioChannel[]): string => (chs.length === 2 ? 'Both' : chs[0] === 'music' ? 'Music' : 'Environment');

/** Short value shown on the right of each Audio Effects row. */
export function effectSummary(audio: AudioSnapshot, id: EffectId): string {
  if (id === 'background') {
    const b = audio.backgroundNoise;
    return b.enabled ? BACKGROUND_LABELS[b.type] : 'Off';
  }
  const chs = enabledChannels(audio, id);
  if (chs.length === 0) return 'Off';
  const fx = audio.effects[chs.includes('music') ? 'music' : chs[0]];
  switch (id) {
    case 'eq': {
      const names = chs.map((c) => curveName(audio.effects[c].eq.curveId));
      return names.every((n) => n === names[0]) ? names[0] : 'Custom';
    }
    case 'pitch': {
      const st = fx.pitch.semitones;
      return `${st > 0 ? '+' : ''}${st} Semitone${Math.abs(st) === 1 ? '' : 's'}`;
    }
    case 'pan':
      return balanceLabel(fx.pan.balance);
    default:
      return scopeLabel(chs);
  }
}

export function balanceLabel(balance: number): string {
  if (balance === 0) return 'Center';
  return balance < 0 ? `L ${Math.abs(balance)}` : `R ${balance}`;
}

export const BACKGROUND_LABELS = {
  white: 'White noise',
  pink: 'Pink noise',
  brown: 'Brown noise',
  rain: 'Rain',
  ocean: 'Ocean waves',
  wind: 'Wind',
  forest: 'Forest ambience',
  fan: 'Fan noise',
} as const;
