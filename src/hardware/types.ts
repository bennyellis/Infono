import type { AudioChannel, AudioSnapshot, BackgroundNoiseSettings, ChannelEffects } from '../types/audio';
import type {
  BatteryState,
  ConnectionState,
  DialAction,
  DialGesture,
  DialLockMode,
  DialSettings,
  DialSide,
  FirmwareStatus,
  HeadphoneBehavior,
  HeadphoneInfo,
  PlaybackState,
  PowerSettings,
  SafetyLimits,
  SourceDevice,
  SourceDeviceKind,
} from '../types/device';

/** Everything the app can know about the headphones at one moment. */
export interface DeviceSnapshot {
  /** Whether a set of Infono headphones is paired with this phone at all. */
  paired: boolean;
  connection: ConnectionState;
  info: HeadphoneInfo;
  battery: BatteryState;
  audio: AudioSnapshot;
  playback: PlaybackState;
  dials: DialSettings;
  safety: SafetyLimits;
  power: PowerSettings;
  behavior: HeadphoneBehavior;
  multipoint: boolean;
  /** Paired audio sources, ordered by connection priority (index 0 = highest). */
  sources: SourceDevice[];
  activeSourceId: string | null;
  firmware: FirmwareStatus;
  conversationMode: boolean;
}

export type DisconnectReason = 'user' | 'lost' | 'autoOff' | 'battery' | 'forgotten' | 'firmware';

/** Where an audio state change came from. Hardware-originated changes must be adopted by the app. */
export type ChangeOrigin = 'app' | 'hardware';

export type DeviceEvent =
  | { type: 'connection'; state: ConnectionState; reason?: DisconnectReason }
  | { type: 'battery'; battery: BatteryState }
  | { type: 'lowBattery'; level: number }
  | { type: 'audio'; audio: AudioSnapshot; origin: ChangeOrigin }
  | { type: 'playback'; playback: PlaybackState; command?: 'playPause' | 'next' | 'previous' }
  | { type: 'dialRotate'; side: DialSide; channel: AudioChannel; volume: number; limited: boolean }
  | { type: 'dialPress'; side: DialSide; gesture: DialGesture; action: DialAction }
  | { type: 'dialBlocked'; side: DialSide; input: 'rotation' | 'press'; lock: DialLockMode }
  | { type: 'sources'; sources: SourceDevice[]; activeSourceId: string | null; multipoint: boolean }
  | { type: 'firmware'; status: FirmwareStatus }
  | { type: 'commandFailed'; command: string; message: string }
  | { type: 'snapshot'; snapshot: DeviceSnapshot };

export type DeviceListener = (event: DeviceEvent) => void;

/** A device discovered while scanning. */
export interface DiscoveredDevice {
  id: string;
  name: string;
  kind: SourceDeviceKind | 'headphones';
  /** Simulated signal strength, dBm */
  rssi: number;
}

export interface ScanHandle {
  stop(): void;
}

export class DeviceCommandError extends Error {
  constructor(
    public readonly command: string,
    message: string,
    public readonly code: 'notConnected' | 'timeout' | 'rejected' | 'unsupported' = 'rejected',
  ) {
    super(message);
    this.name = 'DeviceCommandError';
  }
}

export type ChannelEffectUpdate = { [K in keyof ChannelEffects]: { key: K; value: ChannelEffects[K] } }[keyof ChannelEffects];

export type { BackgroundNoiseSettings };
