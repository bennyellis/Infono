// Real-time audio engine: two independent stereo channels -> 12 driver outputs
// -> stereo monitoring downmix. Runs entirely in the audio context.
#pragma once
#include "../include/infono/infono.h"
#include "../crossover/crossover.hpp"
#include "../drivers/driver_bank.hpp"
#include "params.hpp"

namespace infono {

constexpr int kChannels = 2;  // 0 = environmental, 1 = music

struct ParamMsg { u16 index; u16 pad; float value; };

// Lock-free SPSC queue, control -> audio.
struct ParamQueue {
  static constexpr u32 kSize = 1024;  // power of two
  ParamMsg buf[kSize];
  volatile u32 head, tail;            // head written by producer, tail by consumer
  void init() { head = tail = 0; }
  bool push(u16 index, float value) {
    u32 h = head, t = atomic_load_acq(&tail);
    if (h - t >= kSize) return false;
    buf[h & (kSize - 1)].index = index; buf[h & (kSize - 1)].value = value;
    atomic_store_rel(&head, h + 1);
    return true;
  }
  bool pop(ParamMsg* m) {
    u32 t = tail, h = atomic_load_acq(&head);
    if (t == h) return false;
    *m = buf[t & (kSize - 1)];
    atomic_store_rel(&tail, t + 1);
    return true;
  }
};

struct Tap {
  volatile u32 source;
  volatile u32 w;
  float buf[INFONO_TAP_SIZE];
};

struct ChannelStrip {
  Smoother inGain, volume, panL, panR;
  NoiseGate gate;
  StereoFilter hpf, lpf;
  bool hpfOn, lpfOn, eqOn;
  StereoEq10 eq;
  PitchShifter pitch;
  Compressor comp;
  Reverb reverb;
  PeakLimiter limiter;
  bool limiterOn;
  Crossover3 xo[2];
  // telemetry accumulators
  float inPk, inSs, outPk, outSs, compGr, gateMin;
  u32 nAcc;
};

struct Engine {
  float fs;
  ParamStore p;
  u32 dirty;
  ChannelStrip ch[kChannels];
  Driver drv[kDriverCount];
  NoiseGenerator bg;
  Smoother bgGain, monGain, envMon, emergency;
  float startupRamp, startupInc;
  PeakLimiter master;
  // feedback protection
  float fbTimer, fbTrip;
  // work buffers
  float work[kChannels][2][INFONO_MAX_BLOCK];
  float tmp[INFONO_MAX_BLOCK];
  // telemetry
  Tap taps[INFONO_TAP_SLOTS];
  infono_telemetry telem[2];
  volatile u32 telemSeq;
  u32 blocks, accFrames;
  float monPk[2], monSs[2], bgSs;
  u32 xrunUnder, xrunOver;

  void init(float sampleRate, const ParamStore& initial);
  void apply(u16 index, float value);
  void process(const float* envL, const float* envR, const float* musL, const float* musR,
               float* monL, float* monR, float* const* drivers, u32 frames);
  bool read_telemetry(infono_telemetry* out) const;
  u32 read_tap(u32 slot, float* out, u32 n) const;

 private:
  void refresh();
  void configure_channel(int c);
  void configure_xover(int c);
  void configure_drivers();
  void configure_global();
  void process_chunk(const float* in[4], float* monL, float* monR, float* const* drivers, u32 off, u32 n);
  void tap_write(u32 source, const float* x, u32 n);
  void publish_telemetry();
};

enum DirtyBits : u32 {
  DIRTY_CH0 = 1, DIRTY_CH1 = 2, DIRTY_XO0 = 4, DIRTY_XO1 = 8, DIRTY_DRV = 16, DIRTY_GLOBAL = 32, DIRTY_ALL = 63
};

}  // namespace infono
