import type {
  AudioSnapshot,
  BackgroundNoiseSettings,
  ChannelEffects,
  CompressionSettings,
  EqSettings,
  NoiseGateSettings,
  PanSettings,
  PitchSettings,
  ReverbSettings,
} from '../types/audio';
import { EQ_BAND_COUNT } from '../types/audio';

export const flatGains = (): number[] => new Array(EQ_BAND_COUNT).fill(0);

export const defaultEq = (): EqSettings => ({ enabled: false, gains: flatGains(), curveId: 'flat' });
export const defaultPitch = (): PitchSettings => ({ enabled: false, semitones: 0 });
export const defaultPan = (): PanSettings => ({ enabled: false, balance: 0 });
export const defaultReverb = (): ReverbSettings => ({ enabled: false, roomSize: 40, decay: 1.4, mix: 20 });
export const defaultCompression = (): CompressionSettings => ({
  enabled: false,
  threshold: -18,
  ratio: 3,
  attack: 10,
  release: 120,
  makeupGain: 3,
});
export const defaultGate = (): NoiseGateSettings => ({
  enabled: false,
  threshold: -50,
  attack: 2,
  hold: 50,
  release: 150,
});
export const defaultBackground = (): BackgroundNoiseSettings => ({ enabled: false, type: 'pink', volume: 35 });

export const defaultChannelEffects = (): ChannelEffects => ({
  eq: defaultEq(),
  pitch: defaultPitch(),
  pan: defaultPan(),
  reverb: defaultReverb(),
  compression: defaultCompression(),
  gate: defaultGate(),
});

/** Initial simulated headphone state required by the brief: env 60 %, music 75 %, ANC on. */
export const defaultAudioSnapshot = (): AudioSnapshot => ({
  volumes: { environment: 60, music: 75 },
  muted: { environment: false, music: false },
  anc: true,
  effects: { environment: defaultChannelEffects(), music: defaultChannelEffects() },
  backgroundNoise: defaultBackground(),
});

/** Structural deep clone for plain JSON data. */
export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Structural equality for plain JSON data (key order independent). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((v, i) => deepEqual(v, bb[i]));
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const ak = Object.keys(ao);
  const bk = Object.keys(bo);
  return ak.length === bk.length && ak.every((k) => deepEqual(ao[k], bo[k]));
}

export const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
