// Biquad filters (RBJ cookbook designs, transposed direct form II).
#pragma once
#include "../core/fw_base.hpp"

namespace infono {

struct BiquadCoeffs {
  float b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0;  // a0 normalised to 1

  static BiquadCoeffs identity() { return BiquadCoeffs(); }

  static BiquadCoeffs from(double b0, double b1, double b2, double a0, double a1, double a2) {
    BiquadCoeffs c;
    c.b0 = (float)(b0 / a0); c.b1 = (float)(b1 / a0); c.b2 = (float)(b2 / a0);
    c.a1 = (float)(a1 / a0); c.a2 = (float)(a2 / a0);
    return c;
  }
  static double w0(double f, double fs) { return kTwoPi * fw_clamp(f, 1.0, 0.49 * fs) / fs; }

  static BiquadCoeffs lowpass(double f, double q, double fs) {
    double s, c; fw_sincos(w0(f, fs), &s, &c); double al = s / (2 * q);
    return from((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + al, -2 * c, 1 - al);
  }
  static BiquadCoeffs highpass(double f, double q, double fs) {
    double s, c; fw_sincos(w0(f, fs), &s, &c); double al = s / (2 * q);
    return from((1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al);
  }
  static BiquadCoeffs allpass(double f, double q, double fs) {
    double s, c; fw_sincos(w0(f, fs), &s, &c); double al = s / (2 * q);
    return from(1 - al, -2 * c, 1 + al, 1 + al, -2 * c, 1 - al);
  }
  static BiquadCoeffs peaking(double f, double q, double gainDb, double fs) {
    double s, c; fw_sincos(w0(f, fs), &s, &c); double al = s / (2 * q);
    double A = fw_pow(10.0, gainDb / 40.0);
    return from(1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A);
  }
  // First-order allpass (bilinear), H(s) = (1 - s/w)/(1 + s/w)
  static BiquadCoeffs allpass1(double f, double fs) {
    double t = fw_tan(kPi * fw_clamp(f, 1.0, 0.49 * fs) / fs);
    double a = (t - 1) / (t + 1);
    return from(a, 1, 0, 1, a, 0);
  }

  // Magnitude/phase evaluation at frequency f (used by tests and docs generation).
  void response(double f, double fs, double* re, double* im) const {
    double s, c; fw_sincos(-kTwoPi * f / fs, &s, &c);       // z^-1 = e^{-jw}
    double s2, c2; fw_sincos(-2 * kTwoPi * f / fs, &s2, &c2);
    double nr = b0 + b1 * c + b2 * c2, ni = b1 * s + b2 * s2;
    double dr = 1 + a1 * c + a2 * c2, di = a1 * s + a2 * s2;
    double den = dr * dr + di * di;
    *re = (nr * dr + ni * di) / den;
    *im = (ni * dr - nr * di) / den;
  }
};

struct Biquad {
  BiquadCoeffs k;
  float z1 = 0, z2 = 0;
  void reset() { z1 = z2 = 0; }
  inline float tick(float x) {
    float y = k.b0 * x + z1;
    z1 = k.b1 * x - k.a1 * y + z2;
    z2 = k.b2 * x - k.a2 * y;
    return y;
  }
  void process(float* buf, u32 n) {
    for (u32 i = 0; i < n; ++i) buf[i] = tick(buf[i]);
    // flush denormals
    if (fw_absf(z1) < 1e-25f) z1 = 0;
    if (fw_absf(z2) < 1e-25f) z2 = 0;
  }
};

inline void complex_mul(double ar, double ai, double br, double bi, double* r, double* i) {
  *r = ar * br - ai * bi; *i = ar * bi + ai * br;
}

}  // namespace infono
