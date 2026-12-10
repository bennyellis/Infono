/**
 * Small, dependency-free DSP used ONLY for the on-phone audio demonstration and the EQ graph.
 * Production processing happens in the headphones' DSP; nothing here is part of the hardware path.
 */
import type { BackgroundNoiseType, ChannelEffects, CompressionSettings, NoiseGateSettings, ReverbSettings } from '../types/audio';
import { EQ_FREQUENCIES } from '../types/audio';

export interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

const EQ_Q = 1.41;

export function peaking(f0: number, gainDb: number, q: number, fs: number): Biquad {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * Math.min(f0, fs * 0.45)) / fs;
  const alpha = Math.sin(w0) / (2 * q);
  const cos = Math.cos(w0);
  const a0 = 1 + alpha / A;
  return {
    b0: (1 + alpha * A) / a0,
    b1: (-2 * cos) / a0,
    b2: (1 - alpha * A) / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha / A) / a0,
  };
}

export function lowpass(f0: number, q: number, fs: number): Biquad {
  const w0 = (2 * Math.PI * Math.min(f0, fs * 0.45)) / fs;
  const alpha = Math.sin(w0) / (2 * q);
  const cos = Math.cos(w0);
  const a0 = 1 + alpha;
  return { b0: (1 - cos) / 2 / a0, b1: (1 - cos) / a0, b2: (1 - cos) / 2 / a0, a1: (-2 * cos) / a0, a2: (1 - alpha) / a0 };
}

export function highpass(f0: number, q: number, fs: number): Biquad {
  const w0 = (2 * Math.PI * Math.min(f0, fs * 0.45)) / fs;
  const alpha = Math.sin(w0) / (2 * q);
  const cos = Math.cos(w0);
  const a0 = 1 + alpha;
  return { b0: (1 + cos) / 2 / a0, b1: -(1 + cos) / a0, b2: (1 + cos) / 2 / a0, a1: (-2 * cos) / a0, a2: (1 - alpha) / a0 };
}

export function bandpass(f0: number, q: number, fs: number): Biquad {
  const w0 = (2 * Math.PI * Math.min(f0, fs * 0.45)) / fs;
  const alpha = Math.sin(w0) / (2 * q);
  const cos = Math.cos(w0);
  const a0 = 1 + alpha;
  return { b0: alpha / a0, b1: 0, b2: -alpha / a0, a1: (-2 * cos) / a0, a2: (1 - alpha) / a0 };
}

/** Magnitude response of a biquad in dB at frequency f. */
export function magnitudeDb(c: Biquad, f: number, fs: number): number {
  const w = (2 * Math.PI * f) / fs;
  const cos1 = Math.cos(w);
  const cos2 = Math.cos(2 * w);
  const sin1 = Math.sin(w);
  const sin2 = Math.sin(2 * w);
  const nr = c.b0 + c.b1 * cos1 + c.b2 * cos2;
  const ni = -(c.b1 * sin1 + c.b2 * sin2);
  const dr = 1 + c.a1 * cos1 + c.a2 * cos2;
  const di = -(c.a1 * sin1 + c.a2 * sin2);
  const mag = Math.sqrt((nr * nr + ni * ni) / (dr * dr + di * di));
  return 20 * Math.log10(Math.max(mag, 1e-9));
}

export function eqFilters(gains: number[], fs: number): Biquad[] {
  return EQ_FREQUENCIES.map((f, i) => peaking(f, gains[i] ?? 0, EQ_Q, fs));
}

/** Combined response of the 10-band EQ at frequency f (used by the live graph). */
export function eqResponseDb(gains: number[], f: number, fs = 48000): number {
  let db = 0;
  EQ_FREQUENCIES.forEach((f0, i) => {
    const g = gains[i] ?? 0;
    if (g !== 0) db += magnitudeDb(peaking(f0, g, EQ_Q, fs), f, fs);
  });
  return db;
}

