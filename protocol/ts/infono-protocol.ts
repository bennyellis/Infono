/**
 * Infono control protocol v1 — TypeScript implementation.
 *
 * Mirrors firmware/protocol/protocol.hpp byte-for-byte. Dependency-free: runs in
 * browsers, Node, Hermes/React Native and AudioWorklet scopes. The same client
 * talks to the WebAssembly firmware (in-page or in a WebView), to a remote desktop
 * simulator over WebSocket, and — once hardware exists — to headphones over BLE.
 */
import { PARAM_BY_ID, ParamDef, PROTOCOL_VERSION } from './params.generated';

export const MAGIC0 = 0x49;
export const MAGIC1 = 0x4e;
export const HEADER = 10;
export const TRAILER = 2;
export const MAX_PAYLOAD = 1024;

export const FrameType = { Command: 0, Response: 1, Notify: 2 } as const;

export const Cmd = {
  HELLO: 0x0001,
  GET_CAPABILITIES: 0x0002,
  AUTH_CHALLENGE: 0x0003,
  AUTH_RESPONSE: 0x0004,
  GET_PARAM_TABLE: 0x0010,
  GET_PARAMS: 0x0011,          // [] or [0xFF, u16 start] = paged dump; [u16 id]* = selected ids
  SET_PARAMS: 0x0012,
  RESET_PARAMS: 0x0013,
  DIAL_INPUT: 0x0020,
  PRESET_SAVE: 0x0030,
  PRESET_RECALL: 0x0031,
  PRESET_LIST: 0x0032,
  PRESET_DELETE: 0x0033,
  GET_BATTERY: 0x0040,
  GET_TELEMETRY: 0x0041,
  SET_NOTIFY: 0x0042,
  FW_INFO: 0x0050,
  FW_UPDATE_BEGIN: 0x0051,
  SAVE_SETTINGS: 0x0060,
  NTF_PARAMS_CHANGED: 0x8001,
  NTF_DIAL_EVENT: 0x8002,
  NTF_TELEMETRY: 0x8003,
  NTF_BATTERY: 0x8004,
  NTF_FAULT: 0x8005,
} as const;

export const Status = {
  OK: 0,
  UNKNOWN_COMMAND: 1,
  BAD_LENGTH: 2,
  BAD_PARAM: 3,
  CLAMPED: 4,
  NOT_AUTHORIZED: 5,
  BUSY: 6,
  UNSUPPORTED: 7,
  BAD_CRC: 8,
  BAD_VERSION: 9,
  STORAGE: 10,
  LOCKED: 11,
  BAD_FRAME: 12,
  EMPTY_SLOT: 13,
} as const;
export type StatusCode = (typeof Status)[keyof typeof Status];
export const STATUS_NAMES: Record<number, string> = Object.fromEntries(Object.entries(Status).map(([k, v]) => [v, k]));

export const Origin = { App: 0, Hardware: 1, Firmware: 2 } as const;
export const ResetScope = { Audio: 0, Env: 1, Music: 2, Engineering: 3, Factory: 4 } as const;

export const Capability = {
  TWELVE_DRIVERS: 1 << 0, DUAL_CHANNEL: 1 << 1, EQ10: 1 << 2, PITCH: 1 << 3, PAN: 1 << 4, REVERB: 1 << 5,
  COMPRESSOR: 1 << 6, GATE: 1 << 7, BG_NOISE: 1 << 8, ANC: 1 << 9, ANC_SIMULATED_ONLY: 1 << 10, PRESETS: 1 << 11,
  TELEMETRY: 1 << 12, DIALS: 1 << 13, BATTERY: 1 << 14, OTA: 1 << 15, AUTH: 1 << 16, VIRTUAL_DEVICE: 1 << 17,
} as const;

