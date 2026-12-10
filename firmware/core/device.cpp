#include "device.hpp"

namespace infono {

using namespace proto;

static const char* kModel = "Infono (model to be confirmed)";
static const char* kHwRev = "virtual";
static const u32 kCaps = CAP_TWELVE_DRIVERS | CAP_DUAL_CHANNEL | CAP_EQ10 | CAP_PITCH | CAP_PAN | CAP_REVERB |
                         CAP_COMPRESSOR | CAP_GATE | CAP_BG_NOISE | CAP_ANC | CAP_ANC_SIMULATED_ONLY | CAP_PRESETS |
                         CAP_TELEMETRY | CAP_DIALS | CAP_AUTH | CAP_VIRTUAL_DEVICE;

static u32 crc32(const u8* d, u32 n) {
  u32 c = 0xFFFFFFFFu;
  for (u32 i = 0; i < n; ++i) { c ^= d[i]; for (int b = 0; b < 8; ++b) c = (c >> 1) ^ (0xEDB88320u & (0u - (c & 1u))); }
  return ~c;
}

void Device::init(const infono_hal* h, float sampleRate) {
  if (h) hal = *h; else fw_zero(&hal, sizeof(hal));
  ctrl.reset_defaults();
  queue.init();
  queueOverflow = false;
  for (int s = 0; s < kMaxSessions; ++s) fw_zero(&sessions[s], sizeof(Session));
  secretLen = 0;
  rng.seed(0xC0FFEEu);
  pressPending[0] = pressPending[1] = false;
  presetParamCount = 0;
  for (int i = 0; i < P_COUNT && presetParamCount < kMaxPresetParams; ++i)
    if (kParams[i].flags & PF_PRESET) presetIndex[presetParamCount++] = i;
  fw_zero(presets, sizeof(presets));
  lastPreset = -1;
  settingsDirty = presetsDirty = false;
  lastChangeMs = nowMs = 0;
  storageErrors = 0;
  changedCount = 0;
  lastBatteryMs = 0; lastBatteryLevel = 0xFF; lastBatteryCharging = 0xFF;
  load_settings();
  load_presets();
  engine.init(sampleRate, ctrl);
}

int Device::set_sample_rate(float sampleRate) {
  if (!(sampleRate >= 8000.f && sampleRate <= (float)INFONO_MAX_SAMPLE_RATE)) return -1;
  queue.init();
  engine.init(sampleRate, ctrl);
  return 0;
}

void Device::push_to_engine(int index) {
  if (!queue.push((u16)index, ctrl.v[index])) queueOverflow = true;
}

void Device::mark_changed(int index) {
  for (int i = 0; i < changedCount; ++i) if (changedIds[i] == kParams[index].id) return;
  if (changedCount < P_COUNT) changedIds[changedCount++] = kParams[index].id;
}

u8 Device::set_param(int index, float value, float* applied) {
  if (index < 0 || index >= P_COUNT) return ST_BAD_PARAM;
  float v = param_sanitize(index, value);
  u8 st = (fw_isfinite(value) && v == value) ? ST_OK : ST_CLAMPED;
  // Cross-parameter safety rules.
  if (index == P_ENV_VOLUME && v > ctrl.v[P_SAFE_MAX_ENV_VOLUME]) { v = ctrl.v[P_SAFE_MAX_ENV_VOLUME]; st = ST_CLAMPED; }
  if (index == P_MUS_VOLUME && v > ctrl.v[P_SAFE_MAX_MUS_VOLUME]) { v = ctrl.v[P_SAFE_MAX_MUS_VOLUME]; st = ST_CLAMPED; }
  if (applied) *applied = v;
  if (ctrl.v[index] != v) {
    ctrl.v[index] = v;
    push_to_engine(index);
    mark_changed(index);
    if (kParams[index].flags & PF_PERSIST) { settingsDirty = true; lastChangeMs = nowMs; }
  }
  if (index == P_SAFE_MAX_ENV_VOLUME && ctrl.v[P_ENV_VOLUME] > v) set_param(P_ENV_VOLUME, v, nullptr);
  if (index == P_SAFE_MAX_MUS_VOLUME && ctrl.v[P_MUS_VOLUME] > v) set_param(P_MUS_VOLUME, v, nullptr);
  return st;
}

void Device::commit_changes(u8 origin, int exceptSession) {
  if (!changedCount) return;
  Writer w; w.begin(payload, kMaxPayload);
  w.u8_(origin);
  for (int i = 0; i < changedCount; ++i) {
    if (w.len + 6 > kMaxPayload) {  // split large batches
      notify_all(NTF_PARAMS_CHANGED, payload, w.len, exceptSession, true);
      w.begin(payload, kMaxPayload); w.u8_(origin);
    }
    int idx = param_index_of(changedIds[i]);
    w.u16_(changedIds[i]); w.f32_(ctrl.v[idx]);
  }
  notify_all(NTF_PARAMS_CHANGED, payload, w.len, exceptSession, true);
  changedCount = 0;
}

void Device::reset_scope(u8 scope) {
  for (int i = 0; i < P_COUNT; ++i) {
    u8 g = kParams[i].group;
    bool eng = (kParams[i].flags & PF_ENG) != 0;
    bool hit = false;
    switch (scope) {
      case RESET_AUDIO: hit = (kParams[i].flags & PF_PRESET) != 0; break;
      case RESET_ENV: hit = g == PG_ENV && !eng && i != P_ENV_VOLUME && i != P_ENV_MUTE; break;
      case RESET_MUS: hit = g == PG_MUS && !eng && i != P_MUS_VOLUME && i != P_MUS_MUTE; break;
      case RESET_ENGINEERING: hit = eng; break;
      case RESET_FACTORY: hit = true; break;
      default: break;
    }
    if (hit) set_param(i, kParams[i].def, nullptr);
  }
  if (scope == RESET_FACTORY) { fw_zero(presets, sizeof(presets)); presetsDirty = true; }
}

// ------------------------------------------------------------------ dials
void Device::dial_rotate(int side, int detents) {
  side = side ? 1 : 0;
  u8 lock = (u8)ctrl.geti(side ? P_DIAL_R_LOCK : P_DIAL_L_LOCK);
  u8 result = DIAL_OK;
  if (lock == LOCK_ROTATION || lock == LOCK_FULL) result = DIAL_BLOCKED;
  else {
    static const int kStep[3] = {2, 4, 8};
    int vi = side ? P_MUS_VOLUME : P_ENV_VOLUME;
    float cap = ctrl.v[side ? P_SAFE_MAX_MUS_VOLUME : P_SAFE_MAX_ENV_VOLUME];
    float want = ctrl.v[vi] + (float)(detents * kStep[fw_clamp(ctrl.geti(P_DIAL_SENSITIVITY), 0, 2)]);
    if (want > cap || want < 0) result = DIAL_LIMITED;
    set_param(vi, fw_clamp(want, 0.f, cap), nullptr);
    int mi = side ? P_MUS_MUTE : P_ENV_MUTE;     // turning a muted channel up unmutes it (matches the app)
    if (detents > 0 && ctrl.getb(mi)) set_param(mi, 0.f, nullptr);
    commit_changes(ORIGIN_HARDWARE, -1);
  }
  u8 p[5] = {(u8)side, 0, (u8)(i8)detents, DA_NONE, result};
  notify_all(NTF_DIAL_EVENT, p, 5, -1, false);
}

void Device::dial_press(int side, u32 now) {
  side = side ? 1 : 0;
  nowMs = now;
  u8 lock = (u8)ctrl.geti(side ? P_DIAL_R_LOCK : P_DIAL_L_LOCK);
  if (lock == LOCK_PRESS || lock == LOCK_FULL) {
    u8 p[5] = {(u8)side, 1, 0, DA_NONE, DIAL_BLOCKED};
    notify_all(NTF_DIAL_EVENT, p, 5, -1, false);
    return;
  }
  u32 window = (u32)ctrl.geti(P_DIAL_DOUBLE_WINDOW);
  if (pressPending[side] && now - pressTime[side] <= window) {
    pressPending[side] = false;
    u8 action = (u8)ctrl.geti(side ? P_DIAL_R_DOUBLE : P_DIAL_L_DOUBLE);
    run_dial_action(side, action);
    u8 p[5] = {(u8)side, 1, 2, action, DIAL_OK};
    notify_all(NTF_DIAL_EVENT, p, 5, -1, false);
  } else {
    pressPending[side] = true;
    pressTime[side] = now;
  }
}

void Device::run_dial_action(int side, u8 action) {
  switch (action) {
    case DA_MUTE_CHANNEL: { int m = side ? P_MUS_MUTE : P_ENV_MUTE; set_param(m, ctrl.getb(m) ? 0.f : 1.f, nullptr); break; }
    case DA_TOGGLE_ANC: set_param(P_ANC_ENABLE, ctrl.getb(P_ANC_ENABLE) ? 0.f : 1.f, nullptr); break;
    case DA_PLAY_PAUSE: if (hal.media_command) hal.media_command(hal.user, 0); break;
    case DA_NEXT: if (hal.media_command) hal.media_command(hal.user, 1); break;
    case DA_PREVIOUS: if (hal.media_command) hal.media_command(hal.user, 2); break;
    case DA_SWITCH_PRESET: {
      for (int k = 1; k <= kPresetSlots; ++k) {
        int s = (lastPreset + k + kPresetSlots) % kPresetSlots;
        if (presets[s].used) { preset_recall(s, ORIGIN_HARDWARE); break; }
      }
      break;
    }
    case DA_CONVERSATION: set_param(P_CONVERSATION_MODE, ctrl.getb(P_CONVERSATION_MODE) ? 0.f : 1.f, nullptr); break;
    case DA_TOGGLE_GATE:
    case DA_TOGGLE_EQ: {
      int e = action == DA_TOGGLE_GATE ? P_ENV_GATE_ENABLE : P_ENV_EQ_ENABLE;
      bool anyOn = ctrl.getb(ch_param(0, e)) || ctrl.getb(ch_param(1, e));
      set_param(ch_param(0, e), anyOn ? 0.f : 1.f, nullptr);
      set_param(ch_param(1, e), anyOn ? 0.f : 1.f, nullptr);
      break;
    }
    case DA_RESET_EFFECTS: reset_scope(RESET_ENV); reset_scope(RESET_MUS); break;
    default: break;
  }
  commit_changes(ORIGIN_HARDWARE, -1);
}

void Device::tick(u32 now) {
  nowMs = now;
  for (int s = 0; s < 2; ++s) {
    if (pressPending[s] && now - pressTime[s] > (u32)ctrl.geti(P_DIAL_DOUBLE_WINDOW)) {
      pressPending[s] = false;
      u8 action = (u8)ctrl.geti(s ? P_DIAL_R_SINGLE : P_DIAL_L_SINGLE);
      run_dial_action(s, action);
      u8 p[5] = {(u8)s, 1, 1, action, DIAL_OK};
      notify_all(NTF_DIAL_EVENT, p, 5, -1, false);
    }
  }
  if (hal.battery && now - lastBatteryMs >= 10000) {
    lastBatteryMs = now;
    u8 lvl = 0, chg = 0;
    if (hal.battery(hal.user, &lvl, &chg) && (lvl != lastBatteryLevel || chg != lastBatteryCharging)) {
      lastBatteryLevel = lvl; lastBatteryCharging = chg;
      u8 p[2] = {lvl, chg};
      notify_all(NTF_BATTERY, p, 2, -1, false);
    }
  }
  if (queueOverflow) {  // re-send everything once the queue has drained
    queueOverflow = false;
    for (int i = 0; i < P_COUNT; ++i) push_to_engine(i);
  }
  if ((settingsDirty || presetsDirty) && now - lastChangeMs > 1000) {
    if (settingsDirty) save_settings();
    if (presetsDirty) save_presets();
  }
  for (int s = 0; s < kMaxSessions; ++s) {
    Session& se = sessions[s];
    if (!se.open || !se.telemetryHz || (se.requiresAuth && !se.authed)) continue;
    if (now - se.lastTelemetryMs >= 1000u / se.telemetryHz) {
      se.lastTelemetryMs = now;
      u32 n = build_telemetry(payload, kMaxPayload);
      send((u32)s, T_NOTIFY, 0, NTF_TELEMETRY, payload, n);
    }
  }
}

// ------------------------------------------------------------------ persistence
static const u32 kKeySettings = 1, kKeyPresets = 2;

bool Device::save_settings() {
  settingsDirty = false;
  if (!hal.storage_write) return false;
  Writer w; w.begin(store, sizeof(store));
  w.u32_(0x53464E49u);  // 'INFS'
  w.u16_(INFONO_SETTINGS_SCHEMA_VERSION);
  u32 countPos = w.len; w.u16_(0);
  u16 count = 0;
  for (int i = 0; i < P_COUNT; ++i) {
    if (!(kParams[i].flags & PF_PERSIST)) continue;
    w.u16_(kParams[i].id); w.f32_(ctrl.v[i]); ++count;
  }
  store[countPos] = (u8)count; store[countPos + 1] = (u8)(count >> 8);
  w.u32_(crc32(store, w.len));
  if (w.overflow || !hal.storage_write(hal.user, kKeySettings, store, w.len)) { ++storageErrors; return false; }
  return true;
}

bool Device::load_settings() {
  if (!hal.storage_read) return false;
  u32 n = hal.storage_read(hal.user, kKeySettings, store, sizeof(store));
  if (n < 12) return false;
  if (crc32(store, n - 4) != ((u32)store[n - 4] | (u32)store[n - 3] << 8 | (u32)store[n - 2] << 16 | (u32)store[n - 1] << 24)) {
    log(2, "settings CRC mismatch: using defaults");
    return false;
  }
  Reader r; r.begin(store, n - 4);
  if (r.u32_() != 0x53464E49u) return false;
  u16 schema = r.u16_(); (void)schema;    // newer schemas: unknown ids are skipped below
  u16 count = r.u16_();
  for (u16 k = 0; k < count && !r.err; ++k) {
    u16 id = r.u16_(); float v = r.f32_();
    int idx = param_index_of(id);
    if (idx >= 0 && (kParams[idx].flags & PF_PERSIST)) ctrl.v[idx] = param_sanitize(idx, v);
  }
  if (ctrl.v[P_ENV_VOLUME] > ctrl.v[P_SAFE_MAX_ENV_VOLUME]) ctrl.v[P_ENV_VOLUME] = ctrl.v[P_SAFE_MAX_ENV_VOLUME];
  if (ctrl.v[P_MUS_VOLUME] > ctrl.v[P_SAFE_MAX_MUS_VOLUME]) ctrl.v[P_MUS_VOLUME] = ctrl.v[P_SAFE_MAX_MUS_VOLUME];
  return !r.err;
}

bool Device::save_presets() {
  presetsDirty = false;
  if (!hal.storage_write) return false;
  Writer w; w.begin(store, sizeof(store));
  w.u32_(0x50464E49u);  // 'INFP'
  w.u16_(INFONO_SETTINGS_SCHEMA_VERSION);
  w.u8_(kPresetSlots);
  w.u16_((u16)presetParamCount);
  for (int i = 0; i < presetParamCount; ++i) w.u16_(kParams[presetIndex[i]].id);
  for (int s = 0; s < kPresetSlots; ++s) {
    w.u8_(presets[s].used);
    if (!presets[s].used) continue;
    w.str(presets[s].name, kPresetNameLen);
    for (int i = 0; i < presetParamCount; ++i) w.f32_(presets[s].values[i]);
  }
  w.u32_(crc32(store, w.len));
  if (w.overflow || !hal.storage_write(hal.user, kKeyPresets, store, w.len)) { ++storageErrors; return false; }
  return true;
}

bool Device::load_presets() {
  if (!hal.storage_read) return false;
  u32 n = hal.storage_read(hal.user, kKeyPresets, store, sizeof(store));
  if (n < 12) return false;
  if (crc32(store, n - 4) != ((u32)store[n - 4] | (u32)store[n - 3] << 8 | (u32)store[n - 2] << 16 | (u32)store[n - 1] << 24)) return false;
  Reader r; r.begin(store, n - 4);
  if (r.u32_() != 0x50464E49u) return false;
  r.u16_();
  u8 slots = r.u8_();
  u16 cnt = r.u16_();
  if (cnt > kMaxPresetParams) return false;
  int map[kMaxPresetParams];
  for (u16 i = 0; i < cnt; ++i) {
    int idx = param_index_of(r.u16_());
    map[i] = -1;
    for (int k = 0; k < presetParamCount; ++k) if (presetIndex[k] == idx) map[i] = k;
  }
  for (int s = 0; s < slots && s < kPresetSlots && !r.err; ++s) {
    Preset& p = presets[s];
    for (int k = 0; k < presetParamCount; ++k) p.values[k] = kParams[presetIndex[k]].def;
    p.used = r.u8_();
    if (!p.used) continue;
    for (int c = 0; c < kPresetNameLen; ++c) p.name[c] = (char)r.u8_();
    p.name[kPresetNameLen] = 0;
    for (u16 i = 0; i < cnt; ++i) { float v = r.f32_(); if (map[i] >= 0) p.values[map[i]] = param_sanitize(presetIndex[map[i]], v); }
  }
  return !r.err;
}

u8 Device::preset_save(int slot, const char* name) {
  if (slot < 0 || slot >= kPresetSlots) return ST_BAD_PARAM;
  Preset& p = presets[slot];
  p.used = 1;
  fw_zero(p.name, sizeof(p.name));
  fw_strncpy(p.name, name, kPresetNameLen + 1);
  for (int k = 0; k < presetParamCount; ++k) p.values[k] = ctrl.v[presetIndex[k]];
  presetsDirty = true; lastChangeMs = nowMs;
  return ST_OK;
}

u8 Device::preset_recall(int slot, u8 origin) {
  if (slot < 0 || slot >= kPresetSlots) return ST_BAD_PARAM;
  if (!presets[slot].used) return ST_EMPTY_SLOT;
  for (int k = 0; k < presetParamCount; ++k) set_param(presetIndex[k], presets[slot].values[k], nullptr);
  lastPreset = slot;
  commit_changes(origin, -1);
  return ST_OK;
}

// ------------------------------------------------------------------ protocol
void Device::send(u32 session, u8 type, u16 seq, u16 cmd, const u8* p, u32 n) {
  if (!hal.send_frame) return;
  u32 len = build_frame(tx, type, seq, cmd, p, n);
  hal.send_frame(hal.user, session, tx, len);
}

void Device::respond_status(u32 session, u16 seq, u16 cmd, u8 status) { send(session, T_RESPONSE, seq, cmd, &status, 1); }

void Device::notify_all(u16 cmd, const u8* p, u32 n, int exceptSession, bool paramsOnly) {
  for (int s = 0; s < kMaxSessions; ++s) {
    const Session& se = sessions[s];
    if (!se.open || s == exceptSession || (se.requiresAuth && !se.authed)) continue;
    if (paramsOnly && !se.notifyParams) continue;
    send((u32)s, T_NOTIFY, 0, cmd, p, n);
  }
}

void Device::session_open(u32 session, bool requiresAuth) {
  if (session >= (u32)kMaxSessions) return;
  Session& s = sessions[session];
  fw_zero(&s, sizeof(Session));
  s.open = true; s.requiresAuth = requiresAuth; s.notifyParams = true;
}

void Device::session_close(u32 session) {
  if (session < (u32)kMaxSessions) fw_zero(&sessions[session], sizeof(Session));
}

u32 Device::build_telemetry(u8* out, u32 cap) {
  infono_telemetry t;
  if (!engine.read_telemetry(&t)) fw_zero(&t, sizeof(t));
  Writer w; w.begin(out, cap);
  w.u32_(t.seq); w.f32_(t.sample_rate); w.u32_(t.flags);
  for (int c = 0; c < 2; ++c) {
    const infono_channel_telemetry& ch = t.ch[c];
    w.f32_(ch.in_rms); w.f32_(ch.out_rms); w.f32_(ch.gate_gain); w.f32_(ch.comp_gr_db); w.f32_(ch.limiter_gr_db); w.f32_(ch.pitch_ratio);
  }
  for (int d = 0; d < kDriverCount; ++d) { w.f32_(t.drv[d].peak); w.f32_(t.drv[d].rms); w.u32_(t.drv[d].clip_count); w.u8_((u8)t.drv[d].flags); }
  w.f32_(t.mon_peak[0]); w.f32_(t.mon_peak[1]); w.f32_(t.mon_rms[0]); w.f32_(t.mon_rms[1]);
  w.f32_(t.master_gr_db);
  for (int k = 0; k < 3; ++k) w.f32_(t.anc_model_atten_db[k]);
  w.f32_(t.anc_residual_rms); w.f32_(t.bg_rms); w.f32_(t.latency_ms);
  return w.len;
}

void Device::handle_frame(u32 session, const u8* data, u32 len) {
  if (session >= (u32)kMaxSessions) return;
  Session& se = sessions[session];
  if (!se.open) {
    // Only session 0 (the local, in-process control channel) may be used without an
    // explicit infono_session_open(). Remote transports must open their sessions first,
    // with authentication required, so a forgotten open can never bypass auth.
    if (session != 0) { u16 seq = len >= 6 ? (u16)(data[4] | data[5] << 8) : 0, cmd = len >= 8 ? (u16)(data[6] | data[7] << 8) : 0;
      respond_status(session, seq, cmd, ST_NOT_AUTHORIZED); return; }
    session_open(0, false);
  }
  ParsedFrame f;
  u8 st = parse_frame(data, len, &f);
  if (st != ST_OK) {
    // Best effort: echo seq/cmd if the header is readable so the sender can match it.
    u16 seq = len >= 6 ? (u16)(data[4] | data[5] << 8) : 0, cmd = len >= 8 ? (u16)(data[6] | data[7] << 8) : 0;
    respond_status(session, seq, cmd, st);
    return;
  }
  if (f.type != T_COMMAND) return;
  if (se.requiresAuth && !se.authed && f.cmd != CMD_HELLO && f.cmd != CMD_AUTH_CHALLENGE && f.cmd != CMD_AUTH_RESPONSE) {
    respond_status(session, f.seq, f.cmd, ST_NOT_AUTHORIZED);
    return;
  }
  Reader r; r.begin(f.payload, f.len);
  Writer w; w.begin(payload, kMaxPayload);
  w.u8_(ST_OK);
  switch (f.cmd) {
    case CMD_HELLO:
    case CMD_FW_INFO: {
      w.u16_(INFONO_PROTOCOL_VERSION);
      w.u8_(INFONO_FW_VERSION_MAJOR); w.u8_(INFONO_FW_VERSION_MINOR); w.u8_(INFONO_FW_VERSION_PATCH);
      w.u32_(kCaps);
      w.u16_((u16)P_COUNT);
      w.u8_(kDriverCount);
      w.u8_(se.requiresAuth ? (se.authed ? 2 : 1) : 0);
      w.str(kModel, 32);
      w.str(kHwRev, 16);
      w.str("SIM-VIRTUAL-0001", 20);
      w.u16_(INFONO_SETTINGS_SCHEMA_VERSION);
      break;
    }
    case CMD_GET_CAPABILITIES: {
      w.u32_(kCaps);
      w.u32_((u32)engine.fs);
      w.u32_(INFONO_MAX_SAMPLE_RATE);
      w.u16_(INFONO_MAX_BLOCK);
      w.u8_(kPresetSlots);
      w.u8_(kMaxSessions);
      w.u16_(kMaxPayload);
      break;
    }
    case CMD_AUTH_CHALLENGE: {
      if (hal.random_bytes) hal.random_bytes(hal.user, se.nonce, 16);
      else for (int i = 0; i < 16; ++i) se.nonce[i] = (u8)(rng.next() ^ (nowMs * 2654435761u >> (i & 7)));
      se.nonceValid = true;
      w.bytes(se.nonce, 16);
      break;
    }
    case CMD_AUTH_RESPONSE: {
      if (r.left() != 32 || !se.nonceValid || !secretLen) { payload[0] = ST_NOT_AUTHORIZED; break; }
      u8 mac[32]; hmac_sha256(secret, secretLen, se.nonce, 16, mac);
      u8 diff = 0; for (int i = 0; i < 32; ++i) diff |= (u8)(mac[i] ^ f.payload[i]);
      se.nonceValid = false;
      se.authed = diff == 0;
      payload[0] = se.authed ? ST_OK : ST_NOT_AUTHORIZED;
      break;
    }
    case CMD_GET_PARAM_TABLE: {
      u16 start = r.u16_(); u8 count = r.u8_();
      if (r.err) { payload[0] = ST_BAD_LENGTH; break; }
      w.u16_((u16)P_COUNT);
      for (u32 i = start; i < (u32)P_COUNT && i < (u32)start + count && w.len + 20 <= kMaxPayload; ++i) {
        const ParamInfo& p = kParams[i];
        w.u16_(p.id); w.u16_(p.flags); w.f32_(p.min); w.f32_(p.max); w.f32_(p.def); w.f32_(p.step);
      }
      break;
    }
    case CMD_GET_PARAMS: {
      // Paging form: empty payload (from index 0) or [0xFF, u16 start index].
      // Id-list form: an even number of bytes (u16 ids).
      if (r.left() == 0 || (r.left() == 3 && f.payload[0] == 0xFF)) {
        if (r.left()) r.u8_();
        u16 start = r.left() ? r.u16_() : 0;
        w.u16_((u16)P_COUNT);
        for (u32 i = start; i < (u32)P_COUNT && w.len + 6 <= kMaxPayload; ++i) { w.u16_(kParams[i].id); w.f32_(ctrl.v[i]); }
      } else {
        if (r.left() & 1) { payload[0] = ST_BAD_LENGTH; break; }
        w.u16_((u16)P_COUNT);
        while (r.left() >= 2 && w.len + 6 <= kMaxPayload) {
          u16 id = r.u16_(); int idx = param_index_of(id);
          if (idx < 0) { payload[0] = ST_BAD_PARAM; continue; }
          w.u16_(id); w.f32_(ctrl.v[idx]);
        }
      }
      break;
    }
    case CMD_SET_PARAMS: {
      if (r.left() == 0 || r.left() % 6) { payload[0] = ST_BAD_LENGTH; break; }
      // Validate every id first: the batch is atomic.
      for (u32 off = 0; off < f.len; off += 6) {
        u16 id = (u16)(f.payload[off] | f.payload[off + 1] << 8);
        if (param_index_of(id) < 0) { payload[0] = ST_BAD_PARAM; break; }
      }
      if (payload[0] != ST_OK) break;
      u8 agg = ST_OK;
      while (r.left() >= 6) {
        u16 id = r.u16_(); float v = r.f32_();
        float applied;
        u8 s = set_param(param_index_of(id), v, &applied);
        if (s == ST_CLAMPED) agg = ST_CLAMPED;
        w.u16_(id); w.f32_(applied);
      }
      payload[0] = agg;
      send(session, T_RESPONSE, f.seq, f.cmd, payload, w.len);
      commit_changes(ORIGIN_APP, (int)session);
      return;
    }
    case CMD_RESET_PARAMS: {
      u8 scope = r.u8_();
      if (r.err || scope > RESET_FACTORY) { payload[0] = ST_BAD_PARAM; break; }
      reset_scope(scope);
      send(session, T_RESPONSE, f.seq, f.cmd, payload, 1);
      commit_changes(ORIGIN_FIRMWARE, -1);
      return;
    }
    case CMD_DIAL_INPUT: {
      u8 side = r.u8_(), kind = r.u8_(); i8 det = (i8)r.u8_();
      if (r.err || side > 1 || kind > 1) { payload[0] = ST_BAD_PARAM; break; }
      send(session, T_RESPONSE, f.seq, f.cmd, payload, 1);
      if (kind == 0) dial_rotate(side, det); else dial_press(side, nowMs);
      return;
    }
    case CMD_PRESET_SAVE: {
      u8 slot = r.u8_();
      char name[kPresetNameLen + 1]; fw_zero(name, sizeof(name));
      for (int i = 0; i < kPresetNameLen && r.left(); ++i) name[i] = (char)r.u8_();
      if (r.err) { payload[0] = ST_BAD_LENGTH; break; }
      payload[0] = preset_save(slot, name);
      break;
    }
    case CMD_PRESET_RECALL: {
      u8 slot = r.u8_();
      if (r.err) { payload[0] = ST_BAD_LENGTH; break; }
      u8 s = presets[slot < kPresetSlots ? slot : 0].used || slot >= kPresetSlots ? ST_OK : ST_EMPTY_SLOT;
      if (slot >= kPresetSlots) s = ST_BAD_PARAM;
      payload[0] = s;
      send(session, T_RESPONSE, f.seq, f.cmd, payload, 1);
      if (s == ST_OK) preset_recall(slot, ORIGIN_APP);
      return;
    }
    case CMD_PRESET_LIST: {
      w.u8_(kPresetSlots);
      for (int s = 0; s < kPresetSlots; ++s) { w.u8_(presets[s].used); w.str(presets[s].used ? presets[s].name : "", kPresetNameLen); }
      break;
    }
    case CMD_PRESET_DELETE: {
      u8 slot = r.u8_();
      if (r.err || slot >= kPresetSlots) { payload[0] = ST_BAD_PARAM; break; }
      presets[slot].used = 0; presetsDirty = true; lastChangeMs = nowMs;
      break;
    }
    case CMD_GET_BATTERY: {
      u8 lvl = 0, chg = 0;
      int known = hal.battery ? hal.battery(hal.user, &lvl, &chg) : 0;
      if (!known) { payload[0] = ST_UNSUPPORTED; break; }
      w.u8_(lvl); w.u8_(chg);
      break;
    }
    case CMD_GET_TELEMETRY: {
      w.len += build_telemetry(payload + 1, kMaxPayload - 1);
      break;
    }
    case CMD_SET_NOTIFY: {
      u8 hz = r.u8_(), params = r.left() ? r.u8_() : 1;
      if (r.err) { payload[0] = ST_BAD_LENGTH; break; }
      se.telemetryHz = fw_min<u32>(hz, 60);
      se.notifyParams = params != 0;
      break;
    }
    case CMD_SAVE_SETTINGS: {
      bool ok = save_settings() && save_presets();
      payload[0] = ok ? ST_OK : ST_STORAGE;
      break;
    }
    case CMD_FW_UPDATE_BEGIN:
      payload[0] = ST_UNSUPPORTED;  // DFU is chipset-specific: see platforms/embedded/README.md
      break;
    default:
      payload[0] = ST_UNKNOWN_COMMAND;
      break;
  }
  send(session, T_RESPONSE, f.seq, f.cmd, payload, payload[0] == ST_OK || payload[0] == ST_CLAMPED ? w.len : 1);
}

}  // namespace infono
