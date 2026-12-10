// Infono DSP blocks. All state is statically sized; nothing allocates.
// Every block exposes init(sampleRate) / reset() / configure(...) / process(...).
// configure() may be called from the audio context between blocks.
#pragma once
#include "../core/fw_base.hpp"
#include "biquad.hpp"

namespace infono {

constexpr int kEqBands = 10;
constexpr float kEqFreqs[kEqBands] = {31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000};
constexpr float kEqQ = 1.4142f;  // ≈ one-octave bandwidth

// Volume law shared by firmware and app: 0 = silent, 100 = 0 dB, 50 = -25 dB.
inline float volume_to_gain(float v) {
  if (v <= 0.f) return 0.f;
  return (float)db_to_lin(-50.0 * (1.0 - fw_clamp(v, 0.f, 100.f) / 100.0));
}

// Stereo balance (not a pan law: the centre position leaves both sides at 0 dB).
inline void balance_gains(float balance, float* gl, float* gr) {
  double th = (fw_clamp(balance, -100.f, 100.f) / 100.0 + 1.0) * kPi / 4.0;
  double s, c; fw_sincos(th, &s, &c);
  *gl = (float)fw_min(1.0, 1.41421356 * c);
  *gr = (float)fw_min(1.0, 1.41421356 * s);
}

// ------------------------------------------------------------------ smoothing
struct Smoother {
  // Linear ramp: reaches the target exactly after `ms` (true silence, no exponential tail).
  float value = 0, target = 0, inc = 0;
  u32 remaining = 0, rampLen = 1;
  void init(float sampleRate, float ms, float v) { rampLen = (u32)fw_max(1.f, ms * 0.001f * sampleRate); value = target = v; remaining = 0; }
  void set(float t) {
    if (t == target && (remaining || value == t)) return;
    target = t; remaining = rampLen; inc = (t - value) / (float)rampLen;
  }
  inline float tick() {
    if (remaining) { value += inc; if (--remaining == 0) value = target; }
    return value;
  }
  bool settled() const { return remaining == 0; }
  void snap() { value = target; remaining = 0; }
};

// ------------------------------------------------------------------ EQ / filters
struct StereoEq10 {
  Biquad band[2][kEqBands];
  bool active[kEqBands];
  float fs;
  void init(float sampleRate) { fs = sampleRate; for (int b = 0; b < kEqBands; ++b) active[b] = false; reset(); }
  void reset() { for (int s = 0; s < 2; ++s) for (int b = 0; b < kEqBands; ++b) band[s][b].reset(); }
  void configure(const float* gainsDb) {
    for (int b = 0; b < kEqBands; ++b) {
      bool on = fw_absf(gainsDb[b]) > 0.01f && kEqFreqs[b] < 0.45f * fs;
      BiquadCoeffs k = on ? BiquadCoeffs::peaking(kEqFreqs[b], kEqQ, gainsDb[b], fs) : BiquadCoeffs::identity();
      if (on && !active[b]) { band[0][b].reset(); band[1][b].reset(); }
      band[0][b].k = k; band[1][b].k = k; active[b] = on;
    }
  }
  void process(float* l, float* r, u32 n) {
    for (int b = 0; b < kEqBands; ++b)
      if (active[b]) { band[0][b].process(l, n); band[1][b].process(r, n); }
  }
};

struct StereoFilter {
  Biquad f[2];
  void reset() { f[0].reset(); f[1].reset(); }
  void set(const BiquadCoeffs& k) { f[0].k = k; f[1].k = k; }
  void process(float* l, float* r, u32 n) { f[0].process(l, n); f[1].process(r, n); }
};

// ------------------------------------------------------------------ pitch shift
// Two-grain delay-line pitch shifter with complementary sin^2 windows and
// correlation-aligned grain restarts (SOLA-style): whenever a grain restarts (its
// window is zero), its read offset is chosen within +/-5 ms to be in phase with the
// grain that is currently sounding. Without alignment the restarts cause phase
// jumps that move the perceived pitch by up to ~1-2 %; with it the error is a few
// cents. Constant memory, no FFT, latency ~ grain/2 + 5 ms (~25 ms).
struct PitchShifter {
  // >= grain + 2 * search + margin at INFONO_MAX_SAMPLE_RATE (4096 suffices up to 48 kHz)
  static constexpr u32 kLen = INFONO_MAX_SAMPLE_RATE <= 48000 ? 4096 : 8192;
  static_assert(kLen >= (u32)(0.052 * INFONO_MAX_SAMPLE_RATE) + 16, "pitch buffer too small");
  float buf[2][kLen];
  u32 w;
  float grain, phase, ratio, fs, search, prevBase[2], offs[2];
  u32 corrLen;
  Smoother wet;
  void init(float sampleRate) {
    fs = sampleRate; grain = 0.040f * sampleRate; search = (float)(u32)(0.005f * sampleRate);
    corrLen = (u32)(0.004f * sampleRate);
    w = 0; phase = 0; ratio = 1; offs[0] = offs[1] = 0; prevBase[0] = 0; prevBase[1] = grain * 0.5f;
    wet.init(sampleRate, 8.f, 0.f);
    fw_zero(buf, sizeof(buf));
  }
  void reset() { fw_zero(buf, sizeof(buf)); phase = 0; offs[0] = offs[1] = 0; }
  void configure(bool enabled, float semitones, bool lowLatency = false) {
    float g = (lowLatency ? 0.010f : 0.040f) * fs;
    if (g != grain) {                       // switching modes: restart grains cleanly
      grain = g; search = (float)(u32)((lowLatency ? 0.0015f : 0.005f) * fs);
      corrLen = (u32)((lowLatency ? 0.0015f : 0.004f) * fs);
      phase = 0; offs[0] = offs[1] = 0; prevBase[0] = 0; prevBase[1] = 0.5f * grain;
    }
    ratio = (float)fw_pow(2.0, semitones / 12.0);
    wet.set(enabled && fw_absf(semitones) > 0.01f ? 1.f : 0.f);
  }
  float latency_ms() const { return wet.target > 0.5f ? 1000.f * (0.5f * grain + search) / fs : 0.f; }
  inline float at(int s, i32 delay) const { return buf[s][(w - (u32)delay) & (kLen - 1)]; }
  inline float read(const float* b, float d) const {
    float pos = (float)w - d;            // fractional read position behind the writer
    while (pos < 0) pos += (float)kLen;
    u32 i = (u32)pos; float f = pos - (float)i;
    float y0 = b[(i - 1) & (kLen - 1)], y1 = b[i & (kLen - 1)], y2 = b[(i + 1) & (kLen - 1)], y3 = b[(i + 2) & (kLen - 1)];
    float c1 = 0.5f * (y2 - y0), c2 = y0 - 2.5f * y1 + 2.f * y2 - 0.5f * y3, c3 = 0.5f * (y3 - y0) + 1.5f * (y1 - y2);
    return ((c3 * f + c2) * f + c1) * f + y1;
  }
  // Best offset in [-search, +search] for a grain restarting at base delay `base`,
  // aligned with the sounding grain at delay `ref` (normalised cross-correlation).
  float score(i32 r0, i32 b0, i32 o, u32 stride) const {
    float xy = 0, yy = 1e-12f;
    for (u32 i = 0; i < corrLen; i += stride) {
      float x = at(0, r0 + (i32)i) + at(1, r0 + (i32)i);
      float y = at(0, b0 + o + (i32)i) + at(1, b0 + o + (i32)i);
      xy += x * y; yy += y * y;
    }
    return xy / fw_sqrtf(yy);
  }
  // Coarse-to-fine search (~3k multiply-adds per grain restart).
  float align(float base, float ref) {
    i32 r0 = (i32)(ref + 0.5f), b0 = (i32)(base + search + 0.5f), S = (i32)search;
    float best = -1e30f; i32 bestO = 0;
    for (i32 o = -S; o <= S; o += 6) { float s = score(r0, b0, o, 4); if (s > best) { best = s; bestO = o; } }
    i32 c = bestO;
    for (i32 o = fw_max(-S, c - 5); o <= fw_min(S, c + 5); ++o) { float s = score(r0, b0, o, 2); if (s > best) { best = s; bestO = o; } }
    return (float)bestO;
  }
  void process(float* l, float* r, u32 n) {
    if (wet.target < 0.5f && wet.value < 1e-4f) { wet.snap(); return; }
    const float step = (1.f - ratio);
    for (u32 i = 0; i < n; ++i) {
      buf[0][w] = l[i]; buf[1][w] = r[i];
      phase += step; while (phase >= grain) phase -= grain; while (phase < 0) phase += grain;
      float base[2] = {phase, phase + 0.5f * grain};
      if (base[1] >= grain) base[1] -= grain;
      for (int k = 0; k < 2; ++k) {
        if (fw_absf(base[k] - prevBase[k]) > 0.5f * grain) {   // grain k restarts (its window is ~0)
          int j = 1 - k;
          offs[k] = align(base[k], base[j] + search + offs[j] + 2.f);
        }
        prevBase[k] = base[k];
      }
      float d1 = base[0] + search + offs[0] + 2.f, d2 = base[1] + search + offs[1] + 2.f;
      float sw = fast_sin_cycles(0.5f * base[0] / grain);
      float g1 = sw * sw, g2 = 1.f - g1;
      float sl = g1 * read(buf[0], d1) + g2 * read(buf[0], d2);
      float sr = g1 * read(buf[1], d1) + g2 * read(buf[1], d2);
      float m = wet.tick();
      l[i] = l[i] * (1.f - m) + sl * m;
      r[i] = r[i] * (1.f - m) + sr * m;
      w = (w + 1) & (kLen - 1);
    }
  }
};

// ------------------------------------------------------------------ reverb
// Schroeder/Moorer network (Freeverb topology): 8 damped combs + 4 allpasses per side.
// Decay time (RT60) sets comb feedback; room size scales delay lengths.
struct Reverb {
  static constexpr int kCombs = 8, kAps = 4;
  static constexpr int kSpread = 23;
  static constexpr u32 kCombMax = (u32)((1617 + kSpread) * (double)INFONO_MAX_SAMPLE_RATE / 44100.0) + 2;
  static constexpr u32 kApMax = (u32)((556 + kSpread) * (double)INFONO_MAX_SAMPLE_RATE / 44100.0) + 2;
  float comb[2][kCombs][kCombMax];
  float ap[2][kAps][kApMax];
  u32 combLen[2][kCombs], apLen[2][kAps], combIdx[2][kCombs], apIdx[2][kAps];
  float combStore[2][kCombs];
  float feedback, damp, fs;
  Smoother mix;
  bool on;
  void init(float sampleRate) {
    fs = sampleRate; on = false; feedback = 0.8f; damp = 0.25f;
    mix.init(sampleRate, 20.f, 0.f);
    reset();
    configure(false, 40, 1.4f, 20);
  }
  void reset() {
    fw_zero(comb, sizeof(comb)); fw_zero(ap, sizeof(ap)); fw_zero(combStore, sizeof(combStore));
    fw_zero(combIdx, sizeof(combIdx)); fw_zero(apIdx, sizeof(apIdx));
  }
  void configure(bool enabled, float room, float decaySec, float mixPct) {
    static const int kc[kCombs] = {1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617};
    static const int ka[kAps] = {556, 441, 341, 225};
    double scale = (0.5 + 0.5 * fw_clamp(room, 0.f, 100.f) / 100.0) * fs / 44100.0;
    double avg = 0;
    for (int s = 0; s < 2; ++s) {
      for (int c = 0; c < kCombs; ++c) {
        u32 L = (u32)((kc[c] + s * kSpread) * scale); L = fw_clamp<u32>(L, 8, kCombMax - 1);
        combLen[s][c] = L; if (combIdx[s][c] >= L) combIdx[s][c] = 0; avg += L;
      }
      for (int a = 0; a < kAps; ++a) {
        u32 L = (u32)((ka[a] + s * kSpread) * fs / 44100.0); L = fw_clamp<u32>(L, 4, kApMax - 1);
        apLen[s][a] = L; if (apIdx[s][a] >= L) apIdx[s][a] = 0;
      }
    }
    avg /= (2.0 * kCombs);
    double t60 = fw_clamp(decaySec, 0.1f, 10.f);
    feedback = (float)fw_min(0.985, fw_pow(10.0, -3.0 * (avg / fs) / t60));
    damp = (float)(0.15 + 0.3 * (1.0 - fw_clamp(room, 0.f, 100.f) / 100.0));
    if (enabled && !on) reset();
    on = enabled;
    mix.set(enabled ? fw_clamp(mixPct, 0.f, 100.f) / 100.f : 0.f);
  }
  void process(float* l, float* r, u32 n) {
    if (!on && mix.value < 1e-4f) { mix.snap(); return; }
    for (u32 i = 0; i < n; ++i) {
      float in = (l[i] + r[i]) * 0.015f;
      float out[2];
      for (int s = 0; s < 2; ++s) {
        float acc = 0;
        for (int c = 0; c < kCombs; ++c) {
          float* b = comb[s][c]; u32& k = combIdx[s][c];
          float y = b[k];
          combStore[s][c] = y * (1.f - damp) + combStore[s][c] * damp;
          b[k] = in + combStore[s][c] * feedback;
          if (++k >= combLen[s][c]) k = 0;
          acc += y;
        }
        for (int a = 0; a < kAps; ++a) {
          float* b = ap[s][a]; u32& k = apIdx[s][a];
          float bo = b[k];
          float y = -acc + bo;
          b[k] = acc + bo * 0.5f;
          if (++k >= apLen[s][a]) k = 0;
          acc = y;
        }
        out[s] = acc;
      }
      float m = mix.tick();
      l[i] = l[i] * (1.f - m) + out[0] * m;
      r[i] = r[i] * (1.f - m) + out[1] * m;
    }
    for (int s = 0; s < 2; ++s) for (int c = 0; c < kCombs; ++c)
      if (fw_absf(combStore[s][c]) < 1e-25f) combStore[s][c] = 0;
  }
};

// ------------------------------------------------------------------ dynamics
struct Compressor {
  float threshold = -18, ratio = 3, makeup = 3, knee = 6;
  float atk = 0, rel = 0, grDb = 0, fs = 48000, minGrBlock = 0;
  bool on = false;
  void init(float sampleRate) { fs = sampleRate; grDb = 0; on = false; }
  void reset() { grDb = 0; }
  void configure(bool enabled, float thrDb, float r, float attackMs, float releaseMs, float makeupDb) {
    on = enabled; threshold = thrDb; ratio = fw_max(1.f, r); makeup = makeupDb;
    atk = smooth_coeff(attackMs, fs); rel = smooth_coeff(releaseMs, fs);
  }
  // Static curve: gain reduction (<= 0 dB) for an input level in dB.
  float curve(float xDb) const {
    float over = xDb - threshold, slope = 1.f / ratio - 1.f;
    if (2.f * over < -knee) return 0.f;
    if (2.f * over > knee) return slope * over;
    float t = over + knee * 0.5f;
    return slope * t * t / (2.f * knee);
  }
  void process(float* l, float* r, u32 n) {
    minGrBlock = 0;
    if (!on) { grDb = 0; return; }
    for (u32 i = 0; i < n; ++i) {
      float x = fw_max(fw_absf(l[i]), fw_absf(r[i]));
      float target = curve(fast_lin_to_db(x));
      float c = target < grDb ? atk : rel;
      grDb = target + (grDb - target) * c;
      float g = fast_db_to_lin(grDb + makeup);
      l[i] *= g; r[i] *= g;
      if (grDb < minGrBlock) minGrBlock = grDb;
    }
  }
};

struct NoiseGate {
  float openDb = -50, closeDb = -54, rangeGain = 1e-4f;
  float atk = 0, rel = 0, env = 0, envRel = 0, gain = 1, fs = 48000;
  u32 holdSamples = 0, holdCount = 0;
  bool on = false, open = true;
  void init(float sampleRate) { fs = sampleRate; envRel = smooth_coeff(5.f, fs); reset(); }
  void reset() { env = 0; gain = 1; holdCount = 0; open = true; }
  void configure(bool enabled, float thrDb, float attackMs, float holdMs, float releaseMs) {
    if (enabled && !on) { gain = 1; open = true; }
    on = enabled; openDb = thrDb; closeDb = thrDb - 4.f;
    atk = smooth_coeff(attackMs, fs); rel = smooth_coeff(releaseMs, fs);
    holdSamples = (u32)(holdMs * 0.001f * fs);
  }
  void process(float* l, float* r, u32 n) {
    if (!on) { gain = 1; open = true; return; }
    for (u32 i = 0; i < n; ++i) {
      float x = fw_max(fw_absf(l[i]), fw_absf(r[i]));
      env = x > env ? x : env * envRel;
      float db = fast_lin_to_db(env);
      if (db >= openDb) { open = true; holdCount = holdSamples; }
      else if (db < closeDb) { if (holdCount) --holdCount; else open = false; }
      float target = open ? 1.f : rangeGain;
      float c = target > gain ? atk : rel;
      gain = target + (gain - target) * c;
      l[i] *= gain; r[i] *= gain;
    }
  }
};

// Instant-attack peak limiter: output never exceeds the ceiling.
struct PeakLimiter {
  float ceiling = 0.89f, g = 1, rel = 0, minG = 1;
  u32 limitedSamples = 0;
  void init(float sampleRate, float releaseMs = 80.f) { rel = smooth_coeff(releaseMs, sampleRate); g = 1; }
  void set_ceiling_db(float db) { ceiling = (float)db_to_lin(db); }
  void reset() { g = 1; }
  inline float gain_for(float peak) {
    float need = peak > ceiling ? ceiling / peak : 1.f;
    g = 1.f + (g - 1.f) * rel;                 // release towards unity
    if (need < g) g = need;                    // instant attack
    if (g < minG) minG = g;
    if (need < 1.f) ++limitedSamples;
    return g;
  }
  void process_stereo(float* l, float* r, u32 n) {
    for (u32 i = 0; i < n; ++i) {
      float gg = gain_for(fw_max(fw_absf(l[i]), fw_absf(r[i])));
      l[i] = fw_clamp(l[i] * gg, -ceiling, ceiling);
      r[i] = fw_clamp(r[i] * gg, -ceiling, ceiling);
    }
  }
  void process_mono(float* x, u32 n) {
    for (u32 i = 0; i < n; ++i) x[i] = fw_clamp(x[i] * gain_for(fw_absf(x[i])), -ceiling, ceiling);
  }
  float take_gr_db() { float d = (float)lin_to_db(minG); minG = 1; return d; }
};

// ------------------------------------------------------------------ noise
enum NoiseType { NOISE_WHITE, NOISE_PINK, NOISE_BROWN, NOISE_RAIN, NOISE_OCEAN, NOISE_WIND, NOISE_FOREST, NOISE_FAN };

struct NoiseGenerator {
  Rng rng[2];
  float pk[2][7], brown[2], lfo, lfoInc, chirpPhase, chirpFreq, chirpEnv, humPhase, fs;
  Biquad bp[2], lp[2];
  int type;
  void init(float sampleRate) {
    fs = sampleRate; rng[0].seed(0x1234567u); rng[1].seed(0x89ABCDEu);
    fw_zero(pk, sizeof(pk)); brown[0] = brown[1] = 0; lfo = 0; lfoInc = 0;
    chirpPhase = chirpFreq = chirpEnv = humPhase = 0; type = -1;
    configure(NOISE_PINK);
  }
  void configure(int t) {
    if (t == type) return;
    type = t;
    BiquadCoeffs b = BiquadCoeffs::identity(), l = BiquadCoeffs::identity();
    if (t == NOISE_RAIN) { b = BiquadCoeffs::highpass(1500, 0.7, fs); }
    if (t == NOISE_WIND) { b = BiquadCoeffs::lowpass(800, 2.0, fs); }
    if (t == NOISE_OCEAN) { l = BiquadCoeffs::lowpass(900, 0.7, fs); }
    if (t == NOISE_FAN) { l = BiquadCoeffs::lowpass(600, 0.7, fs); }
    for (int s = 0; s < 2; ++s) { bp[s].k = b; lp[s].k = l; bp[s].reset(); lp[s].reset(); }
  }
  inline float pink(int s, float w) {
    float* b = pk[s];
    b[0] = 0.99886f * b[0] + w * 0.0555179f; b[1] = 0.99332f * b[1] + w * 0.0750759f;
    b[2] = 0.96900f * b[2] + w * 0.1538520f; b[3] = 0.86650f * b[3] + w * 0.3104856f;
    b[4] = 0.55000f * b[4] + w * 0.5329522f; b[5] = -0.7616f * b[5] - w * 0.0168980f;
    float y = b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + w * 0.5362f; b[6] = w * 0.115926f;
    return y * 0.11f;
  }
  inline float brownian(int s, float w) { brown[s] = (brown[s] + 0.02f * w) * 0.998f; return brown[s] * 3.5f; }
  // Adds generated noise at `gain` into l/r.
  void process(float* l, float* r, u32 n, float gain) {
    for (u32 i = 0; i < n; ++i) {
      lfo += 1.f / fs; if (lfo > 1000.f) lfo -= 1000.f;
      float o[2];
      for (int s = 0; s < 2; ++s) {
        float w = rng[s].bipolar(), y;
        switch (type) {
          case NOISE_WHITE: y = w * 0.5f; break;
          case NOISE_PINK: y = pink(s, w); break;
          case NOISE_BROWN: y = brownian(s, w); break;
          case NOISE_RAIN: {
            y = bp[s].tick(pink(s, w)) * 0.9f;
            if ((rng[s].next() & 0x7FF) == 0) y += rng[s].bipolar() * 0.6f;  // droplets
            break;
          }
          case NOISE_OCEAN: {
            float swell = 0.55f + 0.45f * fast_sin_cycles(0.08f * lfo + s * 0.11f);
            y = lp[s].tick(brownian(s, w)) * swell * 1.4f; break;
          }
          case NOISE_WIND: {
            float gust = 0.6f + 0.4f * fast_sin_cycles(0.13f * lfo + s * 0.16f);
            y = bp[s].tick(w) * gust * 0.8f; break;
          }
          case NOISE_FOREST: {
            y = pink(s, w) * 0.35f;
            if (s == 0) {
              if (chirpEnv < 1e-3f && (rng[0].next() % (u32)(fs * 2.5f)) == 0) { chirpEnv = 1.f; chirpFreq = 2500.f + rng[0].unit() * 2000.f; }
              chirpEnv *= 0.99985f; chirpFreq *= 1.00003f;
              chirpPhase += chirpFreq / fs; if (chirpPhase > 1.f) chirpPhase -= 1.f;
            }
            y += fast_sin_cycles(chirpPhase) * chirpEnv * 0.15f * (s ? 0.7f : 1.f);
            break;
          }
          default: {  // fan
            if (s == 0) { humPhase += 98.f / fs; if (humPhase > 1.f) humPhase -= 1.f; }
            y = lp[s].tick(brownian(s, w)) * 1.2f + fast_sin_cycles(humPhase) * 0.04f;
            break;
          }
        }
        o[s] = y;
      }
      l[i] += o[0] * gain; r[i] += o[1] * gain;
    }
  }
};

}  // namespace infono