// ------------------------------------------------------------------ CRC & framing
export function crc16(d: Uint8Array, len = d.length): number {
  let crc = 0xffff;
  for (let i = 0; i < len; i++) {
    crc ^= d[i] << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

export interface Frame {
  type: number;
  seq: number;
  cmd: number;
  payload: Uint8Array;
}

export function buildFrame(type: number, seq: number, cmd: number, payload: Uint8Array = new Uint8Array(0)): Uint8Array {
  if (payload.length > MAX_PAYLOAD) throw new Error('payload too large');
  const out = new Uint8Array(HEADER + payload.length + TRAILER);
  out[0] = MAGIC0; out[1] = MAGIC1; out[2] = PROTOCOL_VERSION; out[3] = type;
  out[4] = seq & 0xff; out[5] = (seq >> 8) & 0xff;
  out[6] = cmd & 0xff; out[7] = (cmd >> 8) & 0xff;
  out[8] = payload.length & 0xff; out[9] = (payload.length >> 8) & 0xff;
  out.set(payload, HEADER);
  const c = crc16(out, HEADER + payload.length);
  out[HEADER + payload.length] = c & 0xff;
  out[HEADER + payload.length + 1] = c >> 8;
  return out;
}

export function parseFrame(d: Uint8Array): Frame | { error: number } {
  if (d.length < HEADER + TRAILER || d[0] !== MAGIC0 || d[1] !== MAGIC1) return { error: Status.BAD_FRAME };
  if (d[2] !== PROTOCOL_VERSION) return { error: Status.BAD_VERSION };
  const len = d[8] | (d[9] << 8);
  if (len > MAX_PAYLOAD || HEADER + len + TRAILER !== d.length) return { error: Status.BAD_LENGTH };
  const c = crc16(d, HEADER + len);
  if ((d[HEADER + len] | (d[HEADER + len + 1] << 8)) !== c) return { error: Status.BAD_CRC };
  return { type: d[3], seq: d[4] | (d[5] << 8), cmd: d[6] | (d[7] << 8), payload: d.subarray(HEADER, HEADER + len) };
}

export class Writer {
  private buf = new Uint8Array(64);
  private dv = new DataView(this.buf.buffer);
  len = 0;
  private grow(n: number) {
    if (this.len + n <= this.buf.length) return;
    const nb = new Uint8Array(Math.max(this.buf.length * 2, this.len + n));
    nb.set(this.buf);
    this.buf = nb;
    this.dv = new DataView(nb.buffer);
  }
  u8(v: number) { this.grow(1); this.dv.setUint8(this.len, v & 0xff); this.len += 1; return this; }
  i8(v: number) { this.grow(1); this.dv.setInt8(this.len, v); this.len += 1; return this; }
  u16(v: number) { this.grow(2); this.dv.setUint16(this.len, v, true); this.len += 2; return this; }
  u32(v: number) { this.grow(4); this.dv.setUint32(this.len, v >>> 0, true); this.len += 4; return this; }
  f32(v: number) { this.grow(4); this.dv.setFloat32(this.len, v, true); this.len += 4; return this; }
  bytes(b: Uint8Array) { this.grow(b.length); this.buf.set(b, this.len); this.len += b.length; return this; }
  str(s: string, fixed: number) {
    const enc = new TextEncoder().encode(s).subarray(0, fixed);
    this.bytes(enc);
    for (let i = enc.length; i < fixed; i++) this.u8(0);
    return this;
  }
  done(): Uint8Array { return this.buf.slice(0, this.len); }
}

export class Reader {
  private dv: DataView;
  pos = 0;
  constructor(private b: Uint8Array) { this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  get left() { return this.b.length - this.pos; }
  private need(n: number) { if (this.pos + n > this.b.length) throw new Error('short payload'); }
  u8() { this.need(1); return this.dv.getUint8(this.pos++); }
  i8() { this.need(1); return this.dv.getInt8(this.pos++); }
  u16() { this.need(2); const v = this.dv.getUint16(this.pos, true); this.pos += 2; return v; }
  u32() { this.need(4); const v = this.dv.getUint32(this.pos, true); this.pos += 4; return v; }
  f32() { this.need(4); const v = this.dv.getFloat32(this.pos, true); this.pos += 4; return v; }
  bytes(n: number) { this.need(n); const v = this.b.slice(this.pos, this.pos + n); this.pos += n; return v; }
  str(fixed: number) {
    const raw = this.bytes(fixed);
    const end = raw.indexOf(0);
    return new TextDecoder().decode(end >= 0 ? raw.subarray(0, end) : raw);
  }
}

// ------------------------------------------------------------------ payload codecs
export interface DeviceHello {
  protocolVersion: number;
  firmwareVersion: string;
  capabilities: number;
  paramCount: number;
  driverCount: number;
  authState: 'none' | 'required' | 'authenticated';
  model: string;
  hardwareRevision: string;
  serial: string;
  settingsSchema: number;
}

export function decodeHello(p: Uint8Array): DeviceHello {
  const r = new Reader(p);
  r.u8(); // status
  const protocolVersion = r.u16();
  const fw = `${r.u8()}.${r.u8()}.${r.u8()}`;
  const capabilities = r.u32();
  const paramCount = r.u16();
  const driverCount = r.u8();
  const auth = r.u8();
  return {
    protocolVersion, firmwareVersion: fw, capabilities, paramCount, driverCount,
    authState: auth === 0 ? 'none' : auth === 1 ? 'required' : 'authenticated',
    model: r.str(32), hardwareRevision: r.str(16), serial: r.str(20), settingsSchema: r.u16(),
  };
}

export type ParamValues = Map<number, number>;

export function encodeParamWrites(values: Iterable<[number, number]>): Uint8Array {
  const w = new Writer();
  for (const [id, v] of values) w.u16(id).f32(v);
  return w.done();
}

/** Decodes (u16 id, f32 value)* after `skip` leading bytes. */
export function decodeParamList(p: Uint8Array, skip: number): ParamValues {
  const r = new Reader(p);
  r.pos = skip;
  const out: ParamValues = new Map();
  while (r.left >= 6) out.set(r.u16(), r.f32());
  return out;
}

export interface ChannelTelemetry {
  inRms: number; outRms: number; gateGain: number; compGrDb: number; limiterGrDb: number; pitchRatio: number;
}
export interface DriverTelemetry { peak: number; rms: number; clipCount: number; flags: number }
export interface Telemetry {
  seq: number;
  sampleRate: number;
  flags: number;
  channels: [ChannelTelemetry, ChannelTelemetry];
  drivers: DriverTelemetry[];
  monPeak: [number, number];
  monRms: [number, number];
  masterGrDb: number;
  ancModelAttenDb: [number, number, number];
  ancResidualRms: number;
  bgRms: number;
  latencyMs: number;
}
export const TelemetryFlag = {
  EMERGENCY_MUTE: 1, FEEDBACK_TRIP: 2, STARTUP_RAMP: 4, LIVE_MIC: 8, ANC_ON: 16, CONVERSATION: 32,
} as const;

/** Decodes the compact telemetry block (NTF_TELEMETRY payload, or GET_TELEMETRY after the status byte). */
export function decodeTelemetry(p: Uint8Array, skip = 0): Telemetry {
  const r = new Reader(p);
  r.pos = skip;
  const seq = r.u32(), sampleRate = r.f32(), flags = r.u32();
  const ch = (): ChannelTelemetry => ({
    inRms: r.f32(), outRms: r.f32(), gateGain: r.f32(), compGrDb: r.f32(), limiterGrDb: r.f32(), pitchRatio: r.f32(),
  });
  const channels: [ChannelTelemetry, ChannelTelemetry] = [ch(), ch()];
  const drivers: DriverTelemetry[] = [];
  for (let d = 0; d < 12; d++) drivers.push({ peak: r.f32(), rms: r.f32(), clipCount: r.u32(), flags: r.u8() });
  const monPeak: [number, number] = [r.f32(), r.f32()];
  const monRms: [number, number] = [r.f32(), r.f32()];
  const masterGrDb = r.f32();
  const ancModelAttenDb: [number, number, number] = [r.f32(), r.f32(), r.f32()];
  return { seq, sampleRate, flags, channels, drivers, monPeak, monRms, masterGrDb, ancModelAttenDb,
    ancResidualRms: r.f32(), bgRms: r.f32(), latencyMs: r.f32() };
}

export interface DialEvent { side: 0 | 1; kind: 'rotate' | 'press'; detents: number; gesture: 'single' | 'double' | null; action: number; result: 'ok' | 'limited' | 'blocked' }
export function decodeDialEvent(p: Uint8Array): DialEvent {
  const kind = p[1] === 0 ? 'rotate' : 'press';
  const v = (p[2] << 24) >> 24;
  return {
    side: (p[0] ? 1 : 0) as 0 | 1, kind, detents: kind === 'rotate' ? v : 0,
    gesture: kind === 'press' ? (v === 2 ? 'double' : 'single') : null,
    action: p[3], result: (['ok', 'limited', 'blocked'] as const)[p[4]] ?? 'ok',
  };
}

// ------------------------------------------------------------------ SHA-256 / HMAC (pure TS)
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
  0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
  0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
export function sha256(msg: Uint8Array): Uint8Array {
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const bitLen = msg.length * 8;
  const total = Math.ceil((msg.length + 9) / 64) * 64;
  const m = new Uint8Array(total);
  m.set(msg);
  m[msg.length] = 0x80;
  const dv = new DataView(m.buffer);
  dv.setUint32(total - 4, bitLen >>> 0);
  dv.setUint32(total - 8, Math.floor(bitLen / 0x100000000));
  const w = new Uint32Array(64);
  const ror = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < total; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = ror(w[i - 15], 7) ^ ror(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = ror(w[i - 2], 17) ^ ror(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  const out = new Uint8Array(32);
  const odv = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) odv.setUint32(i * 4, h[i]);
  return out;
}
export function hmacSha256(key: Uint8Array, msg: Uint8Array): Uint8Array {
  let k = key.length > 64 ? sha256(key) : key;
  const kk = new Uint8Array(64);
  kk.set(k);
  const ipad = kk.map((x) => x ^ 0x36), opad = kk.map((x) => x ^ 0x5c);
  const inner = new Uint8Array(64 + msg.length); inner.set(ipad); inner.set(msg, 64);
  const ih = sha256(inner);
  const outer = new Uint8Array(96); outer.set(opad); outer.set(ih, 64);
  return sha256(outer);
}

// ------------------------------------------------------------------ client
export class ProtocolError extends Error {
  constructor(public status: number, public cmd: number) {
    super(`Infono command 0x${cmd.toString(16)} failed: ${STATUS_NAMES[status] ?? status}`);
  }
}

export interface Transport {
  /** Send one complete frame. */
  send(frame: Uint8Array): void;
  /** Register the receiver for complete frames from the device. */
  onFrame(cb: (frame: Uint8Array) => void): void;
  close?(): void;
}

type Pending = { cmd: number; resolve: (p: Uint8Array) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> };

export interface ClientEvents {
  params: (changes: ParamValues, origin: number) => void;
  telemetry: (t: Telemetry) => void;
  dial: (e: DialEvent) => void;
  fault: (code: number) => void;
}

/**
 * Transport-agnostic request/response client with sequence matching, timeouts and
 * a local mirror of every parameter value (kept in sync by PARAMS_CHANGED).
 */
export class InfonoClient {
  private seq = 1;
  private pending = new Map<number, Pending>();
  private listeners: { [K in keyof ClientEvents]: Set<ClientEvents[K]> } = {
    params: new Set(), telemetry: new Set(), dial: new Set(), fault: new Set(),
  };
  readonly values: ParamValues = new Map();
  hello: DeviceHello | null = null;
  timeoutMs = 2000;
  /** Every frame in either direction, for protocol inspection in Engineering Mode. */
  onTrace?: (dir: 'tx' | 'rx', frame: Uint8Array) => void;

  constructor(private transport: Transport) {
    transport.onFrame((f) => this.receive(f));
  }

  on<K extends keyof ClientEvents>(ev: K, cb: ClientEvents[K]): () => void {
    (this.listeners[ev] as Set<ClientEvents[K]>).add(cb);
    return () => (this.listeners[ev] as Set<ClientEvents[K]>).delete(cb);
  }

  private receive(data: Uint8Array) {
    this.onTrace?.('rx', data);
    const f = parseFrame(data);
    if ('error' in f) return;
    if (f.type === FrameType.Response) {
      const p = this.pending.get(f.seq);
      if (!p || p.cmd !== f.cmd) return;
      this.pending.delete(f.seq);
      clearTimeout(p.timer);
      const st = f.payload[0];
      if (st === Status.OK || st === Status.CLAMPED) p.resolve(f.payload);
      else p.reject(new ProtocolError(st, f.cmd));
      return;
    }
    if (f.type !== FrameType.Notify) return;
    switch (f.cmd) {
      case Cmd.NTF_PARAMS_CHANGED: {
        const ch = decodeParamList(f.payload, 1);
        ch.forEach((v, id) => this.values.set(id, v));
        this.listeners.params.forEach((cb) => cb(ch, f.payload[0]));
        break;
      }
      case Cmd.NTF_TELEMETRY: {
        const t = decodeTelemetry(f.payload);
        this.listeners.telemetry.forEach((cb) => cb(t));
        break;
      }
      case Cmd.NTF_DIAL_EVENT: {
        const e = decodeDialEvent(f.payload);
        this.listeners.dial.forEach((cb) => cb(e));
        break;
      }
      case Cmd.NTF_FAULT:
        this.listeners.fault.forEach((cb) => cb(f.payload[0] | (f.payload[1] << 8)));
        break;
    }
  }

  request(cmd: number, payload?: Uint8Array): Promise<Uint8Array> {
    const seq = this.seq;
    this.seq = (this.seq % 0xffff) + 1;
    const frame = buildFrame(FrameType.Command, seq, cmd, payload);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(seq);
        reject(new Error(`Infono command 0x${cmd.toString(16)} timed out`));
      }, this.timeoutMs);
      this.pending.set(seq, { cmd, resolve, reject, timer });
      this.onTrace?.('tx', frame);
      this.transport.send(frame);
    });
  }

  async connect(secret?: Uint8Array): Promise<DeviceHello> {
    this.hello = decodeHello(await this.request(Cmd.HELLO));
    if (this.hello.authState === 'required') {
      if (!secret) throw new ProtocolError(Status.NOT_AUTHORIZED, Cmd.AUTH_RESPONSE);
      const nonce = (await this.request(Cmd.AUTH_CHALLENGE)).subarray(1, 17);
      await this.request(Cmd.AUTH_RESPONSE, hmacSha256(secret, nonce));
      this.hello.authState = 'authenticated';
    }
    await this.refreshAll();
    return this.hello;
  }

  /** Reads every parameter (paged). */
  async refreshAll(): Promise<ParamValues> {
    let start = 0;
    for (;;) {
      const p = await this.request(Cmd.GET_PARAMS, new Writer().u8(0xff).u16(start).done());
      const r = new Reader(p); r.u8();
      const total = r.u16();
      const page = decodeParamList(p, 3);
      page.forEach((v, id) => this.values.set(id, v));
      start += page.size;
      if (page.size === 0 || start >= total) break;
    }
    return this.values;
  }

  /** Atomic batch write. Resolves with the values the firmware actually applied (after clamping). */
  async setParams(values: Iterable<[number, number]> | Record<number, number>): Promise<{ applied: ParamValues; clamped: boolean }> {
    const entries: [number, number][] = Symbol.iterator in Object(values)
      ? [...(values as Iterable<[number, number]>)]
      : Object.entries(values as Record<number, number>).map(([k, v]) => [Number(k), v]);
    const applied: ParamValues = new Map();
    let clamped = false;
    for (let i = 0; i < entries.length; i += 150) {  // stay well under MAX_PAYLOAD
      const p = await this.request(Cmd.SET_PARAMS, encodeParamWrites(entries.slice(i, i + 150)));
      if (p[0] === Status.CLAMPED) clamped = true;
      decodeParamList(p, 1).forEach((v, id) => { applied.set(id, v); this.values.set(id, v); });
    }
    return { applied, clamped };
  }

  setParam(id: number, v: number) { return this.setParams([[id, v]]); }
  get(id: number): number { return this.values.get(id) ?? PARAM_BY_ID.get(id)?.default ?? 0; }
  def(id: number): ParamDef | undefined { return PARAM_BY_ID.get(id); }

  reset(scope: number) { return this.request(Cmd.RESET_PARAMS, new Uint8Array([scope])).then(() => this.refreshAll()); }
  dialRotate(side: 0 | 1, detents: number) { return this.request(Cmd.DIAL_INPUT, new Writer().u8(side).u8(0).i8(detents).done()); }
  dialPress(side: 0 | 1) { return this.request(Cmd.DIAL_INPUT, new Writer().u8(side).u8(1).u8(0).done()); }
  setNotify(telemetryHz: number, params = true) { return this.request(Cmd.SET_NOTIFY, new Uint8Array([telemetryHz, params ? 1 : 0])); }
  async telemetry(): Promise<Telemetry> { return decodeTelemetry(await this.request(Cmd.GET_TELEMETRY), 1); }
  presetSave(slot: number, name: string) { return this.request(Cmd.PRESET_SAVE, new Writer().u8(slot).str(name, 24).done()); }
  presetRecall(slot: number) { return this.request(Cmd.PRESET_RECALL, new Uint8Array([slot])); }
  presetDelete(slot: number) { return this.request(Cmd.PRESET_DELETE, new Uint8Array([slot])); }
  async presetList(): Promise<{ slot: number; used: boolean; name: string }[]> {
    const r = new Reader(await this.request(Cmd.PRESET_LIST)); r.u8();
    const n = r.u8();
    return Array.from({ length: n }, (_, slot) => ({ slot, used: r.u8() === 1, name: r.str(24) }));
  }
  async battery(): Promise<{ level: number; charging: boolean } | null> {
    try { const p = await this.request(Cmd.GET_BATTERY); return { level: p[1], charging: p[2] === 1 }; }
    catch (e) { if (e instanceof ProtocolError && e.status === Status.UNSUPPORTED) return null; throw e; }
  }

  close() {
    this.pending.forEach((p) => { clearTimeout(p.timer); p.reject(new Error('closed')); });
    this.pending.clear();
    this.transport.close?.();
  }
}

/** Fixed-size param name lookup for logs / protocol inspector. */
export function describeFrame(frame: Uint8Array): string {
  const f = parseFrame(frame);
  if ('error' in f) return `invalid frame (${STATUS_NAMES[f.error]})`;
  const name = Object.entries(Cmd).find(([, v]) => v === f.cmd)?.[0] ?? `0x${f.cmd.toString(16)}`;
  const type = ['CMD', 'RSP', 'NTF'][f.type] ?? '?';
  let detail = '';
  if ((f.cmd === Cmd.SET_PARAMS && f.type === FrameType.Command) || f.cmd === Cmd.NTF_PARAMS_CHANGED) {
    const list = decodeParamList(f.payload, f.cmd === Cmd.NTF_PARAMS_CHANGED ? 1 : 0);
    detail = [...list].slice(0, 6).map(([id, v]) => `${PARAM_BY_ID.get(id)?.name ?? id}=${+v.toFixed(3)}`).join(' ');
    if (list.size > 6) detail += ` …+${list.size - 6}`;
  } else if (f.type === FrameType.Response) detail = STATUS_NAMES[f.payload[0]] ?? '';
  return `${type} #${f.seq} ${name} (${f.payload.length} B) ${detail}`.trim();
}
