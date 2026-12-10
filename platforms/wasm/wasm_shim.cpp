// WebAssembly host shim for the Infono firmware core.
// Built freestanding (no libc): `clang --target=wasm32 -nostdlib`. Provides the few
// runtime symbols the compiler may emit, static instance memory, I/O buffers, and
// bridges the C HAL callbacks to JavaScript imports.
#include "infono/infono.h"

typedef unsigned char u8;
typedef unsigned int u32;

#define WASM_EXPORT(name) extern "C" __attribute__((export_name(#name)))
#define WASM_IMPORT(name) extern "C" __attribute__((import_module("env"), import_name(#name)))

// ---------------------------------------------------------------- runtime support
extern "C" {
void* memset(void* d, int c, unsigned long n) { u8* p = (u8*)d; while (n--) *p++ = (u8)c; return d; }
void* memcpy(void* d, const void* s, unsigned long n) { u8* p = (u8*)d; const u8* q = (const u8*)s; while (n--) *p++ = *q++; return d; }
void* memmove(void* d, const void* s, unsigned long n) {
  u8* p = (u8*)d; const u8* q = (const u8*)s;
  if (p < q) while (n--) *p++ = *q++; else { p += n; q += n; while (n--) *--p = *--q; }
  return d;
}
}

// ---------------------------------------------------------------- JS imports
WASM_IMPORT(host_send_frame) void host_send_frame(u32 session, const u8* data, u32 len);
WASM_IMPORT(host_storage_read) u32 host_storage_read(u32 key, u8* buf, u32 cap);
WASM_IMPORT(host_storage_write) int host_storage_write(u32 key, const u8* buf, u32 len);
WASM_IMPORT(host_random) void host_random(u8* buf, u32 len);
WASM_IMPORT(host_media) void host_media(int command);
WASM_IMPORT(host_log) void host_log(int level, const char* msg);

static void cb_send(void*, u32 s, const u8* d, u32 n) { host_send_frame(s, d, n); }
static u32 cb_read(void*, u32 k, u8* b, u32 c) { return host_storage_read(k, b, c); }
static int cb_write(void*, u32 k, const u8* b, u32 n) { return host_storage_write(k, b, n); }
static void cb_random(void*, u8* b, u32 n) { host_random(b, n); }
static void cb_media(void*, int c) { host_media(c); }
static void cb_log(void*, int l, const char* m) { host_log(l, m); }

// ---------------------------------------------------------------- static memory
static constexpr u32 kInstanceBytes = 2u << 20;   // checked against infono_instance_size() at init
alignas(64) static u8 gInstanceMem[kInstanceBytes];
static constexpr u32 kIo = 1024;
alignas(16) static float gEnvL[kIo], gEnvR[kIo], gMusL[kIo], gMusR[kIo], gMonL[kIo], gMonR[kIo];
alignas(16) static float gDrv[INFONO_DRIVER_COUNT][kIo];
alignas(16) static u8 gRx[2048];
alignas(16) static float gTap[INFONO_TAP_SIZE];
static infono_telemetry gTelem;
static infono_test_result gResults[128];
static infono_instance* gInst = nullptr;
static infono_hal gHal;

WASM_EXPORT(infono_wasm_instance_size) u32 wasm_instance_size() { return (u32)infono_instance_size(); }

WASM_EXPORT(infono_wasm_init) int wasm_init(float sampleRate) {
  if (infono_instance_size() > kInstanceBytes) return -1;
  gHal.user = nullptr; gHal.send_frame = cb_send; gHal.storage_read = cb_read; gHal.storage_write = cb_write;
  gHal.random_bytes = cb_random; gHal.battery = nullptr; gHal.media_command = cb_media; gHal.log = cb_log;
  gInst = infono_create(gInstanceMem, kInstanceBytes, &gHal, sampleRate);
  return gInst ? 0 : -2;
}

