/**
 * Two-way mapping between the app's settings model (AudioSnapshot, DialSettings,
 * SafetyLimits, conversation mode) and the firmware parameter registry
 * (protocol/ts/params.generated.ts, generated from firmware/core/params.def).
 *
 * The firmware is authoritative for ranges and resolution: values are sanitised with
 * the same rule the firmware applies (clamp, quantise to step, non-finite -> default),
 * so the app can predict exactly what the headphones will report back.
 */
import { clone } from '../audio/defaults';
import type { AudioChannel, AudioSnapshot, BackgroundNoiseSettings, ChannelEffects } from '../types/audio';
import { AUDIO_CHANNELS, EQ_BAND_COUNT } from '../types/audio';
import type { DialConfig, DialSettings, SafetyLimits } from '../types/device';
import {
  BG_TYPES,
  DIAL_ACTIONS,
  DIAL_LOCKS,
  DIAL_SENSITIVITIES,
  P,
  PARAM_BY_ID,
  sanitizeParam,
  type ParamName,
} from '../../protocol/ts/params.generated';

export type ParamWrite = [id: number, value: number];
/** Reads the current firmware value of a parameter id. */
export type ParamReader = (id: number) => number;

const PREFIX: Record<AudioChannel, 'ENV' | 'MUS'> = { environment: 'ENV', music: 'MUS' };
const EQ_SUFFIX = ['31', '62', '125', '250', '500', '1K', '2K', '4K', '8K', '16K'] as const;

/** Wire id of a channel parameter, e.g. chId('music', 'EQ_GAIN_1K'). */
export function chId(channel: AudioChannel, suffix: string): number {
  const id = P[`${PREFIX[channel]}_${suffix}` as ParamName];
  if (id === undefined) throw new Error(`Unknown firmware parameter ${PREFIX[channel]}_${suffix}`);
  return id;
}

export function eqBandId(channel: AudioChannel, band: number): number {
  return chId(channel, `EQ_GAIN_${EQ_SUFFIX[band]}`);
}

const b = (v: boolean) => (v ? 1 : 0);
const isOn = (v: number) => v >= 0.5;

/** Value as the firmware will store it. */
export function sanitize(id: number, v: number): number {
  const def = PARAM_BY_ID.get(id);
  return def ? sanitizeParam(def, v) : v;
}
const w = (id: number, v: number): ParamWrite => [id, sanitize(id, v)];

/**
 * Firmware values travel as float32 (1.4 arrives as 1.39999998). Present them at the
 * parameter's resolution so the app shows and stores the decimal the user chose.
 */
export function tidy(id: number, v: number): number {
  const step = PARAM_BY_ID.get(id)?.step ?? 0;
  const decimals = step > 0 ? Math.max(0, Math.min(6, Math.ceil(-Math.log10(step) - 1e-9))) : 4;
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
}
const tidied = (get: ParamReader): ParamReader => (id) => tidy(id, get(id));

// ───────────────────────── app -> firmware ─────────────────────────

