// Three-way Linkwitz-Riley crossover (one per side, per channel).
//
//   low  = LP(f1) · AP(f2)            (AP = phase-compensation allpass, optional)
//   mid  = HP(f1) · LP(f2)
//   high = HP(f1) · HP(f2)
//
// With phase compensation enabled, low + mid + high = AP(f1)·AP(f2): a flat
// magnitude sum. LR4 (24 dB/oct) uses two cascaded Butterworth sections; LR2
// (12 dB/oct) uses one Q=0.5 section and the conventional polarity inversion.
#pragma once
#include "../dsp/biquad.hpp"

namespace infono {

enum XoverSlope { XO_LR2 = 0, XO_LR4 = 1 };
enum Band { BAND_LOW = 0, BAND_MID = 1, BAND_HIGH = 2 };

struct XoverDesign {
  BiquadCoeffs lp1, hp1, lp2, hp2, ap2;
  int sections;          // 1 for LR2, 2 for LR4
  float sign[3];         // polarity per band
  bool phaseComp;

  static XoverDesign make(double f1, double f2, int slope, bool phaseComp, double fs) {
    XoverDesign d;
    if (f2 < f1 * 1.5) f2 = f1 * 1.5;
    d.phaseComp = phaseComp;
    if (slope == XO_LR2) {
      d.sections = 1;
      d.lp1 = BiquadCoeffs::lowpass(f1, 0.5, fs);  d.hp1 = BiquadCoeffs::highpass(f1, 0.5, fs);
      d.lp2 = BiquadCoeffs::lowpass(f2, 0.5, fs);  d.hp2 = BiquadCoeffs::highpass(f2, 0.5, fs);
      d.ap2 = BiquadCoeffs::allpass1(f2, fs);
      d.sign[0] = 1; d.sign[1] = -1; d.sign[2] = 1;
    } else {
      d.sections = 2;
      const double q = 0.70710678118654752;
      d.lp1 = BiquadCoeffs::lowpass(f1, q, fs);  d.hp1 = BiquadCoeffs::highpass(f1, q, fs);
      d.lp2 = BiquadCoeffs::lowpass(f2, q, fs);  d.hp2 = BiquadCoeffs::highpass(f2, q, fs);
      d.ap2 = BiquadCoeffs::allpass(f2, q, fs);
      d.sign[0] = d.sign[1] = d.sign[2] = 1;
    }
    return d;
  }

  // Complex response of one band at frequency f (for tests, docs and UI plots).
  void band_response(int band, double f, double fs, double* re, double* im) const {
    double r = sign[band], i = 0, br, bi;
    auto mul = [&](const BiquadCoeffs& k, int times) {
      for (int t = 0; t < times; ++t) { k.response(f, fs, &br, &bi); double nr, ni; complex_mul(r, i, br, bi, &nr, &ni); r = nr; i = ni; }
    };
    if (band == BAND_LOW) { mul(lp1, sections); if (phaseComp) mul(ap2, 1); }
    else if (band == BAND_MID) { mul(hp1, sections); mul(lp2, sections); }
    else { mul(hp1, sections); mul(hp2, sections); }
    *re = r; *im = i;
  }
};

struct Crossover3 {
  Biquad lp1[2], hp1[2], lp2[2], hp2[2], ap2;
  XoverDesign d;
  void reset() {
    for (int s = 0; s < 2; ++s) { lp1[s].reset(); hp1[s].reset(); lp2[s].reset(); hp2[s].reset(); }
    ap2.reset();
  }
  void configure(const XoverDesign& design) {
    bool topologyChanged = design.sections != d.sections;
    d = design;
    for (int s = 0; s < 2; ++s) { lp1[s].k = d.lp1; hp1[s].k = d.hp1; lp2[s].k = d.lp2; hp2[s].k = d.hp2; }
    ap2.k = d.ap2;
    if (topologyChanged) reset();
  }
  // in -> low/mid/high (each n samples). `tmp` must hold n samples.
  void process(const float* in, float* low, float* mid, float* high, float* tmp, u32 n) {
    for (u32 i = 0; i < n; ++i) { low[i] = in[i]; tmp[i] = in[i]; }
    for (int s = 0; s < d.sections; ++s) { lp1[s].process(low, n); hp1[s].process(tmp, n); }
    if (d.phaseComp) ap2.process(low, n);
    for (u32 i = 0; i < n; ++i) { mid[i] = tmp[i]; high[i] = tmp[i]; }
    for (int s = 0; s < d.sections; ++s) { lp2[s].process(mid, n); hp2[s].process(high, n); }
    if (d.sign[0] < 0) for (u32 i = 0; i < n; ++i) low[i] = -low[i];
    if (d.sign[1] < 0) for (u32 i = 0; i < n; ++i) mid[i] = -mid[i];
    if (d.sign[2] < 0) for (u32 i = 0; i < n; ++i) high[i] = -high[i];
  }
};

}  // namespace infono
