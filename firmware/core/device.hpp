// Control-context firmware: parameter state, validation, safety, dials, presets,
// persistence and the protocol command processor. Owns the audio Engine and feeds
// it through a lock-free queue.
#pragma once
#include "../include/infono/infono.h"
#include "../protocol/protocol.hpp"
#include "engine.hpp"

namespace infono {

constexpr int kMaxSessions = 4;
constexpr int kPresetSlots = 8;
constexpr int kPresetNameLen = 24;
constexpr int kMaxPresetParams = 128;

enum DialAction : u8 {
  DA_MUTE_CHANNEL, DA_TOGGLE_ANC, DA_PLAY_PAUSE, DA_NEXT, DA_PREVIOUS, DA_SWITCH_PRESET,
  DA_CONVERSATION, DA_TOGGLE_GATE, DA_TOGGLE_EQ, DA_RESET_EFFECTS, DA_NONE
};
enum DialLock : u8 { LOCK_NONE, LOCK_ROTATION, LOCK_PRESS, LOCK_FULL };
enum DialResult : u8 { DIAL_OK, DIAL_LIMITED, DIAL_BLOCKED };

struct Session {
  bool open, requiresAuth, authed, notifyParams;
  u8 nonce[16];
  bool nonceValid;
  u32 telemetryHz, lastTelemetryMs;
};

struct Preset {
  u8 used;
  char name[kPresetNameLen + 1];
  float values[kMaxPresetParams];
};

struct Device {
  infono_hal hal;
  ParamStore ctrl;
  ParamQueue queue;
  bool queueOverflow;
  Engine engine;
  Session sessions[kMaxSessions];
  u8 secret[32];
  u32 secretLen;
  Rng rng;
  // dials
  bool pressPending[2];
  u32 pressTime[2];
  // presets
  Preset presets[kPresetSlots];
  int presetIndex[kMaxPresetParams];
  int presetParamCount;
  int lastPreset;
  // persistence
  bool settingsDirty, presetsDirty;
  u32 lastChangeMs, nowMs;
  u32 storageErrors;
  u32 lastBatteryMs;
  u8 lastBatteryLevel, lastBatteryCharging;
  // scratch
  u8 tx[proto::kMaxFrame];
  u8 payload[proto::kMaxPayload];
  u8 store[8192];
  // notification batching
  u16 changedIds[P_COUNT];
  int changedCount;

  void init(const infono_hal* h, float sampleRate);
  int set_sample_rate(float sampleRate);

  // Parameter changes from any source. Returns status (OK / CLAMPED / BAD_PARAM).
  u8 set_param(int index, float value, float* applied);
  void commit_changes(u8 origin, int exceptSession);   // push notifications for the batch
  void reset_scope(u8 scope);

  void dial_rotate(int side, int detents);
  void dial_press(int side, u32 now);
  void run_dial_action(int side, u8 action);
  void tick(u32 now);

  void handle_frame(u32 session, const u8* data, u32 len);
  void session_open(u32 session, bool requiresAuth);
  void session_close(u32 session);

  bool load_settings();
  bool save_settings();
  bool load_presets();
  bool save_presets();
  u8 preset_save(int slot, const char* name);
  u8 preset_recall(int slot, u8 origin);

  u32 build_telemetry(u8* out, u32 cap);
  void log(int level, const char* msg) { if (hal.log) hal.log(hal.user, level, msg); }

 private:
  void push_to_engine(int index);
  void mark_changed(int index);
  void send(u32 session, u8 type, u16 seq, u16 cmd, const u8* p, u32 n);
  void respond_status(u32 session, u16 seq, u16 cmd, u8 status);
  void notify_all(u16 cmd, const u8* p, u32 n, int exceptSession, bool paramsOnly);
};

}  // namespace infono
