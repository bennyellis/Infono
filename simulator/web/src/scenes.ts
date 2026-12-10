/**
 * Procedurally generated demonstration audio (no recordings, no licences needed).
 * Every scene feeds the same firmware pipeline as live audio: environmental sounds
 * go to the microphone channel input, music to the device-audio input.
 * Levels are conservative (peaks <= -10 dBFS for sudden sounds).
 */
import type { ParamName } from '../../../protocol/ts/params.generated';

export interface SceneDef {
  id: string;
  name: string;
  blurb: string;
  env: ((sr: number) => Float32Array[]) | null;
  music: boolean;
  params: [ParamName, number][];
}

// ---------------------------------------------------------------- tiny DSP kit
let seed = 22222;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const white = () => rnd() * 2 - 1;

class BQ {
  b0 = 1; b1 = 0; b2 = 0; a1 = 0; a2 = 0; z1 = 0; z2 = 0;
  static make(type: 'lp' | 'hp' | 'bp', f: number, q: number, sr: number) {
    const w = (2 * Math.PI * f) / sr, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), k = new BQ();
    let b0, b1, b2; const a0 = 1 + al;
    if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; }
    else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; }
    else { b0 = al; b1 = 0; b2 = -al; }
    k.b0 = b0 / a0; k.b1 = b1 / a0; k.b2 = b2 / a0; k.a1 = (-2 * c) / a0; k.a2 = (1 - al) / a0;
    return k;
  }
  set(type: 'lp' | 'hp' | 'bp', f: number, q: number, sr: number) { const n = BQ.make(type, f, q, sr); this.b0 = n.b0; this.b1 = n.b1; this.b2 = n.b2; this.a1 = n.a1; this.a2 = n.a2; }
  tick(x: number) { const y = this.b0 * x + this.z1; this.z1 = this.b1 * x - this.a1 * y + this.z2; this.z2 = this.b2 * x - this.a2 * y; return y; }
}

const stereo = (n: number) => [new Float32Array(n), new Float32Array(n)];
const normalize = (bufs: Float32Array[], peakDb: number) => {
  let pk = 1e-9; for (const b of bufs) for (const v of b) pk = Math.max(pk, Math.abs(v));
  const g = Math.pow(10, peakDb / 20) / pk; for (const b of bufs) for (let i = 0; i < b.length; i++) b[i] *= g;
  return bufs;
};

function brownNoise(out: Float32Array, lpHz: number, sr: number, gain = 1) {
  let b = 0; const lp = BQ.make('lp', lpHz, 0.7, sr);
  for (let i = 0; i < out.length; i++) { b = (b + 0.02 * white()) * 0.998; out[i] += lp.tick(b * 3.5) * gain; }
}

/** Speech-like murmur: noise through moving vowel formants with syllable envelopes. */
function murmur(out: Float32Array, sr: number, gain: number, rate = 4.5, voices = 1) {
  const vowels = [[730, 1090], [270, 2290], [300, 870], [530, 1840], [660, 1720], [440, 1020]];
  for (let v = 0; v < voices; v++) {
    const f1 = new BQ(), f2 = new BQ(); const pitch = 110 + rnd() * 110;
    let syl = 0, sylLen = 0, vowel = vowels[0], amp = 0, phase = 0, talking = true, pause = 0;
    for (let i = 0; i < out.length; i++) {
      if (--sylLen <= 0) {
        sylLen = Math.floor(sr / (rate * (0.7 + rnd() * 0.6)));
        vowel = vowels[Math.floor(rnd() * vowels.length)]; syl++;
        f1.set('bp', vowel[0], 6, sr); f2.set('bp', vowel[1], 9, sr);
        if (rnd() < 0.12) { talking = false; pause = Math.floor(sr * (0.3 + rnd() * 0.8)); }
      }
      if (!talking && --pause <= 0) talking = true;
      const pos = 1 - sylLen / (sr / rate);
      const target = talking ? Math.sin(Math.PI * Math.min(1, Math.max(0, pos))) : 0;
      amp += (target - amp) * 0.002;
      phase += (pitch * (1 + 0.05 * Math.sin(i / sr * 3 + v))) / sr; if (phase > 1) phase -= 1;
      const src = (phase < 0.3 ? 1 : -0.2) + white() * 0.35;
      out[i] += (f1.tick(src) * 1.2 + f2.tick(src) * 0.7) * amp * gain;
    }
    void syl;
  }
}

