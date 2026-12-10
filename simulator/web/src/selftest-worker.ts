/** Runs the firmware's built-in measurement suite on a separate WebAssembly instance. */
import { WasmInfonoDevice } from '../../../protocol/ts/wasm-device';

self.onmessage = async (e: MessageEvent) => {
  try {
    const t0 = performance.now();
    const dev = await WasmInfonoDevice.create(e.data.module as WebAssembly.Module, { sampleRate: 48000 });
    const results = dev.selfTest();
    (self as unknown as Worker).postMessage({ ok: true, results, ms: performance.now() - t0, version: dev.version });
  } catch (err) {
    (self as unknown as Worker).postMessage({ ok: false, error: String((err as Error)?.message ?? err) });
  }
};
