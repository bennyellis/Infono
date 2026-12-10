// Infono control protocol v1 — framing, command ids, status codes.
// Transport-independent: the same frames travel over BLE GATT (fragmented by the
// transport), a WebSocket, a WebView/postMessage bridge or an in-process call.
//
// Frame (little-endian):
//   0  u8  magic0 = 0x49 ('I')
//   1  u8  magic1 = 0x4E ('N')
//   2  u8  protocol version (1)
//   3  u8  type: 0 command, 1 response, 2 notification
//   4  u16 sequence (responses echo the command's sequence)
//   6  u16 command id
//   8  u16 payload length (<= kMaxPayload)
//  10  ..  payload
//  end u16 CRC-16/CCITT-FALSE over bytes [0, 10 + len)
// Responses always start their payload with a u8 status code.
#pragma once
#include "../core/fw_base.hpp"

namespace infono {
namespace proto {

constexpr u8 kMagic0 = 0x49, kMagic1 = 0x4E;
constexpr u32 kHeader = 10, kTrailer = 2;
constexpr u32 kMaxPayload = 1024;
constexpr u32 kMaxFrame = kHeader + kMaxPayload + kTrailer;

enum FrameType : u8 { T_COMMAND = 0, T_RESPONSE = 1, T_NOTIFY = 2 };

enum Command : u16 {
  CMD_HELLO = 0x0001,            // -> info block (works unauthenticated)
  CMD_GET_CAPABILITIES = 0x0002,
  CMD_AUTH_CHALLENGE = 0x0003,   // -> 16-byte nonce
  CMD_AUTH_RESPONSE = 0x0004,    // HMAC-SHA256(secret, nonce) -> status
  CMD_GET_PARAM_TABLE = 0x0010,  // u16 start, u8 count -> entries
  CMD_GET_PARAMS = 0x0011,       // u16 ids... | empty | [0xFF, u16 start] (paged dump)
  CMD_SET_PARAMS = 0x0012,       // (u16 id, f32 value)... atomic batch
  CMD_RESET_PARAMS = 0x0013,     // u8 scope
  CMD_DIAL_INPUT = 0x0020,       // u8 side, u8 kind (0 rotate, 1 press), i8 detents
  CMD_PRESET_SAVE = 0x0030,      // u8 slot, char[24] name
  CMD_PRESET_RECALL = 0x0031,    // u8 slot
  CMD_PRESET_LIST = 0x0032,
  CMD_PRESET_DELETE = 0x0033,
  CMD_GET_BATTERY = 0x0040,
  CMD_GET_TELEMETRY = 0x0041,    // compact telemetry
  CMD_SET_NOTIFY = 0x0042,       // u8 telemetry rate Hz (0 off), u8 param notifications on/off
  CMD_FW_INFO = 0x0050,
  CMD_FW_UPDATE_BEGIN = 0x0051,  // reserved: hardware-specific DFU
  CMD_SAVE_SETTINGS = 0x0060,    // force persistence now
  NTF_PARAMS_CHANGED = 0x8001,   // u8 origin, (u16 id, f32 value)...
  NTF_DIAL_EVENT = 0x8002,       // u8 side, u8 kind, i8 detents|gesture, u8 action, u8 result
  NTF_TELEMETRY = 0x8003,
  NTF_BATTERY = 0x8004,
  NTF_FAULT = 0x8005,            // u16 code
};

enum Status : u8 {
  ST_OK = 0, ST_UNKNOWN_COMMAND = 1, ST_BAD_LENGTH = 2, ST_BAD_PARAM = 3, ST_CLAMPED = 4,
  ST_NOT_AUTHORIZED = 5, ST_BUSY = 6, ST_UNSUPPORTED = 7, ST_BAD_CRC = 8, ST_BAD_VERSION = 9,
  ST_STORAGE = 10, ST_LOCKED = 11, ST_BAD_FRAME = 12, ST_EMPTY_SLOT = 13,
};

enum Origin : u8 { ORIGIN_APP = 0, ORIGIN_HARDWARE = 1, ORIGIN_FIRMWARE = 2 };

enum ResetScope : u8 { RESET_AUDIO = 0, RESET_ENV = 1, RESET_MUS = 2, RESET_ENGINEERING = 3, RESET_FACTORY = 4 };

// Capability bits reported by HELLO / GET_CAPABILITIES.
enum Capability : u32 {
  CAP_TWELVE_DRIVERS = 1u << 0, CAP_DUAL_CHANNEL = 1u << 1, CAP_EQ10 = 1u << 2, CAP_PITCH = 1u << 3,
  CAP_PAN = 1u << 4, CAP_REVERB = 1u << 5, CAP_COMPRESSOR = 1u << 6, CAP_GATE = 1u << 7,
  CAP_BG_NOISE = 1u << 8, CAP_ANC = 1u << 9, CAP_ANC_SIMULATED_ONLY = 1u << 10, CAP_PRESETS = 1u << 11,
  CAP_TELEMETRY = 1u << 12, CAP_DIALS = 1u << 13, CAP_BATTERY = 1u << 14, CAP_OTA = 1u << 15,
  CAP_AUTH = 1u << 16, CAP_VIRTUAL_DEVICE = 1u << 17,
};

u16 crc16(const u8* data, u32 len);

struct Writer {
  u8* buf; u32 cap, len; bool overflow;
  void begin(u8* b, u32 c) { buf = b; cap = c; len = 0; overflow = false; }
  void u8_(u8 v) { if (len + 1 > cap) { overflow = true; return; } buf[len++] = v; }
  void u16_(u16 v) { u8_((u8)v); u8_((u8)(v >> 8)); }
  void u32_(u32 v) { u16_((u16)v); u16_((u16)(v >> 16)); }
  void f32_(float f) { union { float f; u32 u; } x; x.f = f; u32_(x.u); }
  void bytes(const void* p, u32 n) { const u8* s = (const u8*)p; for (u32 i = 0; i < n; ++i) u8_(s[i]); }
  void str(const char* s, u32 fixed) { u32 i = 0; for (; s && s[i] && i < fixed; ++i) u8_((u8)s[i]); for (; i < fixed; ++i) u8_(0); }
};

struct Reader {
  const u8* buf; u32 len, pos; bool err;
  void begin(const u8* b, u32 l) { buf = b; len = l; pos = 0; err = false; }
  u32 left() const { return len - pos; }
  u8 u8_() { if (pos + 1 > len) { err = true; return 0; } return buf[pos++]; }
  u16 u16_() { u16 a = u8_(); return (u16)(a | (u16)(u8_() << 8)); }
  u32 u32_() { u32 a = u16_(); return a | ((u32)u16_() << 16); }
  float f32_() { union { u32 u; float f; } x; x.u = u32_(); return x.f; }
};

// Builds a complete frame into `out` (capacity >= kHeader + payloadLen + kTrailer). Returns frame length.
u32 build_frame(u8* out, u8 type, u16 seq, u16 cmd, const u8* payload, u32 payloadLen);

struct ParsedFrame { u8 type; u16 seq; u16 cmd; const u8* payload; u32 len; };
// Returns ST_OK or an error status.
u8 parse_frame(const u8* data, u32 len, ParsedFrame* out);

// SHA-256 / HMAC-SHA256 (used for session authentication).
void sha256(const u8* data, u32 len, u8 out[32]);
void hmac_sha256(const u8* key, u32 keyLen, const u8* msg, u32 msgLen, u8 out[32]);

}  // namespace proto
}  // namespace infono