// Buffer pointers: 0 envL 1 envR 2 musL 3 musR 4 monL 5 monR 6 rx 7 tap 8 telemetry 9..20 drivers
WASM_EXPORT(infono_wasm_ptr) u32 wasm_ptr(int which) {
  switch (which) {
    case 0: return (u32)gEnvL; case 1: return (u32)gEnvR; case 2: return (u32)gMusL; case 3: return (u32)gMusR;
    case 4: return (u32)gMonL; case 5: return (u32)gMonR; case 6: return (u32)gRx; case 7: return (u32)gTap;
    case 8: return (u32)&gTelem;
    default: return (which >= 9 && which < 9 + INFONO_DRIVER_COUNT) ? (u32)gDrv[which - 9] : 0;
  }
}
WASM_EXPORT(infono_wasm_io_frames) u32 wasm_io_frames() { return kIo; }

// flags: bit0 env input present, bit1 music input present, bit2 write driver outputs
WASM_EXPORT(infono_wasm_process) void wasm_process(u32 frames, u32 flags) {
  if (!gInst || frames > kIo) return;
  float* drv[INFONO_DRIVER_COUNT];
  for (int d = 0; d < INFONO_DRIVER_COUNT; ++d) drv[d] = gDrv[d];
  infono_process(gInst, (flags & 1) ? gEnvL : nullptr, (flags & 1) ? gEnvR : nullptr, (flags & 2) ? gMusL : nullptr,
                 (flags & 2) ? gMusR : nullptr, gMonL, gMonR, (flags & 4) ? drv : nullptr, frames);
}

WASM_EXPORT(infono_wasm_tick) void wasm_tick(u32 now) { infono_tick(gInst, now); }
WASM_EXPORT(infono_wasm_handle_frame) void wasm_handle_frame(u32 session, u32 len) {
  if (len <= sizeof(gRx)) infono_handle_frame(gInst, session, gRx, len);
}
WASM_EXPORT(infono_wasm_session_open) void wasm_session_open(u32 s, int auth) { infono_session_open(gInst, s, auth); }
WASM_EXPORT(infono_wasm_session_close) void wasm_session_close(u32 s) { infono_session_close(gInst, s); }
WASM_EXPORT(infono_wasm_set_secret) void wasm_set_secret(u32 len) { infono_set_pairing_secret(gInst, gRx, len); }
WASM_EXPORT(infono_wasm_param_set) int wasm_param_set(u32 id, float v) { return infono_param_set(gInst, (unsigned short)id, v); }
WASM_EXPORT(infono_wasm_param_get) float wasm_param_get(u32 id) { return infono_param_get(gInst, (unsigned short)id); }
WASM_EXPORT(infono_wasm_dial_rotate) void wasm_dial_rotate(int side, int det) { infono_dial_rotate(gInst, side, det); }
WASM_EXPORT(infono_wasm_dial_press) void wasm_dial_press(int side, u32 now) { infono_dial_press(gInst, side, now); }
WASM_EXPORT(infono_wasm_telemetry) int wasm_telemetry() { return infono_get_telemetry(gInst, &gTelem); }
WASM_EXPORT(infono_wasm_set_tap) void wasm_set_tap(u32 slot, u32 src) { infono_set_tap(gInst, slot, src); }
WASM_EXPORT(infono_wasm_read_tap) u32 wasm_read_tap(u32 slot, u32 n) { return infono_read_tap(gInst, slot, gTap, n); }
WASM_EXPORT(infono_wasm_report_xruns) void wasm_report_xruns(u32 u, u32 o) { infono_report_xruns(gInst, u, o); }
WASM_EXPORT(infono_wasm_set_sample_rate) int wasm_set_sample_rate(float sr) { return infono_set_sample_rate(gInst, sr); }
WASM_EXPORT(infono_wasm_param_count) u32 wasm_param_count() { return infono_param_count(); }
WASM_EXPORT(infono_wasm_param_info) u32 wasm_param_info(u32 i) { return (u32)infono_param_info_at(i); }
WASM_EXPORT(infono_wasm_version) u32 wasm_version() { return (u32)infono_version(); }

// Runs the measurement suite on a separate scratch instance (does not disturb the live one).
alignas(64) static u8 gScratch[kInstanceBytes];
WASM_EXPORT(infono_wasm_selftest) u32 wasm_selftest() { return infono_selftest(gScratch, kInstanceBytes, gResults, 128); }
WASM_EXPORT(infono_wasm_results) u32 wasm_results() { return (u32)gResults; }