export function effectToParams<K extends keyof ChannelEffects>(channel: AudioChannel, key: K, value: ChannelEffects[K]): ParamWrite[] {
  const c = (s: string) => chId(channel, s);
  switch (key) {
    case 'eq': {
      const eq = value as ChannelEffects['eq'];
      const out: ParamWrite[] = [w(c('EQ_ENABLE'), b(eq.enabled))];
      for (let i = 0; i < EQ_BAND_COUNT; i++) out.push(w(eqBandId(channel, i), eq.gains[i] ?? 0));
      return out;
    }
    case 'pitch': {
      const p = value as ChannelEffects['pitch'];
      return [w(c('PITCH_ENABLE'), b(p.enabled)), w(c('PITCH_SEMITONES'), p.semitones)];
    }
    case 'pan': {
      const p = value as ChannelEffects['pan'];
      return [w(c('PAN_ENABLE'), b(p.enabled)), w(c('PAN_BALANCE'), p.balance)];
    }
    case 'reverb': {
      const r = value as ChannelEffects['reverb'];
      return [w(c('REVERB_ENABLE'), b(r.enabled)), w(c('REVERB_ROOM'), r.roomSize), w(c('REVERB_DECAY'), r.decay), w(c('REVERB_MIX'), r.mix)];
    }
    case 'compression': {
      const r = value as ChannelEffects['compression'];
      return [
        w(c('COMP_ENABLE'), b(r.enabled)), w(c('COMP_THRESHOLD'), r.threshold), w(c('COMP_RATIO'), r.ratio),
        w(c('COMP_ATTACK'), r.attack), w(c('COMP_RELEASE'), r.release), w(c('COMP_MAKEUP'), r.makeupGain),
      ];
    }
    case 'gate': {
      const g = value as ChannelEffects['gate'];
      return [
        w(c('GATE_ENABLE'), b(g.enabled)), w(c('GATE_THRESHOLD'), g.threshold), w(c('GATE_ATTACK'), g.attack),
        w(c('GATE_HOLD'), g.hold), w(c('GATE_RELEASE'), g.release),
      ];
    }
    default:
      return [];
  }
}

export function backgroundToParams(bg: BackgroundNoiseSettings): ParamWrite[] {
  const t = BG_TYPES.indexOf(bg.type);
  return [w(P.BG_ENABLE, b(bg.enabled)), w(P.BG_TYPE, t < 0 ? 1 : t), w(P.BG_VOLUME, bg.volume)];
}

/** Every firmware parameter an AudioSnapshot (i.e. a preset + mutes) covers. */
export function audioToParams(audio: AudioSnapshot): ParamWrite[] {
  const out: ParamWrite[] = [w(P.ANC_ENABLE, b(audio.anc))];
  for (const ch of AUDIO_CHANNELS) {
    out.push(w(chId(ch, 'VOLUME'), audio.volumes[ch]), w(chId(ch, 'MUTE'), b(audio.muted[ch])));
    for (const key of Object.keys(audio.effects[ch]) as (keyof ChannelEffects)[]) {
      out.push(...effectToParams(ch, key, audio.effects[ch][key]));
    }
  }
  out.push(...backgroundToParams(audio.backgroundNoise));
  return out;
}

function dialSide(side: 'L' | 'R', d: DialConfig): ParamWrite[] {
  return [
    w(P[`DIAL_${side}_SINGLE`], DIAL_ACTIONS.indexOf(d.single)),
    w(P[`DIAL_${side}_DOUBLE`], DIAL_ACTIONS.indexOf(d.double)),
    w(P[`DIAL_${side}_LOCK`], DIAL_LOCKS.indexOf(d.lock)),
  ];
}

export function dialsToParams(d: DialSettings): ParamWrite[] {
  return [...dialSide('L', d.left), ...dialSide('R', d.right), w(P.DIAL_SENSITIVITY, DIAL_SENSITIVITIES.indexOf(d.sensitivity))];
}

export function safetyToParams(s: SafetyLimits): ParamWrite[] {
  return [w(P.SAFE_MAX_ENV_VOLUME, s.maxEnvironmentVolume), w(P.SAFE_MAX_MUS_VOLUME, s.maxMusicVolume), w(P.SAFE_SUDDEN_SOUND, b(s.suddenSoundProtection))];
}

// ───────────────────────── firmware -> app ─────────────────────────

/**
 * Builds an AudioSnapshot from firmware values. `base` supplies what the firmware does not
 * store (the EQ curve id): it is kept when the gains still match, otherwise cleared.
 */
