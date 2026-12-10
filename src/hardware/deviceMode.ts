/**
 * Which kind of device the app is talking to, persisted across launches.
 *
 *  demo     – the scripted mock device (no audio; the original app behaviour)
 *  virtual  – the real firmware compiled to WebAssembly, running on this phone (mic + demo audio)
 *  remote   – the real firmware running in a desktop simulator, reached through the relay
 *  physical – future Infono headphones over Bluetooth (no compatible hardware exists yet)
 */
import { createStore } from 'zustand/vanilla';
import type { RemoteConfig } from './transports/websocketLink';
import type { KeyValueStorage } from './storage';

export type DeviceMode = 'demo' | 'virtual' | 'remote' | 'physical';

export interface DeviceModeConfig {
  mode: DeviceMode;
  remote: RemoteConfig;
  /** Engineering Mode: reveals protocol inspection and the simulator's engineering view. */
  engineering: boolean;
}

export const DEVICE_MODE_STORAGE_KEY = 'infono.device-mode.v1';

export const DEVICE_MODE_LABELS: Record<DeviceMode, { title: string; subtitle: string }> = {
  demo: { title: 'Demo (no audio)', subtitle: 'Scripted device for exploring the app. No sound processing.' },
  virtual: {
    title: 'Virtual device',
    subtitle: 'Runs the real Infono firmware on this phone with your microphone and demo music.',
  },
  remote: {
    title: 'Remote desktop simulator',
    subtitle: 'Control the firmware running in the desktop simulator over your local network.',
  },
  physical: { title: 'Physical headphones', subtitle: 'Bluetooth. No compatible Infono hardware exists yet.' },
};

export const defaultDeviceModeConfig = (): DeviceModeConfig => ({
  mode: 'demo',
  remote: { url: '', room: 'infono', pin: '' },
  engineering: false,
});

export function parseDeviceModeConfig(raw: string | null): DeviceModeConfig {
  const base = defaultDeviceModeConfig();
  if (!raw) return base;
  try {
    const v = JSON.parse(raw) as Partial<DeviceModeConfig>;
    const mode = (['demo', 'virtual', 'remote', 'physical'] as const).includes(v.mode as DeviceMode) ? (v.mode as DeviceMode) : base.mode;
    return {
      mode,
      remote: {
        url: typeof v.remote?.url === 'string' ? v.remote.url : base.remote.url,
        room: typeof v.remote?.room === 'string' ? v.remote.room : base.remote.room,
        pin: typeof v.remote?.pin === 'string' ? v.remote.pin : '',
      },
      engineering: v.engineering === true,
    };
  } catch {
    return base;
  }
}

export function createDeviceModeStore(storage: KeyValueStorage) {
  const store = createStore<DeviceModeConfig & { loaded: boolean }>()(() => ({ ...defaultDeviceModeConfig(), loaded: false }));
  return {
    store,
    async load(): Promise<DeviceModeConfig> {
      const cfg = parseDeviceModeConfig(await storage.getItem(DEVICE_MODE_STORAGE_KEY).catch(() => null));
      store.setState({ ...cfg, loaded: true });
      return cfg;
    },
    async save(patch: Partial<DeviceModeConfig>): Promise<DeviceModeConfig> {
      const { loaded: _l, ...cur } = store.getState();
      void _l;
      const next: DeviceModeConfig = { ...cur, ...patch, remote: { ...cur.remote, ...(patch.remote ?? {}) } };
      store.setState({ ...next, loaded: true });
      await storage.setItem(DEVICE_MODE_STORAGE_KEY, JSON.stringify(next)).catch(() => undefined);
      return next;
    },
  };
}
