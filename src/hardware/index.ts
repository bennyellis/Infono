import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { virtualBridge } from '../virtual/bridge';
import { createPhysicalPlaceholderAdapter } from './BluetoothInfonoDeviceAdapter';
import { createDeviceModeStore, type DeviceMode, type DeviceModeConfig } from './deviceMode';
import { FirmwareInfonoDeviceAdapter } from './FirmwareInfonoDeviceAdapter';
import type { InfonoDeviceAdapter } from './InfonoDeviceAdapter';
import { MockInfonoDeviceAdapter } from './MockInfonoDeviceAdapter';
import { SwitchableDeviceAdapter } from './SwitchableDeviceAdapter';
import { openWebSocketLink } from './transports/websocketLink';

export type { InfonoDeviceAdapter, HardwareSimulator, FirmwareScenario, DialInput } from './InfonoDeviceAdapter';
export type { DeviceMode, DeviceModeConfig } from './deviceMode';
export { DEVICE_MODE_LABELS } from './deviceMode';
export { FirmwareInfonoDeviceAdapter } from './FirmwareInfonoDeviceAdapter';
export * from './types';

const isIos = Platform.OS === 'ios';
const thisDeviceName = isIos ? 'iPhone' : Platform.OS === 'android' ? 'Android phone' : 'This device';

/** Persisted device-mode selection (Settings › Device Mode). */
export const deviceMode = createDeviceModeStore(AsyncStorage);

export function createAdapterForMode(cfg: DeviceModeConfig): InfonoDeviceAdapter {
  switch (cfg.mode) {
    case 'virtual':
      return new FirmwareInfonoDeviceAdapter({
        kind: 'virtual',
        displayName: 'Infono Virtual Device',
        thisDeviceName,
        storage: AsyncStorage,
        openLink: () => virtualBridge.openLink(20000),
        mediaControl: (cmd) => virtualBridge.send({ t: 'media', cmd }),
      });
    case 'remote':
      return new FirmwareInfonoDeviceAdapter({
        kind: 'remote',
        displayName: 'Infono Desktop Simulator',
        thisDeviceName,
        storage: AsyncStorage,
        openLink: () => openWebSocketLink(cfg.remote),
        reconnectDelaysMs: [2000, 5000, 10000],
      });
    case 'physical':
      return createPhysicalPlaceholderAdapter();
    case 'demo':
    default:
      return new MockInfonoDeviceAdapter({ storage: AsyncStorage, thisDeviceName, thisDeviceKind: 'phone', latencyMs: 90 });
  }
}

/** Loads the persisted mode, then initialises the matching device. */
class ModeAwareAdapter extends SwitchableDeviceAdapter {
  async init() {
    const cfg = await deviceMode.load();
    if (cfg.mode !== 'demo') this.replaceUninitialised(createAdapterForMode(cfg));
    return super.init();
  }
}

/**
 * Single adapter instance for the whole app. Its underlying device follows the selected
 * device mode; the default (Demo) never touches the phone's Bluetooth stack or microphone.
 */
let adapter: SwitchableDeviceAdapter | null = null;

export function getDeviceAdapter(): SwitchableDeviceAdapter {
  if (!adapter) {
    adapter = new ModeAwareAdapter(createAdapterForMode({ mode: 'demo', remote: { url: '', room: '', pin: '' }, engineering: false }));
  }
  return adapter;
}

/** Switches device mode (persisted). The store reconnects and restores settings automatically. */
export async function setDeviceMode(patch: Partial<DeviceModeConfig>): Promise<void> {
  const prev = deviceMode.store.getState();
  const next = await deviceMode.save(patch);
  const needsSwitch = next.mode !== prev.mode || (next.mode === 'remote' && JSON.stringify(next.remote) !== JSON.stringify(prev.remote));
  if (needsSwitch) await getDeviceAdapter().switchTo(createAdapterForMode(next));
}

export function currentDeviceMode(): DeviceMode {
  return deviceMode.store.getState().mode;
}