export function paramsToAudio(read: ParamReader, base: AudioSnapshot): AudioSnapshot {
  const get = tidied(read);
  const out = clone(base);
  out.anc = isOn(get(P.ANC_ENABLE));
  for (const ch of AUDIO_CHANNELS) {
    const c = (s: string) => get(chId(ch, s));
    out.volumes[ch] = c('VOLUME');
    out.muted[ch] = isOn(c('MUTE'));
    const fx = out.effects[ch];
    const gains = Array.from({ length: EQ_BAND_COUNT }, (_, i) => get(eqBandId(ch, i)));
    const sameGains = gains.every((g, i) => g === tidy(eqBandId(ch, i), sanitize(eqBandId(ch, i), base.effects[ch].eq.gains[i] ?? 0)));
    fx.eq = { enabled: isOn(c('EQ_ENABLE')), gains, curveId: sameGains ? base.effects[ch].eq.curveId : null };
    fx.pitch = { enabled: isOn(c('PITCH_ENABLE')), semitones: c('PITCH_SEMITONES') };
    fx.pan = { enabled: isOn(c('PAN_ENABLE')), balance: c('PAN_BALANCE') };
    fx.reverb = { enabled: isOn(c('REVERB_ENABLE')), roomSize: c('REVERB_ROOM'), decay: c('REVERB_DECAY'), mix: c('REVERB_MIX') };
    fx.compression = {
      enabled: isOn(c('COMP_ENABLE')), threshold: c('COMP_THRESHOLD'), ratio: c('COMP_RATIO'),
      attack: c('COMP_ATTACK'), release: c('COMP_RELEASE'), makeupGain: c('COMP_MAKEUP'),
    };
    fx.gate = {
      enabled: isOn(c('GATE_ENABLE')), threshold: c('GATE_THRESHOLD'), attack: c('GATE_ATTACK'),
      hold: c('GATE_HOLD'), release: c('GATE_RELEASE'),
    };
  }
  out.backgroundNoise = {
    enabled: isOn(get(P.BG_ENABLE)),
    type: BG_TYPES[Math.round(get(P.BG_TYPE))] ?? 'pink',
    volume: get(P.BG_VOLUME),
  };
  return out;
}

const pick = <T>(list: readonly T[], v: number, fallback: T): T => list[Math.round(v)] ?? fallback;

export function paramsToDials(read: ParamReader): DialSettings {
  const get = tidied(read);
  const side = (s: 'L' | 'R'): DialConfig => ({
    single: pick(DIAL_ACTIONS, get(P[`DIAL_${s}_SINGLE`]), 'none'),
    double: pick(DIAL_ACTIONS, get(P[`DIAL_${s}_DOUBLE`]), 'none'),
    lock: pick(DIAL_LOCKS, get(P[`DIAL_${s}_LOCK`]), 'unlocked'),
  });
  return { left: side('L'), right: side('R'), sensitivity: pick(DIAL_SENSITIVITIES, get(P.DIAL_SENSITIVITY), 'medium') };
}

export function paramsToSafety(read: ParamReader): SafetyLimits {
  const get = tidied(read);
  return {
    maxEnvironmentVolume: get(P.SAFE_MAX_ENV_VOLUME),
    maxMusicVolume: get(P.SAFE_MAX_MUS_VOLUME),
    suddenSoundProtection: isOn(get(P.SAFE_SUDDEN_SOUND)),
  };
}

/** Parameter ids that change what the app shows (used to decide which snapshot parts to rebuild). */
export const DIAL_PARAM_IDS: ReadonlySet<number> = new Set([
  P.DIAL_SENSITIVITY, P.DIAL_L_SINGLE, P.DIAL_L_DOUBLE, P.DIAL_L_LOCK, P.DIAL_R_SINGLE, P.DIAL_R_DOUBLE, P.DIAL_R_LOCK,
]);
export const SAFETY_PARAM_IDS: ReadonlySet<number> = new Set([P.SAFE_MAX_ENV_VOLUME, P.SAFE_MAX_MUS_VOLUME, P.SAFE_SUDDEN_SOUND]);
