/**
 * Host wrapper for the WebAssembly build of the Infono firmware core
 * (platforms/wasm -> simulator/web/firmware/infono.wasm).
 *
 * Used by: the web simulator's AudioWorklet, the companion app's Virtual Device
 * (WebView), Node integration tests. It exposes the firmware exactly as the
 * headphones will: audio in/out plus protocol frames per session.
 */
import type { Transport } from './infono-protocol';

export interface WasmStorage {
  read(key: number): Uint8Array | null;
  write(key: number, data: Uint8Array): boolean;
}

export interface WasmDeviceOptions {
  sampleRate: number;
  storage?: WasmStorage;
  onMediaCommand?: (cmd: 'playPause' | 'next' | 'previous') => void;
  onLog?: (level: number, msg: string) => void;
}

export interface SelfTestResult { name: string; unit: string; measured: number; lo: number; hi: number; passed: boolean }


type Exports = {
  memory: WebAssembly.Memory;
  infono_wasm_init(sr: number): number;
  infono_wasm_instance_size(): number;
  infono_wasm_ptr(which: number): number;
  infono_wasm_io_frames(): number;
  infono_wasm_process(frames: number, flags: number): void;
  infono_wasm_tick(now: number): void;
  infono_wasm_handle_frame(session: number, len: number): void;
  infono_wasm_session_open(s: number, auth: number): void;
  infono_wasm_session_close(s: number): void;
  infono_wasm_set_secret(len: number): void;
  infono_wasm_param_set(id: number, v: number): number;
  infono_wasm_param_get(id: number): number;
  infono_wasm_dial_rotate(side: number, det: number): void;
  infono_wasm_dial_press(side: number, now: number): void;
  infono_wasm_telemetry(): number;
  infono_wasm_set_tap(slot: number, src: number): void;
  infono_wasm_read_tap(slot: number, n: number): number;
  infono_wasm_report_xruns(u: number, o: number): void;
  infono_wasm_set_sample_rate(sr: number): number;
  infono_wasm_param_count(): number;
  infono_wasm_param_info(i: number): number;
  infono_wasm_version(): number;
  infono_wasm_selftest(): number;
  infono_wasm_results(): number;
};

/** Byte layout of infono_telemetry (see firmware/include/infono/infono.h). */
export interface RawTelemetry {
  seq: number;
  sampleRate: number;
  channels: { inPeak: number; inRms: number; outPeak: number; outRms: number; gateGain: number; gateOpen: boolean; compGrDb: number; limiterGrDb: number; pitchRatio: number; effectiveGain: number }[];
  drivers: { peak: number; rms: number; peakHold: number; gainDb: number; clipCount: number; muted: boolean; soloed: boolean; audible: boolean; inverted: boolean }[];
  monPeak: [number, number];
  monRms: [number, number];
  masterGrDb: number;
  masterLimitedSamples: number;
  flags: number;
  ancModelAttenDb: [number, number, number];
  ancResidualRms: number;
  bgRms: number;
  latencyMs: number;
  xoFreq: [[number, number], [number, number]];
  xrunUnderruns: number;
  xrunOverruns: number;
}

export class WasmInfonoDevice {
  private ex!: Exports;
  private io!: { envL: Float32Array; envR: Float32Array; musL: Float32Array; musR: Float32Array; monL: Float32Array; monR: Float32Array; drivers: Float32Array[]; rx: Uint8Array; tap: Float32Array; telemetry: number };
  private sessions = new Map<number, (f: Uint8Array) => void>();
  readonly maxFrames: number = 1024;
  private startMs = Date.now();

  static async create(wasm: BufferSource | WebAssembly.Module, opts: WasmDeviceOptions): Promise<WasmInfonoDevice> {
    const dev = new WasmInfonoDevice();
    await dev.instantiate(wasm, opts);
    return dev;
  }

