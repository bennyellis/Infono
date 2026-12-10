// The twelve virtual speaker drivers.
//
// Index layout (wire-stable):
//   0 ENV L LOW   1 ENV L MID   2 ENV L HIGH   3 ENV R LOW   4 ENV R MID   5 ENV R HIGH
//   6 MUS L LOW   7 MUS L MID   8 MUS L HIGH   9 MUS R LOW  10 MUS R MID  11 MUS R HIGH
//
// Each driver output has its own buffer, gain, polarity, delay, phase allpass,
// mute/solo, limiter and meters. On real hardware each buffer feeds one DAC/amp path.
#pragma once
#include "../dsp/effects.hpp"

namespace infono {

constexpr int kDriverCount = 12;
inline int driver_index(int channel, int side, int band) { return channel * 6 + side * 3 + band; }
inline int driver_channel(int d) { return d / 6; }
inline int driver_side(int d) { return (d / 3) & 1; }
inline int driver_band(int d) { return d % 3; }

struct DriverConfig {
  float gainDb = 0, delayUs = 0, phaseFreq = 0, limitDb = -0.5f;
  bool invert = false, mute = false, solo = false;
};

struct DriverMeter {
  float peak = 0, sumSq = 0, peakHold = 0;
  u32 samples = 0, clips = 0;
};

struct Driver {
  static constexpr u32 kDelayLen = 1024;
  static_assert(kDelayLen >= (u32)(INFONO_MAX_SAMPLE_RATE * INFONO_MAX_DRIVER_DELAY_MS / 1000) + 4, "driver delay buffer too small");
  float buf[INFONO_MAX_BLOCK];
  float delay[kDelayLen];
  u32 w;
  float delaySamples;
  Smoother gain;
  Biquad phase;
  bool phaseOn;
  PeakLimiter limiter;
  DriverMeter meter;
  DriverConfig cfg;

  void init(float fs) {
    fw_zero(delay, sizeof(delay)); fw_zero(buf, sizeof(buf)); w = 0; delaySamples = 0;
    gain.init(fs, 10.f, 1.f); phase.reset(); phaseOn = false; limiter.init(fs, 50.f);
    meter = DriverMeter(); cfg = DriverConfig();
  }
  void configure(const DriverConfig& c, bool anySolo, float fs) {
    cfg = c;
    bool audible = !c.mute && (!anySolo || c.solo);
    gain.set(audible ? (float)db_to_lin(c.gainDb) * (c.invert ? -1.f : 1.f) : 0.f);
    delaySamples = fw_clamp(c.delayUs * 1e-6f * fs, 0.f, (float)(kDelayLen - 4));
    bool on = c.phaseFreq >= 10.f;
    if (on) phase.k = BiquadCoeffs::allpass1(c.phaseFreq, fs);
    if (on != phaseOn) phase.reset();
    phaseOn = on;
    limiter.set_ceiling_db(c.limitDb);
  }
  // Processes buf in place.
  void process(u32 n) {
    for (u32 i = 0; i < n; ++i) {
      float x = buf[i] * gain.tick();
      delay[w] = x;
      float pos = (float)w - delaySamples; if (pos < 0) pos += (float)kDelayLen;
      u32 a = (u32)pos; float f = pos - (float)a;
      float y = delay[a & (kDelayLen - 1)] * (1.f - f) + delay[(a + 1) & (kDelayLen - 1)] * f;
      w = (w + 1) & (kDelayLen - 1);
      buf[i] = y;
    }
    if (phaseOn) phase.process(buf, n);
    for (u32 i = 0; i < n; ++i) if (fw_absf(buf[i]) >= 1.f) ++meter.clips;   // would clip a DAC
    u32 before = limiter.limitedSamples;
    limiter.process_mono(buf, n);
    (void)before;
    float pk = 0, ss = 0;
    for (u32 i = 0; i < n; ++i) { float a = fw_absf(buf[i]); if (a > pk) pk = a; ss += buf[i] * buf[i]; }
    if (pk > meter.peak) meter.peak = pk;
    if (pk > meter.peakHold) meter.peakHold = pk;
    meter.sumSq += ss; meter.samples += n;
  }
};

}  // namespace infono