export function runBiquad(x: Float32Array, c: Biquad): void {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    x[i] = y0;
  }
}

export interface Stereo {
  l: Float32Array;
  r: Float32Array;
  fs: number;
}

const copy = (s: Stereo): Stereo => ({ l: new Float32Array(s.l), r: new Float32Array(s.r), fs: s.fs });

// ───────────────────────── seeded randomness ─────────────────────────

export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 4294967296) * 2 - 1;
  };
}

// ───────────────────────── effects ─────────────────────────

export function applyEq(s: Stereo, gains: number[]): Stereo {
  const out = copy(s);
  for (const c of eqFilters(gains, s.fs)) {
    if (c.b0 === 1 && c.b1 === c.a1 && c.b2 === c.a2) continue;
    runBiquad(out.l, c);
    runBiquad(out.r, c);
  }
  return out;
}

/** Delay-line (two crossfaded taps) pitch shifter: keeps duration, shifts by semitones. */
export function pitchShift(s: Stereo, semitones: number): Stereo {
  if (semitones === 0) return copy(s);
  const ratio = Math.pow(2, semitones / 12);
  const W = Math.round(s.fs * 0.07);
  const shift = (x: Float32Array) => {
    const y = new Float32Array(x.length);
    let phase = 0;
    const inc = (1 - ratio) / W;
    const read = (pos: number) => {
      if (pos < 0) return 0;
      const i = Math.floor(pos);
      const f = pos - i;
      return x[i] * (1 - f) + (x[i + 1] ?? 0) * f;
    };
    for (let n = 0; n < x.length; n++) {
      phase = (phase + inc) % 1;
      if (phase < 0) phase += 1;
      const p2 = (phase + 0.5) % 1;
      const w1 = 1 - Math.abs(2 * phase - 1);
      const w2 = 1 - Math.abs(2 * p2 - 1);
      y[n] = w1 * read(n - phase * W) + w2 * read(n - p2 * W);
    }
    return y;
  };
  return { l: shift(s.l), r: shift(s.r), fs: s.fs };
}

/** Balance: -100 = left only, +100 = right only (equal-power law). */
export function pan(s: Stereo, balance: number): Stereo {
  const p = (Math.max(-100, Math.min(100, balance)) / 100 + 1) * (Math.PI / 4);
  const gl = Math.cos(p) * Math.SQRT2;
  const gr = Math.sin(p) * Math.SQRT2;
  const out = copy(s);
  for (let i = 0; i < out.l.length; i++) {
    out.l[i] *= Math.min(1, gl);
    out.r[i] *= Math.min(1, gr);
  }
  return out;
}

/** Compact Schroeder/Freeverb-style reverb. */
export function reverb(s: Stereo, rv: ReverbSettings): Stereo {
  const scale = s.fs / 44100;
  const size = 0.4 + (rv.roomSize / 100) * 1.1;
  const combs = [1116, 1188, 1277, 1356].map((d) => Math.round(d * scale * size));
  const allpasses = [556, 441].map((d) => Math.round(d * scale));
  const mix = rv.mix / 100;
  const process = (x: Float32Array, spread: number) => {
    const wet = new Float32Array(x.length);
    for (const base of combs) {
      const d = base + spread;
      const fb = Math.pow(10, (-3 * d) / (rv.decay * s.fs));
      const buf = new Float32Array(d);
      let idx = 0;
      let lp = 0;
      for (let n = 0; n < x.length; n++) {
        const out = buf[idx];
        lp = out * 0.8 + lp * 0.2;
        buf[idx] = x[n] * 0.25 + lp * fb;
        wet[n] += out;
        idx = (idx + 1) % d;
      }
    }
    for (const base of allpasses) {
      const d = base + spread;
      const buf = new Float32Array(d);
      let idx = 0;
      for (let n = 0; n < wet.length; n++) {
        const bo = buf[idx];
        const inp = wet[n];
        buf[idx] = inp + bo * 0.5;
        wet[n] = bo - inp;
        idx = (idx + 1) % d;
      }
    }
    const y = new Float32Array(x.length);
    for (let n = 0; n < x.length; n++) y[n] = x[n] * (1 - mix * 0.6) + wet[n] * mix * 0.6;
    return y;
  };
  return { l: process(s.l, 0), r: process(s.r, Math.round(23 * scale)), fs: s.fs };
}

