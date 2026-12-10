// Parameter registry: generated from params.def.
#pragma once
#include "fw_base.hpp"
#include "params.def"

namespace infono {

enum ParamFlag : u16 {
  PF_PERSIST = 1u << 0,
  PF_PRESET = 1u << 1,
  PF_ENG = 1u << 2,
  PF_BOOL = 1u << 3,
  PF_ENUM = 1u << 4,
  PF_MOMENTARY = 1u << 5,
  PF_INT = 1u << 6,
};

enum ParamGroup : u8 { PG_GLOBAL, PG_ENV, PG_MUS, PG_XO_ENV, PG_XO_MUS, PG_DRV, PG_SAFETY, PG_DIAL };

struct ParamInfo {
  u16 id;
  u16 flags;
  float min, max, def, step;
  const char* name;
  const char* unit;
  u8 group;
};

#define INFONO_P_ENUM(NAME, ID, MIN, MAX, DEF, STEP, FLAGS, UNIT, GROUP) P_##NAME,
enum ParamIndex : u16 { INFONO_PARAMS(INFONO_P_ENUM) P_COUNT };
#undef INFONO_P_ENUM

extern const ParamInfo kParams[P_COUNT];

// Returns the index for a wire id, or -1.
int param_index_of(u16 id);
// Clamp and quantise a value for a parameter. Non-finite values yield the default.
float param_sanitize(int index, float v);

// Channel-relative offsets (ENV and MUS blocks share a layout).
constexpr int kChannelParamSpan = P_MUS_VOLUME - P_ENV_VOLUME;
constexpr int kDriverParamSpan = P_DRV1_ENV_L_MID_GAIN - P_DRV0_ENV_L_LOW_GAIN;
constexpr int kXoverParamSpan = P_XO_MUS_LOW_FREQ - P_XO_ENV_LOW_FREQ;
inline int ch_param(int channel, int envIndex) { return envIndex + channel * kChannelParamSpan; }
inline int drv_param(int driver, int drv0Index) { return drv0Index + driver * kDriverParamSpan; }
inline int xo_param(int channel, int envIndex) { return envIndex + channel * kXoverParamSpan; }

// Plain value store (no synchronisation — owned by one context).
struct ParamStore {
  float v[P_COUNT];
  void reset_defaults();
  float get(int i) const { return v[i]; }
  bool getb(int i) const { return v[i] >= 0.5f; }
  int geti(int i) const { return (int)(v[i] + (v[i] >= 0 ? 0.5f : -0.5f)); }
};

}  // namespace infono
