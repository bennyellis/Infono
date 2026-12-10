// Infono portable firmware core — base types, math, memory and atomics.
//
// The firmware core is written so it can be compiled:
//   * as a normal hosted C++17 library (Windows, macOS, Linux, Android NDK, iOS),
//   * freestanding (no libc / libm / C++ standard library), e.g. WebAssembly via
//     `clang --target=wasm32 -nostdlib`, or a bare-metal DSP/MCU toolchain.
// For that reason this header deliberately avoids <cmath>, <cstring>, <atomic>,
// exceptions, RTTI, virtual functions and dynamic memory.
#pragma once

typedef signed char        i8;
typedef unsigned char      u8;
typedef short              i16;
typedef unsigned short     u16;
typedef int                i32;
typedef unsigned int       u32;
typedef long long          i64;
typedef unsigned long long u64;
typedef decltype(sizeof(0)) usize;

#ifndef INFONO_MAX_SAMPLE_RATE
#define INFONO_MAX_SAMPLE_RATE 96000   // compile-time ceiling for static buffers
#endif
#ifndef INFONO_MAX_BLOCK
#define INFONO_MAX_BLOCK 256           // largest internal processing block (frames)
#endif
#ifndef INFONO_MAX_DRIVER_DELAY_MS
#define INFONO_MAX_DRIVER_DELAY_MS 10
#endif
#ifndef INFONO_TAP_SIZE
#define INFONO_TAP_SIZE 2048           // samples per diagnostic tap ring (power of two)
#endif

#define INFONO_FW_VERSION_MAJOR 0
#define INFONO_FW_VERSION_MINOR 1
#define INFONO_FW_VERSION_PATCH 0
#define INFONO_FW_VERSION_STRING "0.1.0"
#define INFONO_PROTOCOL_VERSION 1
#define INFONO_SETTINGS_SCHEMA_VERSION 1

