import type { Preset, PresetIconKey } from '../audio/presets';
import type { DeviceSnapshot, DiscoveredDevice } from '../hardware/types';
import type { AudioChannel, AudioSnapshot, BackgroundNoiseSettings, ChannelEffects, ChannelTarget } from '../types/audio';
import type {
  DialConfig,
  DialGesture,
  DialSensitivity,
  DialSettings,
  DialSide,
  HeadphoneBehavior,
  PowerSettings,
  SafetyLimits,
} from '../types/device';

export interface ParentalSettings {
  /** Parental controls are on whenever a PIN exists. */
  pin: string | null;
  /** Require the PIN to open Dial Controls, Power & Battery, Preferences, Firmware and resets. */
  protectSettings: boolean;
  /** Require the PIN to create, edit, reorder or delete presets. */
  lockPresets: boolean;
}

export interface AppSettings {
  /** Preset applied at launch when rememberLastSettings is off. */
  startupPresetId: string;
  rememberLastSettings: boolean;
  parental: ParentalSettings;
  /** Also play background noise through the phone speaker/headphones as a preview. */
  phonePreview: boolean;
}

/** Everything written to AsyncStorage by the app (the mock device persists itself separately). */
export interface PersistedAppState {
  version: 1;
  audio: AudioSnapshot;
  presets: Preset[];
  activePresetId: string | null;
  dials: DialSettings;
  safety: SafetyLimits;
  power: PowerSettings;
  behavior: HeadphoneBehavior;
  settings: AppSettings;
}

export type ToastTone = 'info' | 'success' | 'warning' | 'error';
export interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
}

export type DialFeedback =
  | { kind: 'rotate'; side: DialSide; volume: number; limited: boolean; at: number }
  | { kind: 'press'; side: DialSide; gesture: DialGesture; label: string; at: number }
  | { kind: 'blocked'; side: DialSide; input: 'rotation' | 'press'; at: number };

/** Long-running operations that show a loading state. */
export type BusyKey =
  | 'connect'
  | 'disconnect'
  | 'forget'
  | 'pairHeadphones'
  | 'pairSource'
  | 'firmware'
  | 'factoryReset'
  | `source:${string}`;

export type ProtectedArea = 'safety' | 'settings' | 'presets' | 'reset';

export interface RuntimeState {
  hydrated: boolean;
  device: DeviceSnapshot | null;
  busy: Partial<Record<BusyKey, boolean>>;
  toasts: Toast[];
  dialFeedback: DialFeedback | null;
  /** Epoch ms until which the parental PIN is considered entered. */
  pinUnlockedUntil: number;
}

export interface PresetMeta {
  name: string;
  description: string;
  icon: PresetIconKey;
}

export interface AppActions {
  init(): Promise<void>;

  // audio
  setVolume(channel: AudioChannel, value: number): void;
  toggleMute(channel: AudioChannel): void;
  setAnc(enabled: boolean): void;
  updateEffect<K extends keyof ChannelEffects>(target: ChannelTarget, key: K, update: (prev: ChannelEffects[K]) => ChannelEffects[K]): void;
  setBackgroundNoise(patch: Partial<BackgroundNoiseSettings>): void;
  playbackCommand(cmd: 'playPause' | 'next' | 'previous'): void;
  setConversationMode(enabled: boolean): void;

  // presets
  applyPreset(id: string): void;
  saveActivePreset(): boolean;
  discardChanges(): void;
  createPreset(meta: PresetMeta): string | null;
  updatePresetMeta(id: string, meta: Partial<PresetMeta>): boolean;
  overwritePresetWithCurrent(id: string): boolean;
  duplicatePreset(id: string): string | null;
  deletePreset(id: string): boolean;
  restoreBuiltIn(id: string): boolean;
  restoreAllBuiltIns(): boolean;
  reorderPresets(ids: string[]): boolean;
  cyclePreset(direction?: 1 | -1): void;

  // headphones / sources
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  forgetHeadphones(): Promise<void>;
  pairHeadphones(deviceId: string): Promise<boolean>;
  renameHeadphones(name: string): Promise<void>;
  setMultipoint(enabled: boolean): Promise<void>;
  pairSource(device: DiscoveredDevice): Promise<boolean>;
  connectSource(id: string): Promise<void>;
  disconnectSource(id: string): Promise<void>;
  renameSource(id: string, name: string): Promise<void>;
  removeSource(id: string): Promise<void>;
  setSourcePriority(ids: string[]): Promise<void>;
  setActiveSource(id: string): Promise<void>;

  // dials
  setDialConfig(side: DialSide, patch: Partial<DialConfig>): void;
  setDialSensitivity(sensitivity: DialSensitivity): void;
  restoreDialDefaults(): void;

  // safety / power / behaviour / app settings
  setSafety(patch: Partial<SafetyLimits>): boolean;
  setPower(patch: Partial<PowerSettings>): void;
  setBehavior(patch: Partial<HeadphoneBehavior>): void;
  setAppSettings(patch: Partial<Omit<AppSettings, 'parental'>>): void;

  // parental
  setPin(pin: string): void;
  clearPin(currentPin: string): boolean;
  setParentalOption(patch: Partial<Omit<ParentalSettings, 'pin'>>): boolean;
  unlockWithPin(pin: string): boolean;
  isLocked(area: ProtectedArea): boolean;

  // firmware
  checkFirmware(): Promise<void>;
  updateFirmware(): Promise<void>;

  // resets
  restoreDefaultSettings(): Promise<boolean>;
  factoryReset(): Promise<boolean>;

  // feedback
  toast(message: string, tone?: ToastTone): void;
  dismissToast(id: number): void;
}

export type AppState = PersistedAppState & RuntimeState & AppActions;