const coef = (ms: number, fs: number) => Math.exp(-1 / ((Math.max(ms, 0.05) / 1000) * fs));
const toDb = (v: number) => 20 * Math.log10(Math.max(v, 1e-6));

export function compress(s: Stereo, c: CompressionSettings): Stereo {
  const out = copy(s);
  const att = coef(c.attack, s.fs);
  const rel = coef(c.release, s.fs);
  const makeup = Math.pow(10, c.makeupGain / 20);
  let env = 0;
  for (let i = 0; i < out.l.length; i++) {
    const lvl = toDb(Math.max(Math.abs(out.l[i]), Math.abs(out.r[i])));
    const over = Math.max(0, lvl - c.threshold);
    const target = over * (1 - 1 / c.ratio);
    env = target > env ? att * env + (1 - att) * target : rel * env + (1 - rel) * target;
    const g = Math.pow(10, -env / 20) * makeup;
    out.l[i] *= g;
    out.r[i] *= g;
  }
  return out;
}

export function gate(s: Stereo, g: NoiseGateSettings): Stereo {
  const out = copy(s);
  const att = coef(g.attack, s.fs);
  const rel = coef(g.release, s.fs);
  const det = coef(5, s.fs);
  const holdSamples = Math.round((g.hold / 1000) * s.fs);
  let level = 0;
  let gain = 0;
  let held = 0;
  for (let i = 0; i < out.l.length; i++) {
    const a = Math.max(Math.abs(out.l[i]), Math.abs(out.r[i]));
    level = Math.max(a, det * level);
    let target = 0;
    if (toDb(level) > g.threshold) {
      target = 1;
      held = holdSamples;
    } else if (held > 0) {
      target = 1;
      held--;
    }
    gain = target > gain ? att * gain + (1 - att) * target : rel * gain + (1 - rel) * target;
    out.l[i] *= gain;
    out.r[i] *= gain;
  }
  return out;
}

export function normalizePeak(s: Stereo, peak = 0.89): Stereo {
  let m = 0;
  for (let i = 0; i < s.l.length; i++) m = Math.max(m, Math.abs(s.l[i]), Math.abs(s.r[i]));
  if (m <= peak) return s;
  const g = peak / m;
  for (let i = 0; i < s.l.length; i++) {
    s.l[i] *= g;
    s.r[i] *= g;
  }
  return s;
}

/** Applies one channel's effect chain in the order the headphones are expected to (EQ → dynamics → pitch → reverb → pan). */
export function applyChain(input: Stereo, fx: ChannelEffects, only?: (keyof ChannelEffects)[]): Stereo {
  const use = (k: keyof ChannelEffects) => fx[k].enabled && (!only || only.includes(k));
  let s = copy(input);
  if (use('gate')) s = gate(s, fx.gate);
  if (use('eq')) s = applyEq(s, fx.eq.gains);
  if (use('compression')) s = compress(s, fx.compression);
  if (use('pitch')) s = pitchShift(s, fx.pitch.semitones);
  if (use('reverb')) s = reverb(s, fx.reverb);
  if (use('pan')) s = pan(s, fx.pan.balance);
  return normalizePeak(s);
}

// ───────────────────────── test signal ─────────────────────────

/**
 * Generated demo loop: plucked chords, bass, kick and hats with a quiet hiss floor
 * (so the noise gate has something to remove). No sample files required.
 */