  private async instantiate(wasm: BufferSource | WebAssembly.Module, opts: WasmDeviceOptions) {
    const self = this;
    const mem = () => new Uint8Array(this.ex.memory.buffer);
    const imports = {
      env: {
        host_send_frame(session: number, ptr: number, len: number) {
          const frame = mem().slice(ptr, ptr + len);
          self.sessions.get(session)?.(frame);
        },
        host_storage_read(key: number, ptr: number, cap: number) {
          const d = opts.storage?.read(key);
          if (!d || d.length > cap) return 0;
          mem().set(d, ptr);
          return d.length;
        },
        host_storage_write(key: number, ptr: number, len: number) {
          return opts.storage?.write(key, mem().slice(ptr, ptr + len)) ? 1 : 0;
        },
        host_random(ptr: number, len: number) {
          const b = new Uint8Array(len);
          const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => void } }).crypto;
          if (c?.getRandomValues) c.getRandomValues(b);
          else for (let i = 0; i < len; i++) b[i] = (Math.random() * 256) | 0;  // fallback: not cryptographically strong
          mem().set(b, ptr);
        },
        host_media(cmd: number) { opts.onMediaCommand?.((['playPause', 'next', 'previous'] as const)[cmd] ?? 'playPause'); },
        host_log(level: number, ptr: number) { opts.onLog?.(level, self.cstr(ptr)); },
      },
    };
    const result = wasm instanceof WebAssembly.Module
      ? await WebAssembly.instantiate(wasm, imports)
      : (await WebAssembly.instantiate(wasm, imports)).instance;
    this.ex = (result as WebAssembly.Instance).exports as unknown as Exports;
    const rc = this.ex.infono_wasm_init(opts.sampleRate);
    if (rc !== 0) throw new Error(`Infono firmware init failed (${rc})`);
    (this as { maxFrames: number }).maxFrames = this.ex.infono_wasm_io_frames();
    this.bindViews();
  }

  private bindViews() {
    const b = this.ex.memory.buffer, n = this.maxFrames, p = (i: number) => this.ex.infono_wasm_ptr(i);
    this.io = {
      envL: new Float32Array(b, p(0), n), envR: new Float32Array(b, p(1), n),
      musL: new Float32Array(b, p(2), n), musR: new Float32Array(b, p(3), n),
      monL: new Float32Array(b, p(4), n), monR: new Float32Array(b, p(5), n),
      rx: new Uint8Array(b, p(6), 2048), tap: new Float32Array(b, p(7), 2048), telemetry: p(8),
      drivers: Array.from({ length: 12 }, (_, d) => new Float32Array(b, p(9 + d), n)),
    };
  }

  private cstr(ptr: number): string {
    const m = new Uint8Array(this.ex.memory.buffer);
    let e = ptr; while (m[e]) e++;
    return new TextDecoder().decode(m.subarray(ptr, e));
  }

  get version(): string { return this.cstr(this.ex.infono_wasm_version()); }
  /** Views into firmware I/O memory. Write inputs, call process(), read outputs. */
  get buffers() { return this.io; }

  /**
   * Processes `frames` (<= maxFrames) from the input buffers into the monitor
   * (and optionally the 12 driver) buffers.
   */
  process(frames: number, opts: { env: boolean; music: boolean; drivers: boolean }) {
    this.ex.infono_wasm_process(frames, (opts.env ? 1 : 0) | (opts.music ? 2 : 0) | (opts.drivers ? 4 : 0));
  }

  tick(nowMs = Date.now() - this.startMs) { this.ex.infono_wasm_tick(nowMs >>> 0); }

  /** Opens a protocol session and returns a Transport bound to it. */
  openSession(session: number, requiresAuth = false): Transport {
    this.ex.infono_wasm_session_open(session, requiresAuth ? 1 : 0);
    let cb: ((f: Uint8Array) => void) | null = null;
    const queue: Uint8Array[] = [];
    this.sessions.set(session, (f) => { if (cb) cb(f); else queue.push(f); });
    return {
      send: (frame) => this.deliver(session, frame),
      onFrame: (fn) => { cb = fn; queue.splice(0).forEach(fn); },
      close: () => { this.ex.infono_wasm_session_close(session); this.sessions.delete(session); },
    };
  }

  /** Feeds one raw frame from a remote transport into the firmware. */
  deliver(session: number, frame: Uint8Array) {
    if (frame.length > this.io.rx.length) return;
    if (this.io.rx.buffer !== this.ex.memory.buffer) this.bindViews();
    this.io.rx.set(frame);
    this.ex.infono_wasm_handle_frame(session, frame.length);
  }

  setPairingSecret(secret: Uint8Array) { this.io.rx.set(secret.subarray(0, 32)); this.ex.infono_wasm_set_secret(Math.min(32, secret.length)); }
  setParam(id: number, v: number) { return this.ex.infono_wasm_param_set(id, v); }
  getParam(id: number) { return this.ex.infono_wasm_param_get(id); }
  dialRotate(side: 0 | 1, detents: number) { this.ex.infono_wasm_dial_rotate(side, detents); }
  dialPress(side: 0 | 1, nowMs = Date.now() - this.startMs) { this.ex.infono_wasm_dial_press(side, nowMs >>> 0); }
  reportXruns(under: number, over: number) { this.ex.infono_wasm_report_xruns(under, over); }
  setTap(slot: number, source: number) { this.ex.infono_wasm_set_tap(slot, source); }
  /** Most recent n samples of a tap slot (copy). */
  readTap(slot: number, n = 2048): Float32Array { const k = this.ex.infono_wasm_read_tap(slot, n); return this.io.tap.slice(0, k); }

  /** Full-resolution telemetry straight from the engine (richer than the protocol's compact block). */
  readTelemetry(): RawTelemetry | null {
    if (!this.ex.infono_wasm_telemetry()) return null;
    const dv = new DataView(this.ex.memory.buffer, this.io.telemetry);
    let o = 0;
    const f = () => { const v = dv.getFloat32(o, true); o += 4; return v; };
    const u = () => { const v = dv.getUint32(o, true); o += 4; return v; };
    const seq = u(); u(); const sampleRate = f(); u();
    const channels = [0, 1].map(() => {
      const c = { inPeak: f(), inRms: f(), outPeak: f(), outRms: f(), gateGain: f(), gateOpen: f() > 0.5, compGrDb: f(), limiterGrDb: f(), pitchRatio: f(), effectiveGain: f() };
      return c;
    });
    const drivers = Array.from({ length: 12 }, () => {
      const peak = f(), rms = f(), peakHold = f(), gainDb = f(), clipCount = u(), flags = u();
      return { peak, rms, peakHold, gainDb, clipCount, muted: !!(flags & 1), soloed: !!(flags & 2), audible: !!(flags & 4), inverted: !!(flags & 8) };
    });
    const monPeak: [number, number] = [f(), f()];
    const monRms: [number, number] = [f(), f()];
    const masterGrDb = f(), masterLimitedSamples = u(), flags = u();
    const ancModelAttenDb: [number, number, number] = [f(), f(), f()];
    const ancResidualRms = f(), bgRms = f(), latencyMs = f();
    const xoFreq: [[number, number], [number, number]] = [[f(), f()], [f(), f()]];
    const xrunUnderruns = u(), xrunOverruns = u();
    return { seq, sampleRate, channels, drivers, monPeak, monRms, masterGrDb, masterLimitedSamples, flags, ancModelAttenDb, ancResidualRms, bgRms, latencyMs, xoFreq, xrunUnderruns, xrunOverruns };
  }

  /** Runs the firmware's built-in measurement suite on a scratch instance. */
  selfTest(): SelfTestResult[] {
    const n = this.ex.infono_wasm_selftest();
    const base = this.ex.infono_wasm_results();
    const dv = new DataView(this.ex.memory.buffer);
    const out: SelfTestResult[] = [];
    for (let i = 0; i < n; i++) {
      const o = base + i * 24;
      out.push({
        name: this.cstr(dv.getUint32(o, true)), unit: this.cstr(dv.getUint32(o + 4, true)),
        measured: dv.getFloat32(o + 8, true), lo: dv.getFloat32(o + 12, true), hi: dv.getFloat32(o + 16, true),
        passed: dv.getInt32(o + 20, true) !== 0,
      });
    }
    return out;
  }
}

/** Tap sources (infono_tap_source). */
export const TapSource = {
  ENV_IN: 0, ENV_PRE_PITCH: 1, ENV_POST_PITCH: 2, ENV_OUT: 3,
  MUS_IN: 4, MUS_PRE_PITCH: 5, MUS_POST_PITCH: 6, MUS_OUT: 7,
  MON_L: 8, MON_R: 9, DRIVER_0: 16,
} as const;
