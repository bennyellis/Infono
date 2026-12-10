import { clone, defaultAudioSnapshot, defaultChannelEffects } from '../audio/defaults';
import type { Preset } from '../audio/presets';
import { builtInPresets, BUILT_IN_PRESET_IDS } from '../audio/presets';
import { defaultBehavior, defaultDialSettings, defaultPowerSettings, defaultSafetyLimits } from '../hardware/deviceDefaults';
import type { KeyValueStorage } from '../hardware/storage';
import type { AudioSnapshot } from '../types/audio';
import type { AppSettings, PersistedAppState } from './types';

export const APP_STORAGE_KEY = 'infono.app.v1';

export const defaultAppSettings = (): AppSettings => ({
  startupPresetId: 'default',
  rememberLastSettings: true,
  parental: { pin: null, protectSettings: false, lockPresets: false },
  phonePreview: true,
});

export const defaultPersistedState = (): PersistedAppState => ({
  version: 1,
  audio: defaultAudioSnapshot(),
  presets: builtInPresets(),
  activePresetId: 'default',
  dials: defaultDialSettings(),
  safety: defaultSafetyLimits(),
  power: defaultPowerSettings(),
  behavior: defaultBehavior(),
  settings: defaultAppSettings(),
});

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Fill any missing keys from `base` so older / partial saves keep working. */
function mergeDefaults<T>(base: T, saved: unknown): T {
  if (base === null) return (saved === undefined ? null : saved) as T;
  if (!isObj(base) || !isObj(saved)) {
    if (Array.isArray(base)) return (Array.isArray(saved) ? saved : base) as T;
    return (saved === undefined || saved === null || typeof saved !== typeof base ? base : saved) as T;
  }
  const out: Record<string, unknown> = { ...base };
  for (const key of Object.keys(base)) {
    out[key] = mergeDefaults((base as Record<string, unknown>)[key], saved[key]);
  }
  // keep extra keys that are not in base (e.g. nullable fields)
  for (const key of Object.keys(saved)) if (!(key in out)) out[key] = saved[key];
  return out as T;
}

export function normalizeAudio(raw: unknown): AudioSnapshot {
  const base = defaultAudioSnapshot();
  const merged = mergeDefaults(base, raw);
  for (const ch of ['environment', 'music'] as const) {
    merged.effects[ch] = mergeDefaults(defaultChannelEffects(), merged.effects[ch]);
    const gains = merged.effects[ch].eq.gains;
    if (!Array.isArray(gains) || gains.length !== 10) merged.effects[ch].eq.gains = base.effects[ch].eq.gains;
  }
  return merged;
}

function normalizePresets(raw: unknown): Preset[] {
  const defaults = builtInPresets();
  if (!Array.isArray(raw)) return defaults;
  const list: Preset[] = [];
  for (const item of raw) {
    if (!isObj(item) || typeof item.id !== 'string' || typeof item.name !== 'string') continue;
    list.push({
      id: item.id,
      name: item.name,
      description: typeof item.description === 'string' ? item.description : '',
      icon: (typeof item.icon === 'string' ? item.icon : 'sliders') as Preset['icon'],
      builtIn: BUILT_IN_PRESET_IDS.includes(item.id),
      snapshot: normalizeAudio(item.snapshot),
    });
  }
  // Built-ins can be edited and reordered but never lost.
  for (const d of defaults) if (!list.some((p) => p.id === d.id)) list.push(d);
  return list;
}

export function deserialize(raw: string | null): PersistedAppState {
  const base = defaultPersistedState();
  if (!raw) return base;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const merged = mergeDefaults(base, parsed);
    merged.version = 1;
    merged.audio = normalizeAudio(parsed.audio);
    merged.presets = normalizePresets(parsed.presets);
    if (merged.activePresetId && !merged.presets.some((p) => p.id === merged.activePresetId)) {
      merged.activePresetId = 'default';
    }
    return merged;
  } catch {
    return base;
  }
}

export function serialize(s: PersistedAppState): string {
  const out: PersistedAppState = {
    version: 1,
    audio: s.audio,
    presets: s.presets,
    activePresetId: s.activePresetId,
    dials: s.dials,
    safety: s.safety,
    power: s.power,
    behavior: s.behavior,
    settings: s.settings,
  };
  return JSON.stringify(out);
}

export async function loadPersisted(storage: KeyValueStorage): Promise<PersistedAppState> {
  try {
    return deserialize(await storage.getItem(APP_STORAGE_KEY));
  } catch {
    return defaultPersistedState();
  }
}

export function pickPersisted(s: PersistedAppState): PersistedAppState {
  return clone({
    version: 1,
    audio: s.audio,
    presets: s.presets,
    activePresetId: s.activePresetId,
    dials: s.dials,
    safety: s.safety,
    power: s.power,
    behavior: s.behavior,
    settings: s.settings,
  });
}
