import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import type { InfonoDeviceAdapter } from './InfonoDeviceAdapter';
import { MockInfonoDeviceAdapter } from './MockInfonoDeviceAdapter';

export type { InfonoDeviceAdapter, HardwareSimulator, FirmwareScenario } from './InfonoDeviceAdapter';
export * from './types';

/**
 * Single adapter instance for the whole app.
 * Mock mode never touches the phone's real Bluetooth stack.
 */
let adapter: InfonoDeviceAdapter | null = null;

export const HARDWARE_MODE: 'mock' | 'bluetooth' = 'mock';

export function getDeviceAdapter(): InfonoDeviceAdapter {
  if (!adapter) {
    const isIos = Platform.OS === 'ios';
    adapter = new MockInfonoDeviceAdapter({
      storage: AsyncStorage,
      thisDeviceName: isIos ? 'iPhone' : 'Android phone',
      thisDeviceKind: 'phone',
      latencyMs: 90,
    });
  }
  return adapter;
}
