// Built-in measurement suite. Runs the real firmware (Device + Engine) on a scratch
// instance with deterministic test signals and compares numerical measurements
// against acceptance windows. Shared by the native test runner, the simulator's
// Engineering Mode dashboard (via WebAssembly) and the manufacturer export.
#include "../include/infono/infono.h"
#include "../core/instance.hpp"

using namespace infono;

namespace {

constexpr u32 kBlock = 256;
float gEnvL[kBlock], gEnvR[kBlock], gMusL[kBlock], gMusR[kBlock], gMonL[kBlock], gMonR[kBlock];
float gDrv[kDriverCount][kBlock];
constexpr u32 kCapMax = 48000;
float gCap[kCapMax];

struct Sig {
  int kind = 0;        // 0 none, 1 sine, 2 impulse (first sample), 3 white noise
  float freq = 1000, amp = 0.1f;
  bool left = true, right = true;
};

struct Meas {
  double drvSs[kDriverCount] = {0};
  double drvPeak[kDriverCount] = {0};
  double monSs[2] = {0}, monPeak[2] = {0};
  double inSs = 0;
  double n = 0;
  u32 capLen = 0;
  float drvRms(int d) const { return n > 0 ? (float)fw_sqrt(drvSs[d] / n) : 0.f; }
};

struct Ctx {
  infono_test_result* out;
  u32 max, count;
  void add(const char* name, const char* unit, float measured, float lo, float hi) {
    if (count >= max) return;
    infono_test_result& r = out[count++];
    r.name = name; r.unit = unit; r.measured = measured; r.lo = lo; r.hi = hi;
    r.passed = (measured >= lo && measured <= hi && fw_isfinite(measured)) ? 1 : 0;
  }
};

// capture: -1 none, 0..11 driver, 100 = sum of env-left drivers, 101 = sum of music-left drivers, 200 = monitor L
void render(infono_instance* in, double seconds, double settle, const Sig& env, const Sig& mus, Meas* m, int capture = -1,
            u32 startSample = 0) {
  float fs = in->dev.engine.fs;
  u32 total = (u32)(seconds * fs), settleN = (u32)(settle * fs);
  Rng rng; rng.seed(12345);
  float* drv[kDriverCount];
  for (int d = 0; d < kDriverCount; ++d) drv[d] = gDrv[d];
  for (u32 pos = 0; pos < total; pos += kBlock) {
    u32 n = fw_min(kBlock, total - pos);
    for (u32 i = 0; i < n; ++i) {
      u32 t = startSample + pos + i;
      auto gen = [&](const Sig& s) -> float {
        if (s.kind == 1) return s.amp * (float)fw_sin(kTwoPi * s.freq * (double)t / fs);
        if (s.kind == 2) return t == 0 ? s.amp : 0.f;
        if (s.kind == 3) return s.amp * rng.bipolar();
        return 0.f;
      };
      float e = gen(env), u = gen(mus);
      gEnvL[i] = env.left ? e : 0.f; gEnvR[i] = env.right ? e : 0.f;
      gMusL[i] = mus.left ? u : 0.f; gMusR[i] = mus.right ? u : 0.f;
      if (pos + i >= settleN) m->inSs += (double)e * e + (double)u * u;
    }
    infono_process(in, gEnvL, gEnvR, gMusL, gMusR, gMonL, gMonR, drv, n);
    for (u32 i = 0; i < n; ++i) {
      if (pos + i < settleN) continue;
      for (int d = 0; d < kDriverCount; ++d) {
        double v = gDrv[d][i]; m->drvSs[d] += v * v;
        if (fw_abs(v) > m->drvPeak[d]) m->drvPeak[d] = fw_abs(v);
      }
      m->monSs[0] += (double)gMonL[i] * gMonL[i]; m->monSs[1] += (double)gMonR[i] * gMonR[i];
      if (fw_absf(gMonL[i]) > m->monPeak[0]) m->monPeak[0] = fw_absf(gMonL[i]);
      if (fw_absf(gMonR[i]) > m->monPeak[1]) m->monPeak[1] = fw_absf(gMonR[i]);
      m->n += 1;
      if (capture >= 0 && m->capLen < kCapMax) {
        float v = 0;
        if (capture < kDriverCount) v = gDrv[capture][i];
        else if (capture == 100) v = gDrv[0][i] + gDrv[1][i] + gDrv[2][i];
        else if (capture == 101) v = gDrv[6][i] + gDrv[7][i] + gDrv[8][i];
        else if (capture == 200) v = gMonL[i];
        gCap[m->capLen++] = v;
      }
    }
  }
}

float db(double x) { return (float)lin_to_db(x); }

infono_instance* fresh(void* mem, usize size, float fs, const infono_hal* hal = nullptr) {
  infono_instance* in = infono_create(mem, size, hal, fs);
  // Neutral measurement state: unity volumes, no protective ceilings in the way.
  infono_param_set(in, kParams[P_ENV_VOLUME].id, 100);
  infono_param_set(in, kParams[P_MUS_VOLUME].id, 100);
  infono_param_set(in, kParams[P_SAFE_SUDDEN_SOUND].id, 0);
  infono_param_set(in, kParams[P_MON_GAIN].id, 0);
  return in;
}
void setp(infono_instance* in, int idx, float v) { infono_param_set(in, kParams[idx].id, v); }

// Dominant frequency near `guess` (±25 %): Hann-windowed Goertzel scan + parabolic refinement.
// Robust to the grain cross-fades of the pitch shifter, unlike zero-crossing counting.
float peak_freq(const float* x, u32 n, float fs, float guess) {
  if (n > 32768) n = 32768;
  auto mag = [&](double f) {
    double w = kTwoPi * f / fs, s, c; fw_sincos(w, &s, &c);
    double k = 2 * c, s1 = 0, s2 = 0;
    for (u32 i = 0; i < n; ++i) {
      double hann = 0.5 - 0.5 * fw_cos(kTwoPi * i / (n - 1));
      double s0 = x[i] * hann + k * s1 - s2; s2 = s1; s1 = s0;
    }
    return s1 * s1 + s2 * s2 - k * s1 * s2;
  };
  double best = 0, bf = guess, step = guess * 0.002;
  for (double f = guess * 0.75; f <= guess * 1.25; f += step) { double m = mag(f); if (m > best) { best = m; bf = f; } }
  double a = mag(bf - step), b = best, c2 = mag(bf + step);
  double den = a - 2 * b + c2;
  return (float)(den != 0 ? bf + 0.5 * step * (a - c2) / den : bf);
}

// Memory-backed storage HAL for the persistence test.
struct MemStore { u8 data[2][8192]; u32 len[2]; };
MemStore gStore;
u32 st_read(void* u, u32 key, u8* buf, u32 cap) {
  MemStore* s = (MemStore*)u; if (key < 1 || key > 2) return 0;
  u32 n = fw_min(cap, s->len[key - 1]); fw_copy(buf, s->data[key - 1], n); return n;
}
int st_write(void* u, u32 key, const u8* buf, u32 len) {
  MemStore* s = (MemStore*)u; if (key < 1 || key > 2 || len > 8192) return 0;
  fw_copy(s->data[key - 1], buf, len); s->len[key - 1] = len; return 1;
}

// Captures the last response frame for protocol tests.
u8 gLastFrame[proto::kMaxFrame]; u32 gLastLen;
void cap_frame(void*, u32, const u8* d, u32 n) { if (n <= sizeof(gLastFrame)) { fw_copy(gLastFrame, d, n); gLastLen = n; } }

u8 command(infono_instance* in, u16 cmd, const u8* payload, u32 len) {
  u8 frame[proto::kMaxFrame];
  u32 n = proto::build_frame(frame, proto::T_COMMAND, 7, cmd, payload, len);
  gLastLen = 0;
  infono_handle_frame(in, 0, frame, n);
  if (gLastLen < proto::kHeader + 1) return 0xFF;
  return gLastFrame[proto::kHeader];
}

}  // namespace

