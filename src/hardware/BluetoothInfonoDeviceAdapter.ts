import { clone, defaultAudioSnapshot } from '../audio/defaults';
import { defaultBehavior, defaultDialSettings, defaultPowerSettings, defaultSafetyLimits } from './deviceDefaults';
import type { InfonoDeviceAdapter } from './InfonoDeviceAdapter';
import type { DeviceSnapshot } from './types';
import { DeviceCommandError } from './types';

/**
 * Placeholder for the production Bluetooth adapter.
 *
 * Deliberately NOT implemented: the headphone chipset, firmware and control protocol
 * have not been chosen yet, so no transport, service UUIDs or message format is assumed.
 * See docs/BLUETOOTH_INTEGRATION.md for the integration plan and the checklist of
 * decisions the hardware team needs to make first.
 *
 * When implementing, keep the class signature `implements InfonoDeviceAdapter` and
 * switch the factory in src/hardware/index.ts. No UI or store code should need to change.
 */
export function createBluetoothAdapter(): InfonoDeviceAdapter {
  throw new DeviceCommandError(
    'createBluetoothAdapter',
    'The Bluetooth adapter is not available until the Infono hardware protocol is defined.',
    'unsupported',
  );
}

/**
 * What "Physical device" mode uses until compatible hardware exists: an adapter that
 * reports, truthfully, that no Infono headphones are paired and none can be found.
 * It never simulates a successful connection.
 */
export function createPhysicalPlaceholderAdapter(): InfonoDeviceAdapter {
  const unavailable = (name: string) =>
    new DeviceCommandError(name, 'No compatible Infono headphones exist yet. Physical device mode activates once hardware is available.', 'unsupported');
  const snapshot: DeviceSnapshot = {
    paired: false,
    connection: 'disconnected',
    info: {
      id: 'none',
      name: 'Infono Headphones',
      model: 'Not available yet',
      serialNumber: '—',
      firmwareVersion: '—',
      hardwareRevision: 'No hardware',
    },
    battery: { level: 0, charging: false, known: false },
    audio: defaultAudioSnapshot(),
    playback: 'paused',
    dials: defaultDialSettings(),
    safety: defaultSafetyLimits(),
    power: defaultPowerSettings(),
    behavior: defaultBehavior(),
    multipoint: false,
    sources: [],
    activeSourceId: null,
    firmware: { phase: 'idle', currentVersion: '—', available: null, progress: 0, error: null },
    conversationMode: false,
  };
  const fail = (name: string) => async (): Promise<never> => {
    throw unavailable(name);
  };
  return {
    kind: 'bluetooth',
    init: async () => clone(snapshot),
    getSnapshot: () => clone(snapshot),
    subscribe: () => () => undefined,
    dispose: () => undefined,
    connect: fail('connect'),
    disconnect: async () => undefined,
    // Scanning finds nothing: there is no hardware to find.
    scanForHeadphones: () => ({ stop: () => undefined }),
    pairHeadphones: fail('pairHeadphones'),
    forgetHeadphones: async () => undefined,
    renameHeadphones: fail('renameHeadphones'),
    readBattery: fail('readBattery'),
    readDeviceInfo: async () => clone(snapshot.info),
    setVolume: fail('setVolume'),
    setMute: fail('setMute'),
    setAnc: fail('setAnc'),
    setChannelEffect: fail('setChannelEffect'),
    setBackgroundNoise: fail('setBackgroundNoise'),
    applyAudioSnapshot: fail('applyAudioSnapshot'),
    sendPlaybackCommand: fail('sendPlaybackCommand'),
    setConversationMode: fail('setConversationMode'),
    configureDials: fail('configureDials'),
    setDialLock: fail('setDialLock'),
    setMultipoint: fail('setMultipoint'),
    scanForSources: () => ({ stop: () => undefined }),
    pairSource: fail('pairSource'),
    connectSource: fail('connectSource'),
    disconnectSource: fail('disconnectSource'),
    renameSource: fail('renameSource'),
    removeSource: fail('removeSource'),
    setSourcePriority: fail('setSourcePriority'),
    setActiveSource: fail('setActiveSource'),
    configureSafetyLimits: fail('configureSafetyLimits'),
    configurePower: fail('configurePower'),
    configureBehavior: fail('configureBehavior'),
    checkFirmware: fail('checkFirmware'),
    updateFirmware: fail('updateFirmware'),
    factoryReset: fail('factoryReset'),
  };
}