function events(out: Float32Array, sr: number, every: number, jitter: number, make: (t: number) => number, len: number, gain = 1) {
  let t = Math.floor(rnd() * every * sr);
  while (t < out.length) {
    const n = Math.floor(len * sr);
    for (let i = 0; i < n && t + i < out.length; i++) out[t + i] += make(i / sr) * gain;
    t += Math.floor((every + (rnd() * 2 - 1) * jitter) * sr);
  }
}

// ---------------------------------------------------------------- music loop
/** A pleasant original loop: Am–F–C–G pads, bass, drums and an arpeggio (~9.6 s). */
export function makeMusicLoop(sr: number): Float32Array[] {
  const bpm = 100, beat = 60 / bpm, bars = 4, dur = bars * 4 * beat;
  const n = Math.floor(dur * sr), [L, R] = stereo(n);
  const chords = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
  const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
  const padLp = [BQ.make('lp', 1800, 0.7, sr), BQ.make('lp', 1800, 0.7, sr)];
  for (let i = 0; i < n; i++) {
    const t = i / sr, bar = Math.floor(t / (4 * beat)) % 4, ch = chords[bar];
    const inBar = t % (4 * beat), barEnv = Math.min(1, inBar / 0.08) * (0.7 + 0.3 * Math.exp(-inBar * 0.8));
    let pl = 0, pr = 0;
    ch.forEach((m, k) => {
      const f = hz(m + 12);
      for (const det of [-0.004, 0.004]) {
        const ph = (t * f * (1 + det)) % 1;
        const saw = 2 * ph - 1;
        if (det < 0) pl += saw; else pr += saw;
      }
      void k;
    });
    L[i] += padLp[0].tick(pl) * 0.05 * barEnv;
    R[i] += padLp[1].tick(pr) * 0.05 * barEnv;
    // bass: root on 8ths
    const e8 = t % (beat / 2), bf = hz(ch[0] - 12);
    const bass = Math.sin(2 * Math.PI * bf * t) * 0.8 + Math.sin(4 * Math.PI * bf * t) * 0.2;
    const bassEnv = Math.exp(-e8 * 5) * 0.9 + 0.1;
    L[i] += bass * bassEnv * 0.16; R[i] += bass * bassEnv * 0.16;
    // drums
    const tb = t % beat, beatIdx = Math.floor(t / beat) % 4;
    const kick = Math.sin(2 * Math.PI * (50 + 90 * Math.exp(-tb * 30)) * tb) * Math.exp(-tb * 9) * (beatIdx === 0 || beatIdx === 2 ? 1 : 0);
    const sn = (beatIdx === 1 || beatIdx === 3) ? (white() * 0.7 + Math.sin(2 * Math.PI * 190 * tb) * 0.4) * Math.exp(-tb * 16) : 0;
    const th = t % (beat / 2), hat = white() * Math.exp(-th * 60) * 0.5;
    L[i] += kick * 0.42 + sn * 0.16 + hat * 0.05; R[i] += kick * 0.42 + sn * 0.14 + hat * 0.08;
    // arpeggio (16ths), slightly right
    const s16 = Math.floor(t / (beat / 4)), ts = t % (beat / 4);
    const note = ch[s16 % 3] + 24 + (s16 % 8 >= 6 ? 7 : 0);
    const arp = Math.sin(2 * Math.PI * hz(note) * t) * Math.exp(-ts * 14) * 0.07;
    L[i] += arp * 0.6; R[i] += arp;
  }
  return normalize([L, R], -6);
}