extern "C" infono_u32 infono_selftest(void* mem, infono_size size, infono_test_result* results, infono_u32 max) {
  Ctx c{results, max, 0};
  if (!mem || size < infono_instance_size()) return 0;
  const float fs = 48000.f;

  // 1. Channel isolation (both directions).
  {
    infono_instance* in = fresh(mem, size, fs);
    Sig e; e.kind = 1; e.freq = 1000; e.amp = 0.1f; Sig none; Meas m;
    render(in, 0.5, 0.2, e, none, &m);
    double env = 0, mus = 0;
    for (int d = 0; d < 6; ++d) env += m.drvSs[d];
    for (int d = 6; d < 12; ++d) mus += m.drvSs[d];
    c.add("Isolation: env signal leaking into music drivers", "dB", db(fw_sqrt(mus / (env + 1e-30))), -400, -120);
    in = fresh(mem, size, fs); Meas m2;
    render(in, 0.5, 0.2, none, e, &m2);
    env = mus = 0;
    for (int d = 0; d < 6; ++d) env += m2.drvSs[d];
    for (int d = 6; d < 12; ++d) mus += m2.drvSs[d];
    c.add("Isolation: music signal leaking into env drivers", "dB", db(fw_sqrt(env / (mus + 1e-30))), -400, -120);
  }
  // 2. Volume accuracy (law: 100 = 0 dB, 50 = -25 dB, 80 = -10 dB).
  {
    infono_instance* in = fresh(mem, size, fs);
    setp(in, P_ENV_VOLUME, 50);
    Sig e; e.kind = 1; e.freq = 1000; e.amp = 0.1f; e.right = false; Sig none; Meas m;
    render(in, 0.5, 0.2, e, none, &m, 100);
    double rin = 0.1 / 1.41421356, ss = 0; for (u32 i = 0; i < m.capLen; ++i) ss += (double)gCap[i] * gCap[i];
    c.add("Environmental volume 50 % gain (expect -25 dB)", "dB", db(fw_sqrt(ss / m.capLen) / rin), -25.2f, -24.8f);
    in = fresh(mem, size, fs);
    setp(in, P_MUS_VOLUME, 80);
    Meas m2; Sig u = e;
    render(in, 0.5, 0.2, none, u, &m2, 101);
    ss = 0; for (u32 i = 0; i < m2.capLen; ++i) ss += (double)gCap[i] * gCap[i];
    c.add("Music volume 80 % gain (expect -10 dB)", "dB", db(fw_sqrt(ss / m2.capLen) / rin), -10.2f, -9.8f);
  }
  // 3. Muting silences the six drivers of the channel only.
  {
    infono_instance* in = fresh(mem, size, fs);
    setp(in, P_ENV_MUTE, 1);
    Sig e; e.kind = 1; e.amp = 0.1f; Meas m;
    render(in, 0.5, 0.2, e, e, &m);
    double env = 0, mus = 0;
    for (int d = 0; d < 6; ++d) env += m.drvSs[d];
    for (int d = 6; d < 12; ++d) mus += m.drvSs[d];
    c.add("Env mute: env driver level", "dBFS", db(fw_sqrt(env / 6 / m.n)), -400, -100);
    c.add("Env mute: music drivers unaffected", "dBFS", db(fw_sqrt(mus / 6 / m.n)), -40, -20);
  }
  // 4. Crossover: magnitude sum flatness (design) and band routing (measured).
  {
    for (int slope = 0; slope < 2; ++slope) {
      XoverDesign d = XoverDesign::make(300, 3000, slope, true, fs);
      double worst = 0;
      for (int k = 0; k <= 60; ++k) {
        double f = 20.0 * fw_pow(1000.0, k / 60.0), sr = 0, si = 0;
        for (int b = 0; b < 3; ++b) { double r, i; d.band_response(b, f, fs, &r, &i); sr += r; si += i; }
        double dev = fw_abs(lin_to_db(fw_sqrt(sr * sr + si * si)));
        if (dev > worst) worst = dev;
      }
      c.add(slope ? "Crossover LR4 summed magnitude deviation 20 Hz-20 kHz" : "Crossover LR2 summed magnitude deviation 20 Hz-20 kHz",
            "dB", (float)worst, 0, 0.05f);
    }
    infono_instance* in = fresh(mem, size, fs);
    double worst = 0;
    static const float kF[] = {50, 150, 300, 700, 1500, 3000, 6000, 12000};
    for (float f : kF) {
      Sig e; e.kind = 1; e.freq = f; e.amp = 0.1f; e.right = false; Sig none; Meas m;
      render(in, 0.25, 0.12, e, none, &m, 100);
      double ss = 0; for (u32 i = 0; i < m.capLen; ++i) ss += (double)gCap[i] * gCap[i];
      double dev = fw_abs(lin_to_db(fw_sqrt(ss / m.capLen) / (0.1 / 1.41421356)));
      if (dev > worst) worst = dev;
    }
    c.add("Crossover measured sum of 3 drivers vs input (8 tones)", "dB", (float)worst, 0, 0.1f);
    struct { float f; int band; const char* name; } routes[] = {
      {80, BAND_LOW, "Band routing: 80 Hz low driver dominance"},
      {1000, BAND_MID, "Band routing: 1 kHz mid driver dominance"},
      {10000, BAND_HIGH, "Band routing: 10 kHz high driver dominance"}};
    for (auto& rt : routes) {
      in = fresh(mem, size, fs);
      Sig e; e.kind = 1; e.freq = rt.f; e.amp = 0.1f; Sig none; Meas m;
      render(in, 0.3, 0.15, e, none, &m);
      double target = m.drvSs[rt.band], others = 0;
      for (int b = 0; b < 3; ++b) if (b != rt.band) others += m.drvSs[b];
      c.add(rt.name, "dB", db(fw_sqrt(target / (others + 1e-30))), 15, 400);
    }
  }
  // 5. Twelve-driver routing: one source at a time must reach exactly its three drivers.
  {
    int worstLeak = -400; float leakMax = -400;
    for (int ch = 0; ch < 2; ++ch) for (int side = 0; side < 2; ++side) {
      infono_instance* in = fresh(mem, size, fs);
      Sig s; s.kind = 3; s.amp = 0.1f; s.left = side == 0; s.right = side == 1; Sig none; Meas m;
      render(in, 0.3, 0.1, ch == 0 ? s : none, ch == 0 ? none : s, &m);
      double on = 0, off = 0;
      for (int d = 0; d < kDriverCount; ++d) {
        if (driver_channel(d) == ch && driver_side(d) == side) on += m.drvSs[d]; else off += m.drvSs[d];
      }
      float leak = db(fw_sqrt(off / (on + 1e-30)));
      if (leak > leakMax) { leakMax = leak; worstLeak = ch * 2 + side; }
    }
    (void)worstLeak;
    c.add("12-driver routing: worst leakage outside target 3 drivers", "dB", leakMax, -400, -120);
  }
  // 6. Pitch shifting accuracy.
  {
    static const struct { float st; const char* name; } kPs[] = {
      {12, "Pitch +12 st on 440 Hz (expect 880 Hz)"}, {-12, "Pitch -12 st on 440 Hz (expect 220 Hz)"},
      {7, "Pitch +7 st on 440 Hz (expect 659.3 Hz)"}};
    for (auto& ps : kPs) {
      infono_instance* in = fresh(mem, size, fs);
      setp(in, P_MUS_PITCH_ENABLE, 1); setp(in, P_MUS_PITCH_SEMITONES, ps.st);
      Sig u; u.kind = 1; u.freq = 440; u.amp = 0.2f; Sig none; Meas m;
      render(in, 1.2, 0.2, none, u, &m, 101);
      float expected = 440.f * (float)fw_pow(2.0, ps.st / 12.0);
      float f = peak_freq(gCap, m.capLen, fs, expected);
      c.add(ps.name, "Hz", f, expected * 0.995f, expected * 1.005f);
    }
  }
  // 6b. Latency of the environmental (hear-through) path.
  {
    infono_instance* in = fresh(mem, size, fs);
    Sig none; Meas warm; render(in, 0.05, 0.0, none, none, &warm);
    Sig e; e.kind = 2; e.amp = 0.5f; e.right = false; Meas m;
    render(in, 0.05, 0.0, e, none, &m, 100, 0);
    u32 onset = 0; while (onset < m.capLen && fw_absf(gCap[onset]) < 1e-4f) ++onset;
    c.add("Env path latency, default settings (impulse onset)", "samples", (float)onset, 0, 0);
    u32 pk = 0; for (u32 i = 0; i < m.capLen; ++i) if (fw_absf(gCap[i]) > fw_absf(gCap[pk])) pk = i;
    c.add("Env path impulse peak (crossover phase only)", "ms", 1000.f * pk / fs, 0, 0.5f);
    XoverDesign d = XoverDesign::make(300, 3000, XO_LR4, true, fs);
    double df = 5, r1, i1, r2, i2, sr1 = 0, si1 = 0, sr2 = 0, si2 = 0;
    for (int b = 0; b < 3; ++b) { d.band_response(b, 1000 - df, fs, &r1, &i1); sr1 += r1; si1 += i1; d.band_response(b, 1000 + df, fs, &r2, &i2); sr2 += r2; si2 += i2; }
    auto ang = [](double re, double im) { double a = 0; // atan2 via series-free method: use argument of complex number
      double r = fw_sqrt(re * re + im * im); if (r == 0) return 0.0; double c0 = re / r, s0 = im / r;
      // binary search angle in [-pi, pi]
      double lo = -kPi, hi = kPi; for (int k = 0; k < 60; ++k) { a = 0.5 * (lo + hi); double s, c; fw_sincos(a, &s, &c);
        if (c * s0 - s * c0 > 0) lo = a; else hi = a; } return a; };
    double p1 = ang(sr1, si1), p2 = ang(sr2, si2), dp = p2 - p1; while (dp > kPi) dp -= kTwoPi; while (dp < -kPi) dp += kTwoPi;
    c.add("Crossover group delay at 1 kHz (LR4 300 Hz / 3 kHz)", "ms", (float)(-dp / (kTwoPi * 2 * df) * 1000.0), 0, 0.5f);
    setp(in, P_ENV_PITCH_ENABLE, 1); setp(in, P_ENV_PITCH_SEMITONES, 3);
    Meas t0; render(in, 0.05, 0.0, none, none, &t0);
    infono_telemetry t; infono_get_telemetry(in, &t);
    c.add("Env pitch shift, low-latency mode (default): added latency", "ms", t.latency_ms, 0, 8);
    setp(in, P_ENV_PITCH_MODE, 0); render(in, 0.05, 0.0, none, none, &t0); infono_get_telemetry(in, &t);
    c.add("Env pitch shift, quality mode: added latency", "ms", t.latency_ms, 20, 30);
  }
  // 6c. Pitch accuracy in low-latency mode.
  {
    infono_instance* in = fresh(mem, size, fs);
    setp(in, P_MUS_PITCH_ENABLE, 1); setp(in, P_MUS_PITCH_SEMITONES, 7); setp(in, P_MUS_PITCH_MODE, 1);
    Sig u; u.kind = 1; u.freq = 440; u.amp = 0.2f; Sig none; Meas m;
    render(in, 1.2, 0.2, none, u, &m, 101);
    float expected = 440.f * (float)fw_pow(2.0, 7 / 12.0);
    c.add("Pitch +7 st, low-latency mode (expect 659.3 Hz)", "Hz", peak_freq(gCap, m.capLen, fs, expected), expected * 0.99f, expected * 1.01f);
  }
  // 7. Equalizer response.
  {
    infono_instance* in = fresh(mem, size, fs);
    setp(in, P_ENV_EQ_ENABLE, 1); setp(in, P_ENV_EQ_GAIN_1K, 6);
    Sig e; e.kind = 1; e.freq = 1000; e.amp = 0.05f; e.right = false; Sig none; Meas m;
    render(in, 0.4, 0.2, e, none, &m, 100);
    double ss = 0; for (u32 i = 0; i < m.capLen; ++i) ss += (double)gCap[i] * gCap[i];
    c.add("EQ +6 dB at 1 kHz band: gain at 1 kHz", "dB", db(fw_sqrt(ss / m.capLen) / (0.05 / 1.41421356)), 5.7f, 6.3f);
    Meas m2; e.freq = 125;
    render(in, 0.4, 0.2, e, none, &m2, 100);
    ss = 0; for (u32 i = 0; i < m2.capLen; ++i) ss += (double)gCap[i] * gCap[i];
    c.add("EQ +6 dB at 1 kHz band: gain at 125 Hz (3 octaves away)", "dB", db(fw_sqrt(ss / m2.capLen) / (0.05 / 1.41421356)), -0.3f, 0.3f);
  }
  // 8. Stereo balance.
  {
    infono_instance* in = fresh(mem, size, fs);
    setp(in, P_MUS_PAN_ENABLE, 1); setp(in, P_MUS_PAN_BALANCE, -100);
    Sig u; u.kind = 1; u.amp = 0.1f; Sig none; Meas m;
    render(in, 0.4, 0.2, none, u, &m);
    double l = m.drvSs[6] + m.drvSs[7] + m.drvSs[8], r = m.drvSs[9] + m.drvSs[10] + m.drvSs[11];
    c.add("Pan full left: right music drivers relative to left", "dB", db(fw_sqrt(r / (l + 1e-30))), -400, -100);
    setp(in, P_MUS_PAN_BALANCE, 50);
    Meas m2; render(in, 0.4, 0.2, none, u, &m2);
    l = m2.drvSs[6] + m2.drvSs[7] + m2.drvSs[8]; r = m2.drvSs[9] + m2.drvSs[10] + m2.drvSs[11];
    c.add("Pan +50: left attenuation (expect -5.33 dB)", "dB", db(fw_sqrt(l / r)), -5.6f, -5.1f);
  }
  // 9. Compression.
  {
    infono_instance* in = fresh(mem, size, fs);
    setp(in, P_MUS_COMP_ENABLE, 1); setp(in, P_MUS_COMP_THRESHOLD, -18); setp(in, P_MUS_COMP_RATIO, 3);
    setp(in, P_MUS_COMP_ATTACK, 1); setp(in, P_MUS_COMP_RELEASE, 500); setp(in, P_MUS_COMP_MAKEUP, 0);
    setp(in, P_MUS_LIMIT_ENABLE, 0);
    Sig u; u.kind = 1; u.amp = (float)db_to_lin(-6); u.right = false; Sig none; Meas m;
    render(in, 1.0, 0.6, none, u, &m, 101);
    float pk = 0; for (u32 i = 0; i < m.capLen; ++i) pk = fw_max(pk, fw_absf(gCap[i]));
    c.add("Compressor -6 dBFS in, -18 dB thr, 3:1 (expect -14 dBFS out)", "dBFS", db(pk), -15.f, -13.f);
    infono_telemetry t; infono_get_telemetry(in, &t);
    c.add("Compressor gain-reduction telemetry", "dB", t.ch[1].comp_gr_db, -9.f, -7.f);
  }
  // 10. Noise gate.
  {
    infono_instance* in = fresh(mem, size, fs);
    setp(in, P_ENV_GATE_ENABLE, 1); setp(in, P_ENV_GATE_THRESHOLD, -50); setp(in, P_ENV_GATE_RELEASE, 50);
    setp(in, P_ENV_GATE_HOLD, 10);
    Sig e; e.kind = 1; e.amp = (float)db_to_lin(-70); Sig none; Meas m;
    render(in, 0.8, 0.5, e, none, &m);
    double env = 0; for (int d = 0; d < 6; ++d) env += m.drvSs[d];
    float att = db(fw_sqrt(env / 2 / m.n) / (e.amp / 1.41421356));
    c.add("Gate closed: attenuation of -70 dBFS signal (thr -50)", "dB", att, -200, -60);
    e.amp = (float)db_to_lin(-30); Meas m2;
    render(in, 0.5, 0.2, e, none, &m2);
    env = 0; for (int d = 0; d < 6; ++d) env += m2.drvSs[d];
    c.add("Gate open: -30 dBFS signal passes", "dB", db(fw_sqrt(env / 2 / m2.n) / (e.amp / 1.41421356)), -0.5f, 0.5f);
  }
  // 11. Reverb: tail exists and RT60 tracks the decay parameter.
  {
    infono_instance* in = fresh(mem, size, fs);
    setp(in, P_MUS_REVERB_ENABLE, 1); setp(in, P_MUS_REVERB_DECAY, 1.0f); setp(in, P_MUS_REVERB_MIX, 100);
    setp(in, P_MUS_REVERB_ROOM, 60);
    Sig none; Meas warm; render(in, 0.1, 0.0, none, none, &warm);
    Sig u; u.kind = 2; u.amp = 0.5f; u.right = false; Meas m;
    render(in, 1.0, 0.0, none, u, &m, 101, 0);
    // Schroeder backward integration of the captured impulse response.
    static double edc[kCapMax];
    double acc = 0;
    for (int i = (int)m.capLen - 1; i >= 0; --i) { acc += (double)gCap[i] * gCap[i]; edc[i] = acc; }
    double e0 = edc[0]; int i5 = -1, i25 = -1;
    for (u32 i = 0; i < m.capLen; ++i) {
      double l = lin_to_db(fw_sqrt(edc[i] / e0));
      if (i5 < 0 && l <= -5.0) i5 = (int)i;           // energy decay curve, dB
      if (i25 < 0 && l <= -25.0) { i25 = (int)i; break; }
    }
    float rt60 = (i5 >= 0 && i25 > i5) ? (float)(3.0 * (i25 - i5) / fs) : 0.f;
    c.add("Reverb RT60 (T20 x3) with decay = 1.0 s", "s", rt60, 0.6f, 1.5f);
    double tail = 0; for (u32 i = (u32)(0.3 * fs); i < m.capLen; ++i) tail += (double)gCap[i] * gCap[i];
    c.add("Reverb tail energy 300 ms after impulse", "dB", db(fw_sqrt(tail / (0.7 * fs))), -90, -10);
  }
  // 12. Clipping prevention & output limiting.
  {
    infono_instance* in = fresh(mem, size, fs);
    Sig hot; hot.kind = 1; hot.freq = 200; hot.amp = 4.f;  // +12 dBFS
    Meas m; render(in, 1.5, 1.1, hot, hot, &m);
    c.add("Hot input (+12 dBFS both channels): monitor peak (ceiling -1 dBFS)", "dBFS", db(fw_max(m.monPeak[0], m.monPeak[1])), -60, -1.0f + 0.001f);
    double dp = 0; for (int d = 0; d < kDriverCount; ++d) dp = fw_max(dp, m.drvPeak[d]);
    c.add("Hot input: worst driver peak (driver ceiling -0.5 dBFS)", "dBFS", db(dp), -60, -0.5f + 0.001f);
    in = fresh(mem, size, fs); setp(in, P_SAFE_SUDDEN_SOUND, 1);
    Meas m2; Sig e = hot; Sig none; render(in, 0.3, 0.1, e, none, &m2);
    double ep = 0; for (int d = 0; d < 6; ++d) ep = fw_max(ep, m2.drvPeak[d]);
    c.add("Sudden-sound protection: env channel peak (ceiling -12 dBFS)", "dBFS", db(ep), -60, -8.f);
  }
  // 13. Monitoring safety: live mic opt-in, emergency mute, feedback protection.
  {
    infono_instance* in = fresh(mem, size, fs);
    Sig e; e.kind = 1; e.amp = 0.1f; Sig none; Meas m;
    render(in, 1.2, 1.0, e, none, &m);
    double env = 0; for (int d = 0; d < 6; ++d) env += m.drvSs[d];
    c.add("Live mic monitoring off by default: env reaches monitor", "dBFS", db(fw_sqrt(m.monSs[0] / m.n)), -400, -100);
    c.add("...while env drivers stay active for visualisation", "dBFS", db(fw_sqrt(env / 6 / m.n)), -40, -10);
    setp(in, P_MON_LIVE_MIC, 1);
    Sig u; u.kind = 1; u.amp = 0.1f;
    setp(in, P_MON_EMERGENCY_MUTE, 1);
    Meas m2; render(in, 0.2, 0.03, e, u, &m2);
    c.add("Emergency mute: monitor level 30 ms after trigger", "dBFS", db(fw_sqrt((m2.monSs[0] + m2.monSs[1]) / 2 / m2.n)), -400, -100);
    in = fresh(mem, size, fs); setp(in, P_MON_LIVE_MIC, 1);
    Sig howl; howl.kind = 1; howl.freq = 2000; howl.amp = 0.6f; Meas m3;
    render(in, 0.8, 0.0, howl, none, &m3);
    infono_telemetry t; infono_get_telemetry(in, &t);
    c.add("Feedback protection trips on sustained loud tone (flag)", "", (t.flags & 2u) ? 1.f : 0.f, 1, 1);
  }
  // 14. Protocol: framing, validation, error responses.
  {
    infono_hal hal; fw_zero(&hal, sizeof(hal)); hal.send_frame = cap_frame;
    infono_instance* in = fresh(mem, size, fs, &hal);
    u8 abc[3] = {'a', 'b', 'c'}, h[32]; proto::sha256(abc, 3, h);
    c.add("SHA-256 test vector ('abc')", "", (h[0] == 0xba && h[1] == 0x78 && h[31] == 0xad) ? 1.f : 0.f, 1, 1);
    u8 st = command(in, proto::CMD_HELLO, nullptr, 0);
    c.add("HELLO returns OK", "status", st, 0, 0);
    u8 frame[64]; u32 n = proto::build_frame(frame, proto::T_COMMAND, 1, proto::CMD_HELLO, nullptr, 0);
    frame[n - 1] ^= 0x5A; gLastLen = 0; infono_handle_frame(in, 0, frame, n);
    c.add("Corrupted CRC rejected with BAD_CRC", "status", gLastLen > proto::kHeader ? gLastFrame[proto::kHeader] : 255, proto::ST_BAD_CRC, proto::ST_BAD_CRC);
    u8 p[6] = {0xEF, 0xBE, 0, 0, 0, 0};
    st = command(in, proto::CMD_SET_PARAMS, p, 6);
    c.add("Unknown parameter id rejected with BAD_PARAM", "status", st, proto::ST_BAD_PARAM, proto::ST_BAD_PARAM);
    proto::Writer w; w.begin(p, 6); w.u16_(kParams[P_MUS_VOLUME].id); w.f32_(250.f);
    st = command(in, proto::CMD_SET_PARAMS, p, 6);
    c.add("Out-of-range value clamped (status CLAMPED)", "status", st, proto::ST_CLAMPED, proto::ST_CLAMPED);
    c.add("...clamped music volume value", "%", infono_param_get(in, kParams[P_MUS_VOLUME].id), 100, 100);
    w.begin(p, 6); w.u16_(kParams[P_MUS_EQ_GAIN_1K].id); union { u32 u; float f; } nan; nan.u = 0x7FC00000u; w.f32_(nan.f);
    command(in, proto::CMD_SET_PARAMS, p, 6);
    c.add("Non-finite value replaced by default", "dB", infono_param_get(in, kParams[P_MUS_EQ_GAIN_1K].id), 0, 0);
    st = command(in, 0x7777, nullptr, 0);
    c.add("Unknown command rejected", "status", st, proto::ST_UNKNOWN_COMMAND, proto::ST_UNKNOWN_COMMAND);
    // Safety cap applies to protocol writes.
    w.begin(p, 6); w.u16_(kParams[P_SAFE_MAX_MUS_VOLUME].id); w.f32_(60.f); command(in, proto::CMD_SET_PARAMS, p, 6);
    c.add("Lowering max music volume pulls current volume down", "%", infono_param_get(in, kParams[P_MUS_VOLUME].id), 60, 60);
    // A session that was never opened (other than local session 0) is refused.
    { u8 fr0[64]; u32 n0 = proto::build_frame(fr0, proto::T_COMMAND, 9, proto::CMD_GET_PARAMS, nullptr, 0);
      gLastLen = 0; infono_handle_frame(in, 2, fr0, n0);
      c.add("Never-opened remote session refused", "status", gLastLen > proto::kHeader ? gLastFrame[proto::kHeader] : 255, proto::ST_NOT_AUTHORIZED, proto::ST_NOT_AUTHORIZED); }
    // Authentication.
    infono_session_open(in, 1, 1);
    const u8 secret[6] = {'1', '2', '3', '4', '5', '6'};
    infono_set_pairing_secret(in, secret, 6);
    u8 fr[64]; u32 fn = proto::build_frame(fr, proto::T_COMMAND, 3, proto::CMD_GET_PARAMS, nullptr, 0);
    gLastLen = 0; infono_handle_frame(in, 1, fr, fn);
    c.add("Unauthenticated remote session refused", "status", gLastFrame[proto::kHeader], proto::ST_NOT_AUTHORIZED, proto::ST_NOT_AUTHORIZED);
    fn = proto::build_frame(fr, proto::T_COMMAND, 4, proto::CMD_AUTH_CHALLENGE, nullptr, 0);
    infono_handle_frame(in, 1, fr, fn);
    u8 nonce[16]; fw_copy(nonce, gLastFrame + proto::kHeader + 1, 16);
    u8 mac[32]; proto::hmac_sha256(secret, 6, nonce, 16, mac);
    u8 big[proto::kHeader + 32 + 2]; fn = proto::build_frame(big, proto::T_COMMAND, 5, proto::CMD_AUTH_RESPONSE, mac, 32);
    infono_handle_frame(in, 1, big, fn);
    c.add("Correct HMAC response authenticates session", "status", gLastFrame[proto::kHeader], 0, 0);
  }
  // 15. Dial behaviour.
  {
    infono_instance* in = fresh(mem, size, fs);
    setp(in, P_ENV_VOLUME, 40);
    infono_dial_rotate(in, 0, 3);
    c.add("Left dial +3 detents (medium = 4 %/detent)", "%", infono_param_get(in, kParams[P_ENV_VOLUME].id), 52, 52);
    infono_dial_rotate(in, 1, -2);
    c.add("Right dial -2 detents", "%", infono_param_get(in, kParams[P_MUS_VOLUME].id), 92, 92);
    infono_dial_press(in, 0, 1000); infono_tick(in, 1400);
    c.add("Left single press toggles env mute", "", infono_param_get(in, kParams[P_ENV_MUTE].id), 1, 1);
    infono_dial_press(in, 0, 2000); infono_dial_press(in, 0, 2200); infono_tick(in, 2700);
    c.add("Left double press toggles ANC (default action), mute unchanged", "", infono_param_get(in, kParams[P_ANC_ENABLE].id) + 10 * infono_param_get(in, kParams[P_ENV_MUTE].id), 10, 10);
    infono_dial_rotate(in, 0, 1); infono_dial_rotate(in, 0, -1);
    c.add("Turning a muted channel up unmutes it", "", infono_param_get(in, kParams[P_ENV_MUTE].id), 0, 0);
    setp(in, P_DIAL_L_LOCK, 1);
    infono_dial_rotate(in, 0, 5);
    c.add("Rotation lock blocks the dial", "%", infono_param_get(in, kParams[P_ENV_VOLUME].id), 52, 52);
  }
  // 16. Settings persistence.
  {
    fw_zero(&gStore, sizeof(gStore));
    infono_hal hal; fw_zero(&hal, sizeof(hal)); hal.user = &gStore; hal.storage_read = st_read; hal.storage_write = st_write;
    infono_instance* in = infono_create(mem, size, &hal, fs);
    infono_param_set(in, kParams[P_MUS_VOLUME].id, 33);
    infono_param_set(in, kParams[P_ENV_EQ_GAIN_250].id, -4.5f);
    infono_param_set(in, kParams[P_XO_MUS_LOW_FREQ].id, 420);
    infono_tick(in, 5000);  // debounced save
    in = infono_create(mem, size, &hal, fs);
    float a = infono_param_get(in, kParams[P_MUS_VOLUME].id), b = infono_param_get(in, kParams[P_ENV_EQ_GAIN_250].id),
          x = infono_param_get(in, kParams[P_XO_MUS_LOW_FREQ].id);
    c.add("Settings persist across restart (3 params)", "", (a == 33 && b == -4.5f && x == 420) ? 1.f : 0.f, 1, 1);
    gStore.data[0][20] ^= 0xFF;  // corrupt
    in = infono_create(mem, size, &hal, fs);
    c.add("Corrupted settings fall back to defaults", "%", infono_param_get(in, kParams[P_MUS_VOLUME].id), 75, 75);
  }
  // 17. Sample-rate changes keep processing correct.
  {
    static const float kRates[] = {16000, 44100, 96000};
    for (float r : kRates) {
      infono_instance* in = fresh(mem, size, r);
      setp(in, P_MUS_PITCH_ENABLE, 1); setp(in, P_MUS_PITCH_SEMITONES, 12);
      Sig u; u.kind = 1; u.freq = 440; u.amp = 0.2f; Sig none; Meas m;
      render(in, 0.9, 0.2, none, u, &m, 101);
      float f = peak_freq(gCap, m.capLen, r, 880.f);
      c.add(r == 16000 ? "16 kHz: pitch +12 st (expect 880 Hz)" : r == 44100 ? "44.1 kHz: pitch +12 st (expect 880 Hz)" : "96 kHz: pitch +12 st (expect 880 Hz)",
            "Hz", f, 875.6f, 884.4f);
    }
  }
  // 18. Stability: 20 s of noise through every effect at once.
  {
    infono_instance* in = fresh(mem, size, fs);
    for (int ch = 0; ch < 2; ++ch) {
      setp(in, ch_param(ch, P_ENV_EQ_ENABLE), 1); setp(in, ch_param(ch, P_ENV_EQ_GAIN_62), 12);
      setp(in, ch_param(ch, P_ENV_PITCH_ENABLE), 1); setp(in, ch_param(ch, P_ENV_PITCH_SEMITONES), ch ? -5 : 7);
      setp(in, ch_param(ch, P_ENV_REVERB_ENABLE), 1); setp(in, ch_param(ch, P_ENV_REVERB_DECAY), 10);
      setp(in, ch_param(ch, P_ENV_COMP_ENABLE), 1); setp(in, ch_param(ch, P_ENV_GATE_ENABLE), 1);
      setp(in, ch_param(ch, P_ENV_PAN_ENABLE), 1); setp(in, ch_param(ch, P_ENV_PAN_BALANCE), 30);
      setp(in, ch_param(ch, P_ENV_HPF_ENABLE), 1); setp(in, ch_param(ch, P_ENV_LPF_ENABLE), 1);
    }
    setp(in, P_BG_ENABLE, 1); setp(in, P_BG_TYPE, 7);
    Sig s; s.kind = 3; s.amp = 0.5f; Meas m;
    render(in, 20.0, 0.0, s, s, &m);
    bool finite = true; double worst = 0;
    for (int d = 0; d < kDriverCount; ++d) { if (!(m.drvSs[d] == m.drvSs[d])) finite = false; worst = fw_max(worst, m.drvPeak[d]); }
    c.add("20 s all-effects stress: outputs finite and bounded", "dBFS", finite ? db(worst) : 999.f, -200, 0);
  }
  return c.count;
}
