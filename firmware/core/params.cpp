#include "params.hpp"

namespace infono {

#define PERSIST PF_PERSIST
#define PRESET PF_PRESET
#define ENG PF_ENG
#define BOOL PF_BOOL
#define ENUM PF_ENUM
#define MOMENTARY PF_MOMENTARY
#define INT PF_INT
#define INFONO_P_INFO(NAME, ID, MIN, MAX, DEF, STEP, FLAGS, UNIT, GROUP) \
  {(u16)(ID), (u16)(FLAGS), (float)(MIN), (float)(MAX), (float)(DEF), (float)(STEP), #NAME, UNIT, PG_##GROUP},
const ParamInfo kParams[P_COUNT] = {INFONO_PARAMS(INFONO_P_INFO)};
#undef INFONO_P_INFO
#undef PERSIST
#undef PRESET
#undef ENG
#undef BOOL
#undef ENUM
#undef MOMENTARY
#undef INT

// Compile-time check: ids strictly ascending (required for binary search and wire stability).
#define INFONO_P_ID(NAME, ID, MIN, MAX, DEF, STEP, FLAGS, UNIT, GROUP) (ID),
static constexpr u16 kIds[] = {INFONO_PARAMS(INFONO_P_ID)};
#undef INFONO_P_ID
static constexpr bool ids_ascending() {
  for (usize i = 1; i < sizeof(kIds) / sizeof(kIds[0]); ++i)
    if (kIds[i] <= kIds[i - 1]) return false;
  return true;
}
static_assert(ids_ascending(), "params.def ids must be strictly ascending");
static_assert(P_COUNT < 1024, "parameter table too large");

int param_index_of(u16 id) {
  int lo = 0, hi = P_COUNT - 1;
  while (lo <= hi) {
    int mid = (lo + hi) >> 1;
    u16 m = kParams[mid].id;
    if (m == id) return mid;
    if (m < id) lo = mid + 1; else hi = mid - 1;
  }
  return -1;
}

float param_sanitize(int index, float v) {
  const ParamInfo& p = kParams[index];
  if (!fw_isfinite(v)) return p.def;
  v = fw_clamp(v, p.min, p.max);
  if (p.step > 0.f) {
    double q = (double)v / p.step;
    double r = fw_floor(q + 0.5);
    v = (float)(r * p.step);
    v = fw_clamp(v, p.min, p.max);
  }
  return v;
}

void ParamStore::reset_defaults() {
  for (int i = 0; i < P_COUNT; ++i) v[i] = kParams[i].def;
}

}  // namespace infono
