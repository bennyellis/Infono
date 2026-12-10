// C API implementation (see include/infono/infono.h).
#include "../include/infono/infono.h"
#include "instance.hpp"

using namespace infono;

static const u32 kInstanceMagic = 0x494E464Fu;  // 'INFO'

extern "C" {

const char* infono_version(void) { return INFONO_FW_VERSION_STRING; }
infono_u32 infono_protocol_version(void) { return INFONO_PROTOCOL_VERSION; }
infono_size infono_instance_size(void) { return sizeof(infono_instance); }

infono_instance* infono_create(void* memory, infono_size size, const infono_hal* hal, float sample_rate) {
  if (!memory || size < sizeof(infono_instance)) return nullptr;
  if (((usize)memory & 15u) != 0) return nullptr;
  if (!(sample_rate >= 8000.f && sample_rate <= (float)INFONO_MAX_SAMPLE_RATE)) return nullptr;
  infono_instance* inst = static_cast<infono_instance*>(memory);
  fw_zero(inst, sizeof(infono_instance));
  inst->dev.init(hal, sample_rate);
  inst->magic = kInstanceMagic;
  return inst;
}

int infono_set_sample_rate(infono_instance* inst, float sample_rate) {
  if (!inst || inst->magic != kInstanceMagic) return -1;
  return inst->dev.set_sample_rate(sample_rate);
}

void infono_process(infono_instance* inst, const float* env_l, const float* env_r, const float* mus_l, const float* mus_r,
                    float* mon_l, float* mon_r, float* const* drivers, infono_u32 frames) {
  if (!inst || inst->magic != kInstanceMagic) return;
  Engine& e = inst->dev.engine;
  ParamMsg m;
  while (inst->dev.queue.pop(&m)) e.apply(m.index, m.value);
  e.process(env_l, env_r, mus_l, mus_r, mon_l, mon_r, drivers, frames);
}

void infono_tick(infono_instance* inst, infono_u32 now_ms) { if (inst) inst->dev.tick(now_ms); }

void infono_handle_frame(infono_instance* inst, infono_u32 session, const infono_u8* data, infono_u32 len) {
  if (inst && data) inst->dev.handle_frame(session, data, len);
}
void infono_session_open(infono_instance* inst, infono_u32 session, int requires_auth) {
  if (inst) inst->dev.session_open(session, requires_auth != 0);
}
void infono_session_close(infono_instance* inst, infono_u32 session) { if (inst) inst->dev.session_close(session); }

void infono_set_pairing_secret(infono_instance* inst, const infono_u8* secret, infono_u32 len) {
  if (!inst) return;
  if (len > 32) len = 32;
  fw_zero(inst->dev.secret, 32);
  if (secret) fw_copy(inst->dev.secret, secret, len);
  inst->dev.secretLen = secret ? len : 0;
}

int infono_param_set(infono_instance* inst, infono_u16 id, float value) {
  if (!inst) return -1;
  int idx = param_index_of(id);
  if (idx < 0) return -2;
  float applied;
  u8 st = inst->dev.set_param(idx, value, &applied);
  inst->dev.commit_changes(proto::ORIGIN_APP, -1);
  return st == proto::ST_OK ? 0 : (st == proto::ST_CLAMPED ? 1 : -3);
}

float infono_param_get(const infono_instance* inst, infono_u16 id) {
  int idx = param_index_of(id);
  return (inst && idx >= 0) ? inst->dev.ctrl.v[idx] : 0.f;
}

void infono_dial_rotate(infono_instance* inst, int side, int detents) { if (inst) inst->dev.dial_rotate(side, detents); }
void infono_dial_press(infono_instance* inst, int side, infono_u32 now_ms) { if (inst) inst->dev.dial_press(side, now_ms); }

infono_u32 infono_param_count(void) { return P_COUNT; }
const infono_param_info* infono_param_info_at(infono_u32 index) {
  static_assert(sizeof(infono_param_info) == sizeof(ParamInfo), "layout");
  return index < (u32)P_COUNT ? reinterpret_cast<const infono_param_info*>(&kParams[index]) : nullptr;
}

int infono_get_telemetry(const infono_instance* inst, infono_telemetry* out) {
  if (!inst || !out) return 0;
  return inst->dev.engine.read_telemetry(out) ? 1 : 0;
}
void infono_set_tap(infono_instance* inst, infono_u32 slot, infono_u32 source) {
  if (inst && slot < INFONO_TAP_SLOTS) inst->dev.engine.taps[slot].source = source;
}
infono_u32 infono_read_tap(const infono_instance* inst, infono_u32 slot, float* out, infono_u32 n) {
  return inst ? inst->dev.engine.read_tap(slot, out, n) : 0;
}
void infono_report_xruns(infono_instance* inst, infono_u32 underruns, infono_u32 overruns) {
  if (!inst) return;
  inst->dev.engine.xrunUnder = underruns;
  inst->dev.engine.xrunOver = overruns;
}

}  // extern "C"
