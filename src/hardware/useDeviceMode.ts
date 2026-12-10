import { useStore } from 'zustand';
import { deviceMode } from './index';
import type { DeviceModeConfig } from './deviceMode';

export function useDeviceMode<T>(selector: (s: DeviceModeConfig & { loaded: boolean }) => T): T {
  return useStore(deviceMode.store, selector);
}