namespace infono {

// ---------------------------------------------------------------- memory
inline void fw_zero(void* p, usize n) {
  volatile u8* d = static_cast<volatile u8*>(p);  // volatile: keep compilers from emitting memset
  for (usize i = 0; i < n; ++i) d[i] = 0;
}
inline void fw_copy(void* dst, const void* src, usize n) {
  u8* d = static_cast<u8*>(dst);
  const u8* s = static_cast<const u8*>(src);
  for (usize i = 0; i < n; ++i) d[i] = s[i];
}
inline usize fw_strlen(const char* s) { usize n = 0; while (s && s[n]) ++n; return n; }
inline void fw_strncpy(char* dst, const char* src, usize cap) {
  usize i = 0;
  for (; src && src[i] && i + 1 < cap; ++i) dst[i] = src[i];
  if (cap) dst[i] = 0;
}

// ---------------------------------------------------------------- atomics
// Single-producer / single-consumer hand-off between the control context and the
// real-time audio context. GCC/Clang builtins work hosted and freestanding.
#if defined(_MSC_VER) && !defined(__clang__)
#include <intrin.h>
inline u32 atomic_load_acq(const volatile u32* p) { u32 v = *p; _ReadWriteBarrier(); return v; }
inline void atomic_store_rel(volatile u32* p, u32 v) { _ReadWriteBarrier(); *p = v; }
#else
inline u32 atomic_load_acq(const volatile u32* p) { return __atomic_load_n(p, __ATOMIC_ACQUIRE); }
inline void atomic_store_rel(volatile u32* p, u32 v) { __atomic_store_n(p, v, __ATOMIC_RELEASE); }
#endif

// ---------------------------------------------------------------- math
// Portable, deterministic math. "Accurate" functions (double precision, ~1e-14
// relative) are used for coefficient design; "fast" float functions are used in
// per-sample paths (dB detectors) and are accurate to ~1e-5.
constexpr double kPi = 3.14159265358979323846;
constexpr double kTwoPi = 6.28318530717958647692;
constexpr double kLn2 = 0.69314718055994530942;
constexpr double kLn10 = 2.30258509299404568402;

template <typename T> inline T fw_min(T a, T b) { return a < b ? a : b; }
template <typename T> inline T fw_max(T a, T b) { return a > b ? a : b; }
template <typename T> inline T fw_clamp(T v, T lo, T hi) { return v < lo ? lo : (v > hi ? hi : v); }
inline float fw_absf(float x) { return x < 0.f ? -x : x; }
inline double fw_abs(double x) { return x < 0.0 ? -x : x; }
inline float fw_sqrtf(float x) { return x <= 0.f ? 0.f : __builtin_sqrtf(x); }
inline double fw_sqrt(double x) { return x <= 0.0 ? 0.0 : __builtin_sqrt(x); }
inline double fw_floor(double x) { double t = (double)(i64)x; return (t > x) ? t - 1.0 : t; }
inline bool fw_isfinite(float x) { return x == x && x < 3.0e38f && x > -3.0e38f; }

inline double fw_exp(double x) {
  if (x > 700.0) return 1.0e304;
  if (x < -700.0) return 0.0;
  double kf = fw_floor(x / kLn2 + 0.5);
  double r = x - kf * kLn2;               // |r| <= ln2/2
  double term = 1.0, sum = 1.0;
  for (int i = 1; i < 18; ++i) { term *= r / i; sum += term; }
  i64 k = (i64)kf;
  // scale by 2^k
  while (k > 0) { sum *= 2.0; --k; }
  while (k < 0) { sum *= 0.5; ++k; }
  return sum;
}

inline double fw_log(double x) {
  if (x <= 0.0) return -1.0e300;
  int e = 0;
  while (x > 1.4142135623730951) { x *= 0.5; ++e; }
  while (x < 0.7071067811865476) { x *= 2.0; --e; }
  double z = (x - 1.0) / (x + 1.0), z2 = z * z, term = z, sum = 0.0;
  for (int i = 1; i < 40; i += 2) { sum += term / i; term *= z2; }
  return 2.0 * sum + e * kLn2;
}
inline double fw_log10(double x) { return fw_log(x) / kLn10; }
inline double fw_pow(double b, double e) { return b <= 0.0 ? 0.0 : fw_exp(e * fw_log(b)); }

inline void fw_sincos(double x, double* s, double* c) {
  double k = fw_floor(x / kTwoPi + 0.5);
  x -= k * kTwoPi;                        // [-pi, pi]
  int q = (int)fw_floor(x / (kPi / 2) + 0.5);
  double r = x - q * (kPi / 2);           // [-pi/4, pi/4]
  double r2 = r * r, ts = r, tc = 1.0, ss = r, cc = 1.0;
  for (int i = 1; i < 12; ++i) {
    ts *= -r2 / ((2 * i) * (2 * i + 1)); ss += ts;
    tc *= -r2 / ((2 * i - 1) * (2 * i)); cc += tc;
  }
  switch (q & 3) {
    case 0: *s = ss;  *c = cc;  break;
    case 1: *s = cc;  *c = -ss; break;
    case 2: *s = -ss; *c = -cc; break;
    default: *s = -cc; *c = ss; break;
  }
}
inline double fw_sin(double x) { double s, c; fw_sincos(x, &s, &c); return s; }
inline double fw_cos(double x) { double s, c; fw_sincos(x, &s, &c); return c; }
inline double fw_tan(double x) { double s, c; fw_sincos(x, &s, &c); return s / c; }

inline double db_to_lin(double db) { return fw_exp(db * (kLn10 / 20.0)); }
inline double lin_to_db(double lin) { return lin <= 1e-12 ? -240.0 : 20.0 * fw_log10(lin); }

// Fast float log2 / exp2 for per-sample detectors (|err| < 2e-5 in log2, 2e-6 rel in exp2).
inline float fast_log2f(float x) {
  if (!(x > 1e-30f)) return -100.f;
  union { float f; u32 i; } v = {x};
  float e = (float)(int)((v.i >> 23) & 0xFF) - 127.f;
  v.i = (v.i & 0x007FFFFF) | 0x3F800000;   // mantissa in [1,2)
  float m = v.f;
  float a = (m - 1.f) / (m + 1.f), a2 = a * a;  // a in [0, 1/3]
  float s = a * (1.f + a2 * (1.f / 3.f + a2 * (1.f / 5.f + a2 * (1.f / 7.f + a2 * (1.f / 9.f)))));
  return e + 2.8853900818f * s;              // 2/ln2
}
inline float fast_exp2f(float x) {
  if (x < -126.f) return 0.f;
  if (x > 126.f) x = 126.f;
  float fi = (float)(int)x; if (fi > x) fi -= 1.f;
  float f = x - fi;                          // [0,1)
  float p = 1.52527338e-5f;
  p = p * f + 1.54035304e-4f;
  p = p * f + 1.33335581e-3f;
  p = p * f + 9.61812911e-3f;
  p = p * f + 5.55041087e-2f;
  p = p * f + 2.40226507e-1f;
  p = p * f + 6.93147181e-1f;
  p = p * f + 1.f;
  union { u32 i; float f; } v; v.i = (u32)((int)fi + 127) << 23;
  return p * v.f;
}
// sin(2*pi*x) for x given in cycles; |err| < 1e-6.
inline float fast_sin_cycles(float x) {
  x -= (float)(int)x;                 // (-1, 1)
  if (x > 0.5f) x -= 1.f; else if (x < -0.5f) x += 1.f;
  if (x > 0.25f) x = 0.5f - x; else if (x < -0.25f) x = -0.5f - x;
  float t = 6.28318531f * x, t2 = t * t;
  return t * (1.f + t2 * (-1.f / 6 + t2 * (1.f / 120 + t2 * (-1.f / 5040 + t2 * (1.f / 362880 + t2 * (-1.f / 39916800))))));
}
inline float fast_lin_to_db(float x) { return 6.0205999f * fast_log2f(x); }
inline float fast_db_to_lin(float db) { return fast_exp2f(db * 0.16609640f); }

// One-pole smoothing coefficient for a time constant in ms.
inline float smooth_coeff(float ms, float sampleRate) {
  if (ms <= 0.f) return 0.f;
  return (float)fw_exp(-1.0 / (0.001 * ms * sampleRate));
}

// Deterministic PRNG (xorshift32).
struct Rng {
  u32 s;
  void seed(u32 v) { s = v ? v : 0x9E3779B9u; }
  u32 next() { u32 x = s; x ^= x << 13; x ^= x >> 17; x ^= x << 5; s = x; return x; }
  float bipolar() { return (float)((i32)next()) * (1.0f / 2147483648.0f); }
  float unit() { return (float)(next() >> 8) * (1.0f / 16777216.0f); }
};

}  // namespace infono
