import type { AudioChannel, AudioSnapshot, BackgroundNoiseSettings, ChannelEffects } from '../types/audio';
import type {
  BatteryState,
  DialGesture,
  DialLockMode,
  DialSettings,
  DialSide,
  FirmwareStatus,
  HeadphoneBehavior,
  HeadphoneInfo,
  PowerSettings,
  SafetyLimits,
  SourceDevice,
} from '../types/device';
import type { DeviceListener, DeviceSnapshot, DiscoveredDevice, ScanHandle } from './types';

/**
 * Hardware abstraction layer between the Infono app and the headphones.
 *
 * The app talks ONLY to this interface. Today it is implemented by
 * MockInfonoDeviceAdapter; once the chipset, firmware and GATT/vendor protocol are
 * defined, a BluetoothInfonoDeviceAdapter implements the same contract.
 *
 * Contract notes:
 * - Every command is async and may reject with DeviceCommandError.
 * - Commands sent while disconnected reject with code "notConnected"
 *   (except connect/pair/scan/forget and snapshot reads).
 * - State changes are reported through subscribe(). Changes the hardware makes on its own
 *   (dial rotation, button presses, battery, link loss) arrive with origin "hardware".
 * - No method here assumes a particular Bluetooth profile or message format.
 */
export interface InfonoDeviceAdapter {
  /** mock = scripted demo device, virtual = firmware running on this phone, remote = firmware on a desktop simulator. */
  readonly kind: 'mock' | 'bluetooth' | 'virtual' | 'remote';

  /** Load persisted state / open the transport. Resolves with the initial snapshot. */
  init(): Promise<DeviceSnapshot>;
  /** Synchronous view of the last known device state. */
  getSnapshot(): DeviceSnapshot;
  subscribe(listener: DeviceListener): () => void;
  dispose(): void;

  // Connection & pairing (headphones ⇄ this phone)
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  scanForHeadphones(onFound: (d: DiscoveredDevice) => void): ScanHandle;
  pairHeadphones(deviceId: string): Promise<HeadphoneInfo>;
  forgetHeadphones(): Promise<void>;
  renameHeadphones(name: string): Promise<void>;

  // Information
  readBattery(): Promise<BatteryState>;
  readDeviceInfo(): Promise<HeadphoneInfo>;

  // Audio control parameters
  setVolume(channel: AudioChannel, value: number): Promise<void>;
  setMute(channel: AudioChannel, muted: boolean): Promise<void>;
  setAnc(enabled: boolean): Promise<void>;
  setChannelEffect<K extends keyof ChannelEffects>(channel: AudioChannel, key: K, value: ChannelEffects[K]): Promise<void>;
  setBackgroundNoise(settings: BackgroundNoiseSettings): Promise<void>;
  /** Apply a complete configuration in one transaction (presets, reconnection restore). */
  applyAudioSnapshot(snapshot: AudioSnapshot): Promise<void>;
  sendPlaybackCommand(command: 'playPause' | 'next' | 'previous'): Promise<void>;
  setConversationMode(enabled: boolean): Promise<void>;

  // Physical controls
  configureDials(settings: DialSettings): Promise<void>;
  setDialLock(side: DialSide, lock: DialLockMode): Promise<void>;

  // Audio sources / multipoint (devices paired to the headphones)
  setMultipoint(enabled: boolean): Promise<void>;
  scanForSources(onFound: (d: DiscoveredDevice) => void): ScanHandle;
  pairSource(device: DiscoveredDevice): Promise<SourceDevice>;
  connectSource(id: string): Promise<void>;
  disconnectSource(id: string): Promise<void>;
  renameSource(id: string, name: string): Promise<void>;
  removeSource(id: string): Promise<void>;
  setSourcePriority(orderedIds: string[]): Promise<void>;
  setActiveSource(id: string): Promise<void>;

  // Safety, power, behaviour
  configureSafetyLimits(limits: SafetyLimits): Promise<void>;
  configurePower(settings: PowerSettings): Promise<void>;
  configureBehavior(settings: HeadphoneBehavior): Promise<void>;

  // Firmware
  checkFirmware(): Promise<FirmwareStatus>;
  /** Starts download + install. Progress is reported with "firmware" events. */
  updateFirmware(): Promise<void>;

  /** Restore the headphones' own settings to factory state. */
  factoryReset(): Promise<void>;

  /** Present only on simulated hardware. Used by the developer simulator and the dial tester. */
  readonly simulator?: HardwareSimulator;

  /**
   * Stand-in for the physical dials (dial tester). Present on the mock and on firmware-backed
   * virtual / remote devices, where input goes through the firmware's own dial handling.
   */
  readonly dialInput?: DialInput;
}

export interface DialInput {
  /** Rotate by a number of detents (positive = clockwise / louder). */
  rotateDial(side: DialSide, detents: number): void;
  pressDial(side: DialSide, gesture: DialGesture): void;
}

export type FirmwareScenario = 'updateAvailable' | 'upToDate' | 'failDownload';

/** Hooks that stand in for physical events. Implemented by the mock adapter only. */
export interface HardwareSimulator {
  setBatteryLevel(level: number): void;
  setCharging(charging: boolean): void;
  simulateConnectionLoss(): void;
  simulateReconnect(): void;
  /** Rotate a dial by a number of detents (positive = clockwise / louder). */
  rotateDial(side: DialSide, detents: number): void;
  pressDial(side: DialSide, gesture: DialGesture): void;
  simulateSourceConnect(id: string): void;
  setFirmwareScenario(scenario: FirmwareScenario): void;
  /** The next n commands fail with a simulated transport error. */
  failNextCommands(n: number): void;
  setLatency(ms: number): void;
  getLatency(): number;
  getFirmwareScenario(): FirmwareScenario;
  /** Advance the simulated clock (battery drain, auto-off). */
  advanceTime(ms: number): void;
}
