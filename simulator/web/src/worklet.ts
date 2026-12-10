/**
 * AudioWorklet host for the Infono firmware core (WebAssembly).
 * input 0 = environmental audio (microphone / scene), input 1 = music / device audio,
 * output 0 = stereo monitoring downmix. Everything else crosses the MessagePort:
 * protocol frames per session, raw telemetry snapshots, diagnostic taps.
 */
// ---- polyfills: AudioWorkletGlobalScope lacks some Web APIs in some browsers
const g = globalThis as unknown as Record<string, unknown>;
if (!g.TextDecoder) {
  g.TextDecoder = class { decode(b?: Uint8Array) { let s = ''; if (b) for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return s; } };
}
if (!g.TextEncoder) {
  g.TextEncoder = class { encode(s = '') { const o = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i) & 255; return o; } };
}
let randomPool: Uint8Array = new Uint8Array(0), randomPos = 0;
if (!(g.crypto as { getRandomValues?: unknown } | undefined)?.getRandomValues) {
  // Seeded from the main thread's crypto.getRandomValues (see 'init' / 'random').
  g.crypto = {
    getRandomValues(a: Uint8Array) {
      for (let i = 0; i < a.length; i++) {
        if (randomPos >= randomPool.length) { a[i] = (Math.random() * 256) | 0; continue; }
        a[i] = randomPool[randomPos++];
      }
      return a;
    },
  };
}

import { WasmInfonoDevice } from '../../../protocol/ts/wasm-device';

declare const sampleRate: number;
declare const currentTime: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor { readonly port: MessagePort; constructor(); }

const now = (): number => {
  const p = (globalThis as { performance?: { now(): number } }).performance;
  return p ? p.now() : Date.now();
};
// One monotonic control clock for every firmware tick / dial timestamp.
const clockStart = Date.now();
const clock = () => Date.now() - clockStart;
const HIGH_RES_TIMER = !!(globalThis as { performance?: unknown }).performance;

class InfonoProcessor extends AudioWorkletProcessor {
  private dev: WasmInfonoDevice | null = null;
  private sessions = new Map<number, { close?: () => void }>();
  private lastTick = 0;
  private lastTelem = 0;
  private perf = { ema: 0, max: 0, maxWin: 0, over: 0, totalQuanta: 0, totalOver: 0, winStart: 0 };
  private envPresent = false;
  private audioRunning = false;
  private musPresent = false;

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent) => this.onMessage(e.data);
  }

  private async onMessage(m: { t: string; [k: string]: unknown }) {
    try {
      switch (m.t) {
        case 'init': {
          randomPool = (m.random as Uint8Array) ?? randomPool; randomPos = 0;
          const stored = (m.storage ?? {}) as Record<number, Uint8Array>;
          this.dev = await WasmInfonoDevice.create(m.module as WebAssembly.Module, {
            sampleRate,
            storage: {
              read: (k) => stored[k] ?? null,
              write: (k, d) => { stored[k] = d; this.port.postMessage({ t: 'store', key: k, b: d }); return true; },
            },
            onMediaCommand: (cmd) => this.port.postMessage({ t: 'media', cmd }),
            onLog: (level, msg) => this.port.postMessage({ t: 'log', level, msg }),
          });
          this.port.postMessage({ t: 'ready', version: this.dev.version, sampleRate, highResTimer: HIGH_RES_TIMER, maxFrames: this.dev.maxFrames });
          break;
        }
        case 'random': randomPool = m.b as Uint8Array; randomPos = 0; break;
        case 'open': {
          const s = m.s as number;
          const tr = this.dev!.openSession(s, !!m.auth);
          tr.onFrame((b) => this.port.postMessage({ t: 'frame', s, b }));
          this.sessions.set(s, tr);
          break;
        }
        case 'close': this.sessions.get(m.s as number)?.close?.(); this.sessions.delete(m.s as number); break;
        case 'frame': this.dev?.tick(clock()); this.dev?.deliver(m.s as number, m.b as Uint8Array); break;
        case 'secret': this.dev?.setPairingSecret(m.b as Uint8Array); break;
        case 'dial': {  // direct encoder input path used for press timing (equivalent to DIAL_INPUT)
          if (m.kind === 'rotate') this.dev?.dialRotate(m.side as 0 | 1, m.detents as number);
          else this.dev?.dialPress(m.side as 0 | 1, clock());
          break;
        }
        case 'taps': {
          const srcs = m.sources as number[];
          const n = (m.n as number) ?? 2048;
          const out: Float32Array[] = [];
          srcs.forEach((src, slot) => { this.dev!.setTap(slot, src); });
          // taps fill during subsequent quanta; return what's there now (callers poll)
          for (let slot = 0; slot < srcs.length; slot++) out.push(this.dev!.readTap(slot, n));
          this.port.postMessage({ t: 'tapdata', id: m.id, data: out }, out.map((a) => a.buffer));
          break;
        }
        case 'tick': this.dev?.tick(clock()); break;
        case 'perf-reset': this.perf = { ema: 0, max: 0, maxWin: 0, over: 0, totalQuanta: 0, totalOver: 0, winStart: 0 }; break;
      }
    } catch (err) {
      this.port.postMessage({ t: 'error', msg: String((err as Error)?.message ?? err) });
    }
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const dev = this.dev;
    const out = outputs[0];
    if (!dev) { for (const ch of out) ch.fill(0); return true; }
    const io = dev.buffers;
    const n = out[0]?.length ?? 128;
    const env = inputs[0], mus = inputs[1];
    this.envPresent = !!(env && env.length);
    this.musPresent = !!(mus && mus.length);
    if (this.envPresent) { io.envL.set(env[0]); io.envR.set(env[1] ?? env[0]); }
    if (this.musPresent) { io.musL.set(mus[0]); io.musR.set(mus[1] ?? mus[0]); }
    const t0 = now();
    dev.process(n, { env: this.envPresent, music: this.musPresent, drivers: false });
    const dt = now() - t0;
    out[0]?.set(io.monL.subarray(0, n));
    out[1]?.set(io.monR.subarray(0, n));
    const budget = (n / sampleRate) * 1000;
    const p = this.perf;
    // Exponential average over ~1000 quanta: unbiased even with a 1 ms timer.
    p.ema = p.totalQuanta ? p.ema + (dt - p.ema) * 0.001 : dt; p.totalQuanta++;
    if (dt > p.maxWin) p.maxWin = dt;
    if (dt > budget) { p.over++; p.totalOver++; }
    const ms = currentTime * 1000;
    if (ms - this.lastTick >= 10) { dev.tick(clock()); this.lastTick = ms; }
    this.audioRunning = true;
    if (ms - this.lastTelem >= 33) {
      this.lastTelem = ms;
      const tel = dev.readTelemetry();
      this.port.postMessage({
        t: 'telem', tel,
        perf: { avgMs: p.ema, maxMs: p.max, budgetMs: budget, overInWindow: p.over, totalQuanta: p.totalQuanta, totalOver: p.totalOver, quantum: n, highResTimer: HIGH_RES_TIMER },
        inputs: { env: this.envPresent, music: this.musPresent },
      });
      p.over = 0;
      if (ms - p.winStart >= 1000) { p.max = p.maxWin; p.maxWin = 0; p.winStart = ms; }
    }
    return true;
  }
}

registerProcessor('infono-firmware', InfonoProcessor);
