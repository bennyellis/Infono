import type {
  DialSettings,
  FirmwareStatus,
  HeadphoneBehavior,
  HeadphoneInfo,
  PowerSettings,
  SafetyLimits,
  SourceDevice,
} from '../types/device';

export const SIMULATED_FIRMWARE_VERSION = '0.9.0';
export const SIMULATED_FIRMWARE_UPDATE = '0.9.1';

export const defaultDialSettings = (): DialSettings => ({
  left: { single: 'muteChannel', double: 'toggleAnc', lock: 'unlocked' },
  right: { single: 'muteChannel', double: 'playPause', lock: 'unlocked' },
  sensitivity: 'medium',
});

export const defaultSafetyLimits = (): SafetyLimits => ({
  maxMusicVolume: 100,
  maxEnvironmentVolume: 100,
  suddenSoundProtection: true,
});

export const defaultPowerSettings = (): PowerSettings => ({
  autoOffMinutes: 30,
  batteryOptimization: false,
  chargeLimit: 100,
  lowBatteryAlerts: true,
  lowBatteryThreshold: 20,
});

export const defaultBehavior = (): HeadphoneBehavior => ({
  voicePrompts: true,
  promptLanguage: 'en',
  indicatorLights: 'on',
});

export const defaultHeadphoneInfo = (): HeadphoneInfo => ({
  id: 'infono-sim-0001',
  name: 'Infono Headphones',
  model: 'Infono (model name to be confirmed)',
  serialNumber: 'SIM-0001-DEMO',
  firmwareVersion: SIMULATED_FIRMWARE_VERSION,
  hardwareRevision: 'Simulated — no hardware attached',
});

export const defaultFirmwareStatus = (version = SIMULATED_FIRMWARE_VERSION): FirmwareStatus => ({
  phase: 'idle',
  currentVersion: version,
  available: null,
  progress: 0,
  error: null,
});

export const defaultSources = (thisDeviceName: string, thisDeviceKind: SourceDevice['kind'] = 'phone'): SourceDevice[] => [
  { id: 'src-this', name: thisDeviceName, kind: thisDeviceKind, connected: true, isThisDevice: true },
  { id: 'src-macbook', name: 'MacBook', kind: 'laptop', connected: false, isThisDevice: false },
  { id: 'src-ipad', name: 'iPad', kind: 'tablet', connected: false, isThisDevice: false },
];
