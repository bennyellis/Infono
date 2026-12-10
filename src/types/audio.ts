/**
 * Audio parameter schema shared by the UI, the store, presets and the device adapter.
 * Values are control parameters only — the production headphones perform the DSP.
 */

export type AudioChannel = 'environment' | 'music';
export const AUDIO_CHANNELS: readonly AudioChannel[] = ['environment', 'music'] as const;

/** Which channel(s) an effect edit targets in the UI. */
export type ChannelTarget = AudioChannel | 'both';

export const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;
export const EQ_BAND_COUNT = EQ_FREQUENCIES.length;
export const EQ_GAIN_MIN = -12;
export const EQ_GAIN_MAX = 12;

export interface EqSettings {
  enabled: boolean;
  /** Gain in dB per band, same order as EQ_FREQUENCIES. */
  gains: number[];
  /** Id of the built-in EQ curve these gains came from, or null when edited by hand. */
  curveId: string | null;
}

export interface PitchSettings {
  enabled: boolean;
  /** -12 … +12 */
  semitones: number;
}

export interface PanSettings {
  enabled: boolean;
  /** -100 (full left) … +100 (full right) */
  balance: number;
}

export interface ReverbSettings {
  enabled: boolean;
  /** 0 … 100 */
  roomSize: number;
  /** seconds, 0.1 … 10 */
  decay: number;
  /** 0 … 100 % wet */
  mix: number;
}

export interface CompressionSettings {
  enabled: boolean;
  /** dBFS, -60 … 0 */
  threshold: number;
  /** 1 … 20 (:1) */
  ratio: number;
  /** ms, 0.1 … 100 */
  attack: number;
  /** ms, 10 … 1000 */
  release: number;
  /** dB, 0 … 24 */
  makeupGain: number;
}

export interface NoiseGateSettings {
  enabled: boolean;
  /** dBFS, -80 … 0 */
  threshold: number;
  /** ms, 0.1 … 50 */
  attack: number;
  /** ms, 0 … 500 */
  hold: number;
  /** ms, 10 … 1000 */
  release: number;
}

export interface ChannelEffects {
  eq: EqSettings;
  pitch: PitchSettings;
  pan: PanSettings;
  reverb: ReverbSettings;
  compression: CompressionSettings;
  gate: NoiseGateSettings;
}

export type ChannelEffectKey = keyof ChannelEffects;

export type BackgroundNoiseType = 'white' | 'pink' | 'brown' | 'rain' | 'ocean' | 'wind' | 'forest' | 'fan';

export interface BackgroundNoiseSettings {
  enabled: boolean;
  type: BackgroundNoiseType;
  /** 0 … 100 */
  volume: number;
}

/** Every effect shown in the Audio Effects list. */
export type EffectId = ChannelEffectKey | 'background';

export interface ChannelLevels {
  environment: number;
  music: number;
}

export interface ChannelMutes {
  environment: boolean;
  music: boolean;
}

/**
 * Complete listening configuration. A preset stores exactly one of these.
 */
export interface AudioSnapshot {
  volumes: ChannelLevels;
  muted: ChannelMutes;
  anc: boolean;
  effects: Record<AudioChannel, ChannelEffects>;
  backgroundNoise: BackgroundNoiseSettings;
}
