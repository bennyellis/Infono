import { MockInfonoDeviceAdapter } from '../src/hardware/MockInfonoDeviceAdapter';
import { MemoryStorage } from '../src/hardware/storage';
import { createAppStore } from '../src/state/createAppStore';

export function makeAdapter(storage = new MemoryStorage()) {
  return new MockInfonoDeviceAdapter({
    storage,
    thisDeviceName: 'Test phone',
    latencyMs: 0,
    autoTick: false,
    timeScale: 0,
  });
}

export async function makeStore(storage = new MemoryStorage(), adapterStorage = new MemoryStorage()) {
  const adapter = makeAdapter(adapterStorage);
  const store = createAppStore({ adapter, storage, persistDebounceMs: 0 });
  await store.getState().init();
  return { adapter, store, storage, adapterStorage };
}

/** Let queued commands, timers and promise chains run. */
export const flush = async (rounds = 6) => {
  for (let i = 0; i < rounds; i++) await new Promise((r) => setTimeout(r, 2));
};