// ---------------------------------------------------------------- environments
const LOOP = 10;
function airplane(sr: number) {
  const n = LOOP * sr, [L, R] = stereo(n);
  brownNoise(L, 400, sr, 1); brownNoise(R, 400, sr, 1);
  const hiss = BQ.make('bp', 2500, 0.5, sr), hissR = BQ.make('bp', 2500, 0.5, sr);
  for (let i = 0; i < n; i++) {
    const hum = Math.sin(2 * Math.PI * 118 * i / sr) * 0.05 + Math.sin(2 * Math.PI * 236 * i / sr) * 0.02;
    L[i] = L[i] * 0.9 + hiss.tick(white()) * 0.12 + hum; R[i] = R[i] * 0.9 + hissR.tick(white()) * 0.12 + hum;
  }
  // crying baby, two rows ahead on the left
  const cry = new Float32Array(n);
  events(cry, sr, 3.2, 0.8, (t) => {
    const len = 1.1, env = Math.sin(Math.PI * Math.min(1, t / len)) ** 0.6;
    const f0 = 430 + 120 * Math.sin(Math.PI * t / len) + 20 * Math.sin(2 * Math.PI * 7 * t);
    let s = 0; for (let h = 1; h <= 6; h++) s += Math.sin(2 * Math.PI * f0 * h * t) / h;
    return s * env;
  }, 1.1, 0.12);
  const fl = BQ.make('bp', 1200, 0.9, sr);
  for (let i = 0; i < n; i++) { const c = fl.tick(cry[i]) * 2 + cry[i] * 0.3; L[i] += c * 0.9; R[i] += c * 0.45; }
  return normalize([L, R], -9);
}
function gym(sr: number) {
  const n = LOOP * sr, [L, R] = stereo(n);
  brownNoise(L, 250, sr, 0.35); brownNoise(R, 250, sr, 0.35);
  events(L, sr, 0.42, 0.02, (t) => Math.sin(2 * Math.PI * 70 * t) * Math.exp(-t * 25), 0.15, 0.5);   // treadmill footfalls
  for (let i = 0; i < n; i++) R[i] += L[i] * 0.4;
  events(R, sr, 2.7, 1.0, (t) => { let s = 0; for (const f of [523, 1307, 2210, 3170]) s += Math.sin(2 * Math.PI * f * t) * Math.exp(-t * (4 + f / 900)); return s; }, 1.2, 0.18); // weight clank
  const c1 = new Float32Array(n); murmur(c1, sr, 0.5, 4.2, 2);
  for (let i = 0; i < n; i++) { L[i] += c1[i] * 0.8; R[i] += c1[i] * 0.5; }
  return normalize([L, R], -10);
}
function office(sr: number) {
  const n = LOOP * sr, [L, R] = stereo(n);
  brownNoise(L, 180, sr, 0.18); brownNoise(R, 180, sr, 0.18);   // HVAC
  const keys = (out: Float32Array, g: number) => events(out, sr, 0.13, 0.07, (t) => white() * Math.exp(-t * 300) + Math.sin(2 * Math.PI * 2400 * t) * Math.exp(-t * 500) * 0.5, 0.02, g);
  keys(L, 0.25); keys(R, 0.1);
  const m = new Float32Array(n); murmur(m, sr, 0.35, 4.8, 3);
  for (let i = 0; i < n; i++) { L[i] += m[i] * 0.5; R[i] += m[i] * 0.8; }
  return normalize([L, R], -12);
}
function sensitivity(sr: number) {
  const n = LOOP * sr, [L, R] = stereo(n);
  const crowdL = new Float32Array(n), crowdR = new Float32Array(n);
  murmur(crowdL, sr, 0.3, 5, 4); murmur(crowdR, sr, 0.3, 5, 4);
  for (let i = 0; i < n; i++) { L[i] = crowdL[i] + crowdR[i] * 0.3; R[i] = crowdR[i] + crowdL[i] * 0.3; }
  // sudden sounds: a door slam and a dish clatter (kept at conservative levels)
  const slam = (t: number) => (Math.sin(2 * Math.PI * 60 * t) * 0.8 + white() * 0.6) * Math.exp(-t * 18);
  const dish = (t: number) => { let s = 0; for (const f of [2100, 3300, 4700, 5900]) s += Math.sin(2 * Math.PI * f * t + f) * Math.exp(-t * 9); return s * (rnd() < 0.3 ? 1 : 0.7); };
  const place = (fn: (t: number) => number, at: number, len: number, g: number, pan: number) => {
    const s0 = Math.floor(at * sr);
    for (let i = 0; i < len * sr && s0 + i < n; i++) { const v = fn(i / sr) * g; L[s0 + i] += v * (1 - pan); R[s0 + i] += v * (1 + pan); }
  };
  place(slam, 2.5, 0.5, 1.4, -0.4); place(dish, 6.2, 0.8, 0.5, 0.5); place(slam, 8.7, 0.5, 1.0, 0.3);
  return normalize([L, R], -10);
}

