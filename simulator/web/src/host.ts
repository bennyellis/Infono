/**
 * Main-thread host: AudioContext + firmware AudioWorklet, input routing, protocol
 * sessions (UI, embedded app, remote clients) and telemetry fan-out.
 */
import { InfonoClient, Transport } from '../../../protocol/ts/infono-protocol';
import type { RawTelemetry } from '../../../protocol/ts/wasm-device';

export interface PerfStats { avgMs: number; maxMs: number; budgetMs: number; overInWindow: number; totalQuanta: number; totalOver: number; quantum: number; highResTimer: boolean }
export interface TelemetryMsg { tel: RawTelemetry | null; perf: PerfStats; inputs: { env: boolean; music: boolean } }

const b64 = {
  enc(b: Uint8Array) { let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); },
  dec(s: string) { const r = atob(s), o = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; },
};
export { b64 };

function loadStorage(): Record<number, Uint8Array> {
  const out: Record<number, Uint8Array> = {};
  try {
    for (const k of [1, 2]) { const v = localStorage.getItem(`infono.fw.${k}`); if (v) out[k] = b64.dec(v); }
  } catch { /* storage unavailable (private mode / sandbox) */ }
  return out;
}

export class SimHost {
  ctx!: AudioContext;
  node!: AudioWorkletNode;
  envBus!: GainNode;
  musBus!: GainNode;
  analyserOut!: AnalyserNode;
  client!: InfonoClient;
  version = '';
  sampleRate = 0;
  highResTimer = false;
  private frameHandlers = new Map<number, (b: Uint8Array) => void>();
  private telemListeners = new Set<(m: TelemetryMsg) => void>();
  private tapWaiters = new Map<number, (d: Float32Array[]) => void>();
  private tapId = 1;
  lastTelemetry: TelemetryMsg | null = null;
  onMedia?: (cmd: string) => void;
  onLog?: (level: number, msg: string) => void;
  onTrace?: (dir: 'tx' | 'rx', session: number, frame: Uint8Array) => void;

  async init(wasmUrlOrBytes: string | Uint8Array, workletUrl: string): Promise<void> {
    const Ctx = (window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext);
    this.ctx = new Ctx({ latencyHint: 'interactive' });
    const bytes = typeof wasmUrlOrBytes === 'string' ? new Uint8Array(await (await fetch(wasmUrlOrBytes)).arrayBuffer()) : wasmUrlOrBytes;
    const module = await WebAssembly.compile(bytes as Uint8Array<ArrayBuffer>);
    await this.ctx.audioWorklet.addModule(workletUrl);
    this.node = new AudioWorkletNode(this.ctx, 'infono-firmware', {
      numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [2],
      channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers',
    });
    this.envBus = this.ctx.createGain();
    this.musBus = this.ctx.createGain();
    this.envBus.connect(this.node, 0, 0);
    this.musBus.connect(this.node, 0, 1);
    this.analyserOut = this.ctx.createAnalyser();
    this.analyserOut.fftSize = 2048;
    this.node.connect(this.ctx.destination);
    this.node.connect(this.analyserOut);
    const ready = new Promise<void>((resolve, reject) => {
      this.node.port.onmessage = (e) => {
        const m = e.data;
        switch (m.t) {
          case 'ready': this.version = m.version; this.sampleRate = m.sampleRate; this.highResTimer = m.highResTimer; resolve(); break;
          case 'error': console.warn('[firmware]', m.msg); reject(new Error(m.msg)); break;
          case 'frame': this.onTrace?.('rx', m.s, m.b); this.frameHandlers.get(m.s)?.(m.b); break;
          case 'telem': this.lastTelemetry = m; this.telemListeners.forEach((f) => f(m)); break;
          case 'tapdata': this.tapWaiters.get(m.id)?.(m.data); this.tapWaiters.delete(m.id); break;
          case 'store': try { localStorage.setItem(`infono.fw.${m.key}`, b64.enc(m.b)); } catch { /* ignore */ } break;
          case 'media': this.onMedia?.(m.cmd); break;
          case 'log': this.onLog?.(m.level, m.msg); break;
        }
      };
    });
    const random = new Uint8Array(4096); crypto.getRandomValues(random);
    this.node.port.postMessage({ t: 'init', module, storage: loadStorage(), random });
    // Firmware instantiation needs the audio thread; nudge a suspended context once.
    const timeout = new Promise<void>((_, rej) => setTimeout(() => rej(new Error('firmware did not start (audio thread suspended?)')), 8000));
    await Promise.race([ready, timeout]);
    setInterval(() => { const r = new Uint8Array(1024); crypto.getRandomValues(r); this.node.port.postMessage({ t: 'random', b: r }); }, 30000);
    // Control-loop tick while the audio thread is not rendering (suspended context):
    // keeps dial double-press windows and debounced persistence advancing.
    const t0 = performance.now();
    setInterval(() => { if (this.ctx.state !== 'running') this.node.port.postMessage({ t: 'tick' }); }, 10);
    void t0;
    this.client = new InfonoClient(this.openSession(0, false));
    this.client.onTrace = (dir, f) => { if (dir === 'tx') this.onTrace?.(dir, 0, f); };
    await this.client.connect();
    await this.client.setNotify(0, true);
  }

  /** Opens a firmware session; frames from the firmware go to the returned transport. */
  openSession(s: number, auth: boolean): Transport {
    this.node.port.postMessage({ t: 'open', s, auth });
    let cb: ((b: Uint8Array) => void) | null = null;
    const q: Uint8Array[] = [];
    this.frameHandlers.set(s, (b) => (cb ? cb(b) : q.push(b)));
    return {
      send: (frame) => { if (s !== 0) this.onTrace?.('tx', s, frame); this.node.port.postMessage({ t: 'frame', s, b: frame }); },
      onFrame: (f) => { cb = f; q.splice(0).forEach(f); },
      close: () => { this.node.port.postMessage({ t: 'close', s }); this.frameHandlers.delete(s); },
    };
  }

  setPairingSecret(secret: Uint8Array) { this.node.port.postMessage({ t: 'secret', b: secret }); }
  onTelemetry(f: (m: TelemetryMsg) => void) { this.telemListeners.add(f); return () => this.telemListeners.delete(f); }

  readTaps(sources: number[], n = 2048): Promise<Float32Array[]> {
    const id = this.tapId++;
    return new Promise((resolve) => {
      this.tapWaiters.set(id, resolve);
      this.node.port.postMessage({ t: 'taps', id, sources, n });
      setTimeout(() => { if (this.tapWaiters.delete(id)) resolve([]); }, 500);
    });
  }

  async resume() { if (this.ctx.state !== 'running') await this.ctx.resume(); }
  get running() { return this.ctx?.state === 'running'; }

  async setOutputDevice(deviceId: string): Promise<boolean> {
    const c = this.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    if (!c.setSinkId) return false;
    await c.setSinkId(deviceId === 'default' ? '' : deviceId);
    return true;
  }
}
