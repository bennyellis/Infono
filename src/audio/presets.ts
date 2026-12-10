import type { AudioSnapshot } from '../types/audio';
import { clone, defaultAudioSnapshot } from './defaults';
import { curveById } from './eqCurves';

export type PresetIconKey =
  | 'sliders'
  | 'brain'
  | 'ear'
  | 'dumbbell'
  | 'plane'
  | 'messages'
  | 'music'
  | 'gamepad'
  | 'moon'
  | 'headphones'
  | 'coffee'
  | 'book'
  | 'bike'
  | 'car'
  | 'star'
  | 'heart'
  | 'zap'
  | 'leaf';

export const PRESET_ICON_KEYS: readonly PresetIconKey[] = [
  'sliders',
  'brain',
  'ear',
  'dumbbell',
  'plane',
  'messages',
  'music',
  'gamepad',
  'moon',
  'headphones',
  'coffee',
  'book',
  'bike',
  'car',
  'star',
  'heart',
  'zap',
  'leaf',
];

export interface Preset {
  id: string;
  name: string;
  description: string;
  icon: PresetIconKey;
  builtIn: boolean;
  snapshot: AudioSnapshot;
}

type Patch = (s: AudioSnapshot) => void;

function build(patch: Patch): AudioSnapshot {
  const s = defaultAudioSnapshot();
  patch(s);
  return s;
}

function eq(s: AudioSnapshot, channel: 'environment' | 'music', curve: string) {
  const c = curveById(curve);
  if (!c) return;
  s.effects[channel].eq = { enabled: true, gains: [...c.gains], curveId: c.id };
}

interface BuiltInDef {
  id: string;
  name: string;
  description: string;
  icon: PresetIconKey;
  patch: Patch;
}

const BUILT_INS: BuiltInDef[] = [
  {
    id: 'default',
    name: 'Default',
    description: 'Balanced, versatile sound.',
    icon: 'sliders',
    patch: () => {},
  },
  {
    id: 'focus',
    name: 'Focus',
    description: 'Minimize distractions and stay locked in.',
    icon: 'brain',
    patch: (s) => {
      s.volumes = { environment: 15, music: 60 };
      s.anc = true;
      eq(s, 'music', 'warm');
      s.effects.environment.gate = { ...s.effects.environment.gate, enabled: true, threshold: -40 };
    },
  },
  {
    id: 'sensory',
    name: 'Sensory Comfort',
    description: 'Softer, controlled environmental sound.',
    icon: 'ear',
    patch: (s) => {
      s.volumes = { environment: 35, music: 45 };
      s.anc = true;
      eq(s, 'environment', 'soft');
      s.effects.environment.compression = {
        enabled: true,
        threshold: -30,
        ratio: 6,
        attack: 2,
        release: 200,
        makeupGain: 0,
      };
      s.effects.environment.gate = { ...s.effects.environment.gate, enabled: true, threshold: -45 };
    },
  },
  {
    id: 'gym',
    name: 'Gym',
    description: 'High energy, clear music with controlled surroundings.',
    icon: 'dumbbell',
    patch: (s) => {
      s.volumes = { environment: 25, music: 80 };
      eq(s, 'music', 'energy');
      s.effects.music.compression = { ...s.effects.music.compression, enabled: true, ratio: 4 };
    },
  },
  {
    id: 'travel',
    name: 'Travel',
    description: 'Reduce background noise and enhance comfort.',
    icon: 'plane',
    patch: (s) => {
      s.volumes = { environment: 10, music: 65 };
      s.anc = true;
      eq(s, 'music', 'loudness');
      s.effects.environment.gate = { ...s.effects.environment.gate, enabled: true, threshold: -35 };
    },
  },
  {
    id: 'conversation',
    name: 'Conversation',
    description: 'Hear voices clearly without removing your music.',
    icon: 'messages',
    patch: (s) => {
      s.volumes = { environment: 80, music: 25 };
      s.anc = false;
      eq(s, 'environment', 'speech');
      s.effects.environment.compression = { ...s.effects.environment.compression, enabled: true };
    },
  },
  {
    id: 'studio',
    name: 'Studio',
    description: 'Detailed, customizable audio for music and creation.',
    icon: 'music',
    patch: (s) => {
      s.volumes = { environment: 20, music: 70 };
      s.anc = true;
      s.effects.music.eq = { enabled: true, gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], curveId: 'flat' };
    },
  },
  {
    id: 'gaming',
    name: 'Gaming',
    description: 'Immersive audio with clear spatial awareness.',
    icon: 'gamepad',
    patch: (s) => {
      s.volumes = { environment: 30, music: 75 };
      eq(s, 'music', 'gaming');
      s.effects.music.reverb = { enabled: true, roomSize: 30, decay: 0.9, mix: 12 };
    },
  },
  {
    id: 'relax',
    name: 'Relax',
    description: 'Calm, smooth audio with reduced sharp sounds.',
    icon: 'moon',
    patch: (s) => {
      s.volumes = { environment: 20, music: 50 };
      s.anc = true;
      eq(s, 'music', 'soft');
      s.effects.music.reverb = { enabled: true, roomSize: 60, decay: 2.4, mix: 22 };
      s.backgroundNoise = { enabled: false, type: 'rain', volume: 30 };
    },
  },
];

export const BUILT_IN_PRESET_IDS = BUILT_INS.map((b) => b.id);

export function builtInPreset(id: string): Preset | undefined {
  const def = BUILT_INS.find((b) => b.id === id);
  if (!def) return undefined;
  return {
    id: def.id,
    name: def.name,
    description: def.description,
    icon: def.icon,
    builtIn: true,
    snapshot: build(def.patch),
  };
}

export function builtInPresets(): Preset[] {
  return BUILT_INS.map((b) => builtInPreset(b.id)!);
}

export function newPresetId(): string {
  return `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function snapshotOf(preset: Preset): AudioSnapshot {
  return clone(preset.snapshot);
}
