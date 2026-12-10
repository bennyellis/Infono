import type { AudioChannel } from './audio';

export type ConnectionState = 'connected' | 'connecting' | 'disconnected' | 'disconnecting';

export type SourceDeviceKind = 'phone' | 'laptop' | 'tablet' | 'desktop' | 'tv' | 'other';

/** A phone, laptop or tablet that plays audio through the headphones. */
export interface SourceDevice {
  id: string;
  name: string;
  kind: SourceDeviceKind;
  connected: boolean;
  /** True for the device running this app (carries app control traffic). */
  isThisDevice: boolean;
}

export interface HeadphoneInfo {
  id: string;
  name: string;
  model: string;
  serialNumber: string;
  firmwareVersion: string;
  hardwareRevision: string;
}

export interface BatteryState {
  /** 0 … 100 */
  level: number;
  charging: boolean;
  /**
   * false when the device cannot report a battery (the virtual / remote firmware simulator).
   * The UI then shows "not available" instead of a number. Absent = known.
   */
  known?: boolean;
}

export type DialSide = 'left' | 'right';
export type DialGesture = 'single' | 'double';

/** Rotation is fixed in hardware design: left = environment, right = music. */
export const DIAL_ROTATION_CHANNEL: Readonly<Record<DialSide, AudioChannel>> = {
  left: 'environment',
  right: 'music',
};

export type DialAction =
  | 'muteChannel'
  | 'toggleAnc'
  | 'playPause'
  | 'nextTrack'
  | 'previousTrack'
  | 'switchPreset'
  | 'conversationMode'
  | 'toggleNoiseGate'
  | 'toggleEq'
  | 'resetEffects'
  | 'none';

export type DialLockMode = 'unlocked' | 'rotation' | 'press' | 'full';
export type DialSensitivity = 'low' | 'medium' | 'high';

export interface DialConfig {
  single: DialAction;
  double: DialAction;
  lock: DialLockMode;
}

export interface DialSettings {
  left: DialConfig;
  right: DialConfig;
  sensitivity: DialSensitivity;
}

export interface SafetyLimits {
  /** Highest music volume the controls may reach, 0 … 100 */
  maxMusicVolume: number;
  /** Highest environment volume the controls may reach, 0 … 100 */
  maxEnvironmentVolume: number;
  suddenSoundProtection: boolean;
}

export type AutoOffMinutes = 0 | 10 | 30 | 60 | 120;
export type ChargeLimit = 80 | 90 | 100;
export type IndicatorLights = 'on' | 'dim' | 'off';
export type PromptLanguage = 'en' | 'es' | 'fr' | 'de' | 'ja';

export interface PowerSettings {
  /** 0 = never */
  autoOffMinutes: AutoOffMinutes;
  batteryOptimization: boolean;
  chargeLimit: ChargeLimit;
  lowBatteryAlerts: boolean;
  lowBatteryThreshold: 10 | 15 | 20;
}

export interface HeadphoneBehavior {
  voicePrompts: boolean;
  promptLanguage: PromptLanguage;
  indicatorLights: IndicatorLights;
}

export type FirmwarePhase = 'idle' | 'checking' | 'upToDate' | 'available' | 'downloading' | 'installing' | 'complete' | 'failed';

export interface FirmwareRelease {
  version: string;
  sizeMb: number;
  notes: string[];
}

export interface FirmwareStatus {
  phase: FirmwarePhase;
  currentVersion: string;
  available: FirmwareRelease | null;
  /** 0 … 100 during download / install */
  progress: number;
  error: string | null;
}

export type PlaybackState = 'playing' | 'paused';