export function makeTestSignal(fs = 22050, seconds = 6): Stereo {
  const n = Math.round(fs * seconds);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  const rand = rng(7);
  const bpm = 100;
  const beat = (60 / bpm) * fs;
  const chords = [
    [220, 277.18, 329.63],
    [196, 246.94, 293.66],
    [174.61, 220, 261.63],
    [196, 246.94, 329.63],
  ];
  const add = (start: number, len: number, fn: (t: number, i: number) => number, panPos: number) => {
    const gl = Math.cos(((panPos + 1) * Math.PI) / 4);
    const gr = Math.sin(((panPos + 1) * Math.PI) / 4);
    for (let i = 0; i < len && start + i < n; i++) {
      const v = fn(i / fs, i);
      l[start + i] += v * gl;
      r[start + i] += v * gr;
    }
  };
  const totalBeats = Math.floor(n / beat);
  for (let b = 0; b < totalBeats; b++) {
    const start = Math.round(b * beat);
    const chord = chords[Math.floor(b / 2) % chords.length];
    // plucked chord on every beat
    chord.forEach((f, k) =>
      add(
        start + k * 90,
        Math.round(fs * 0.9),
        (t) => 0.16 * Math.exp(-t * 4.5) * (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(4 * Math.PI * f * t)),
        -0.5 + k * 0.5,
      ),
    );
    // bass
    add(start, Math.round(beat * 0.9), (t) => 0.22 * Math.exp(-t * 3) * Math.sin(2 * Math.PI * (chord[0] / 2) * t), 0);
    // kick on 1 and 3
    if (b % 2 === 0)
      add(start, Math.round(fs * 0.25), (t) => 0.55 * Math.exp(-t * 18) * Math.sin(2 * Math.PI * (50 + 90 * Math.exp(-t * 30)) * t), 0);
    // hats on off-beats
    add(start + Math.round(beat / 2), Math.round(fs * 0.05), (t) => 0.08 * Math.exp(-t * 90) * rand(), 0.4);
  }
  // Leave the last 1.2 s with just a hiss floor so gating/reverb tails are audible.
  const silenceFrom = n - Math.round(fs * 1.2);
  for (let i = silenceFrom; i < n; i++) {
    l[i] *= Math.max(0, 1 - (i - silenceFrom) / (fs * 0.05));
    r[i] *= Math.max(0, 1 - (i - silenceFrom) / (fs * 0.05));
  }
  for (let i = 0; i < n; i++) {
    l[i] += 0.006 * rand();
    r[i] += 0.006 * rand();
  }
  return normalizePeak({ l, r, fs }, 0.8);
}

// ───────────────────────── ambient generators ─────────────────────────