export const SCENES: SceneDef[] = [
  { id: 'airplane', name: 'Airplane', blurb: 'Cabin rumble, a crying baby two rows ahead, your music on top. Turn Environment down without touching the music.',
    env: airplane, music: true, params: [['ENV_VOLUME', 40], ['MUS_VOLUME', 70], ['ANC_ENABLE', 1], ['ENV_HPF_ENABLE', 1], ['ENV_HPF_FREQ', 150]] },
  { id: 'gym', name: 'Gym', blurb: 'Treadmills, weights and nearby conversation. Keep awareness up while the music drives you.',
    env: gym, music: true, params: [['ENV_VOLUME', 55], ['MUS_VOLUME', 80], ['MUS_EQ_ENABLE', 1], ['MUS_EQ_GAIN_62', 4], ['MUS_EQ_GAIN_125', 3]] },
  { id: 'office', name: 'Office', blurb: 'Keyboards, colleagues and HVAC. Gate out the hum, keep voices intelligible.',
    env: office, music: true, params: [['ENV_VOLUME', 50], ['MUS_VOLUME', 55], ['ENV_GATE_ENABLE', 1], ['ENV_GATE_THRESHOLD', -45]] },
  { id: 'sensitivity', name: 'Sound sensitivity', blurb: 'A busy room with sudden sounds. Compression and the sudden-sound limiter tame peaks without isolating you.',
    env: sensitivity, music: false, params: [['ENV_VOLUME', 45], ['ENV_COMP_ENABLE', 1], ['ENV_COMP_THRESHOLD', -30], ['ENV_COMP_RATIO', 4], ['SAFE_SUDDEN_SOUND', 1]] },
  { id: 'production', name: 'Music production', blurb: 'Shift key, sculpt EQ, pan and compress the loop — watch the bands move across the low, mid and high drivers.',
    env: null, music: true, params: [['MUS_VOLUME', 80], ['MUS_PITCH_ENABLE', 1], ['MUS_PITCH_SEMITONES', 2], ['MUS_EQ_ENABLE', 1], ['MUS_EQ_GAIN_8K', 3], ['MUS_COMP_ENABLE', 1], ['MUS_PAN_ENABLE', 1], ['MUS_PAN_BALANCE', -20]] },
  { id: 'custom', name: 'Custom', blurb: 'Your real microphone plus your own imported music or captured system audio.', env: null, music: false, params: [] },
];

export function toAudioBuffer(ctx: BaseAudioContext, chans: Float32Array[]): AudioBuffer {
  const b = ctx.createBuffer(chans.length, chans[0].length, ctx.sampleRate);
  chans.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i));
  return b;
}

/** Test signals as AudioBuffers (looped). */
export function makeTestSignal(kind: 'sine' | 'sweep' | 'pink' | 'impulse', sr: number, freq = 440, levelDb = -18): Float32Array[] {
  const g = Math.pow(10, levelDb / 20);
  const secs = kind === 'sweep' ? 8 : kind === 'impulse' ? 1 : 4;
  const n = Math.floor(secs * sr), out = new Float32Array(n);
  if (kind === 'sine') { const cycles = Math.round(freq * secs); for (let i = 0; i < n; i++) out[i] = Math.sin((2 * Math.PI * cycles * i) / n) * g; }
  if (kind === 'sweep') { const f0 = 20, f1 = 20000, k = Math.log(f1 / f0) / secs; for (let i = 0; i < n; i++) { const t = i / sr; out[i] = Math.sin((2 * Math.PI * f0 * (Math.exp(k * t) - 1)) / k) * g * Math.min(1, t * 20, (secs - t) * 20); } }
  if (kind === 'pink') { const b = [0, 0, 0, 0, 0, 0, 0]; for (let i = 0; i < n; i++) { const w = white(); b[0] = 0.99886 * b[0] + w * 0.0555179; b[1] = 0.99332 * b[1] + w * 0.0750759; b[2] = 0.969 * b[2] + w * 0.153852; b[3] = 0.8665 * b[3] + w * 0.3104856; b[4] = 0.55 * b[4] + w * 0.5329522; b[5] = -0.7616 * b[5] - w * 0.016898; out[i] = (b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + w * 0.5362) * 0.11 * g * 2; b[6] = w * 0.115926; } }
  if (kind === 'impulse') { out[0] = g * 2; }
  return [out, out.slice()];
}