function makeMono(type: BackgroundNoiseType, n: number, fs: number, seed: number): Float32Array {
  const rand = rng(seed);
  const x = new Float32Array(n);
  // pink noise state (Paul Kellet)
  let b0 = 0,
    b1 = 0,
    b2 = 0,
    b3 = 0,
    b4 = 0,
    b5 = 0,
    b6 = 0;
  const pink = () => {
    const w = rand();
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    const out = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
    b6 = w * 0.115926;
    return out * 0.11;
  };
  let brownState = 0;
  const brown = () => {
    brownState = (brownState + 0.02 * rand()) / 1.02;
    return brownState * 3.5;
  };
  const secs = n / fs;
  switch (type) {
    case 'white':
      for (let i = 0; i < n; i++) x[i] = rand() * 0.35;
      break;
    case 'pink':
      for (let i = 0; i < n; i++) x[i] = pink();
      break;
    case 'brown':
      for (let i = 0; i < n; i++) x[i] = brown();
      break;
    case 'rain': {
      for (let i = 0; i < n; i++) x[i] = pink() * 0.7;
      runBiquad(x, highpass(500, 0.7, fs));
      const drops = Math.round(secs * 70);
      for (let d = 0; d < drops; d++) {
        const at = Math.floor(((rand() + 1) / 2) * n);
        const amp = 0.05 + 0.12 * Math.abs(rand());
        const f = 2500 + 2500 * Math.abs(rand());
        for (let k = 0; k < fs * 0.02 && at + k < n; k++)
          x[at + k] += amp * Math.exp(-k / (fs * 0.003)) * Math.sin((2 * Math.PI * f * k) / fs);
      }
      break;
    }
    case 'ocean': {
      for (let i = 0; i < n; i++) x[i] = brown() * 0.6 + pink() * 0.5;
      runBiquad(x, lowpass(1200, 0.7, fs));
      // two swells per loop so the loop point stays seamless
      for (let i = 0; i < n; i++) {
        const ph = (i / n) * 2 * Math.PI * 2;
        x[i] *= 0.25 + 0.75 * Math.pow((1 - Math.cos(ph)) / 2, 1.6);
      }
      break;
    }
    case 'wind': {
      for (let i = 0; i < n; i++) x[i] = pink();
      // slowly moving band-pass, processed in blocks
      const block = 256;
      let y1 = 0,
        y2 = 0,
        x1 = 0,
        x2 = 0;
      for (let s = 0; s < n; s += block) {
        const ph = (s / n) * 2 * Math.PI;
        const c = bandpass(350 + 250 * Math.sin(ph) + 120 * Math.sin(ph * 3), 1.2, fs);
        for (let i = s; i < Math.min(n, s + block); i++) {
          const x0 = x[i];
          const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
          x2 = x1;
          x1 = x0;
          y2 = y1;
          y1 = y0;
          x[i] = y0 * (2.2 + 1.2 * Math.sin(ph * 2));
        }
      }
      break;
    }
    case 'forest': {
      for (let i = 0; i < n; i++) x[i] = pink() * 0.35;
      runBiquad(x, lowpass(2500, 0.7, fs));
      const chirps = Math.round(secs * 1.2);
      for (let c = 0; c < chirps; c++) {
        const at = Math.floor(((rand() + 1) / 2) * (n - fs * 0.4));
        const f0 = 2800 + 1600 * Math.abs(rand());
        const notes = 2 + Math.floor(Math.abs(rand()) * 4);
        for (let k = 0; k < notes; k++) {
          const st = at + Math.round(k * fs * 0.09);
          let ph = 0;
          for (let j = 0; j < fs * 0.06 && st + j < n; j++) {
            const t = j / (fs * 0.06);
            ph += (2 * Math.PI * (f0 + 900 * Math.sin(Math.PI * t))) / fs;
            x[st + j] += 0.05 * Math.sin(Math.PI * t) * Math.sin(ph);
          }
        }
      }
      break;
    }
    case 'fan': {
      for (let i = 0; i < n; i++) x[i] = brown() * 0.7 + pink() * 0.25;
      runBiquad(x, lowpass(900, 0.7, fs));
      const hum = (60 * Math.max(1, Math.round(secs))) / secs; // whole cycles per loop
      for (let i = 0; i < n; i++) {
        const t = i / fs;
        x[i] += 0.03 * Math.sin(2 * Math.PI * hum * 2 * t) + 0.012 * Math.sin(2 * Math.PI * hum * 4 * t);
        x[i] *= 1 + 0.04 * Math.sin((2 * Math.PI * i * 8) / n);
      }
      break;
    }
  }
  return x;
}

/** Seamless stereo ambience loop (end crossfaded into start). */
export function makeAmbientLoop(type: BackgroundNoiseType, fs = 22050, seconds = 8): Stereo {
  const fade = Math.round(fs * 0.5);
  const n = Math.round(fs * seconds);
  const total = n + fade;
  const make = (seed: number) => {
    const raw = makeMono(type, total, fs, seed);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = raw[i];
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      out[i] = raw[i] * t + raw[n + i] * (1 - t);
    }
    return out;
  };
  return normalizePeak({ l: make(11), r: make(23), fs }, 0.7);
}
