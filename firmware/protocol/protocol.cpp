#include "protocol.hpp"

namespace infono {
namespace proto {

u16 crc16(const u8* d, u32 n) {
  u16 crc = 0xFFFF;
  for (u32 i = 0; i < n; ++i) {
    crc ^= (u16)(d[i] << 8);
    for (int b = 0; b < 8; ++b) crc = (crc & 0x8000) ? (u16)((crc << 1) ^ 0x1021) : (u16)(crc << 1);
  }
  return crc;
}

u32 build_frame(u8* out, u8 type, u16 seq, u16 cmd, const u8* payload, u32 payloadLen) {
  if (payloadLen > kMaxPayload) payloadLen = kMaxPayload;
  out[0] = kMagic0; out[1] = kMagic1; out[2] = INFONO_PROTOCOL_VERSION; out[3] = type;
  out[4] = (u8)seq; out[5] = (u8)(seq >> 8);
  out[6] = (u8)cmd; out[7] = (u8)(cmd >> 8);
  out[8] = (u8)payloadLen; out[9] = (u8)(payloadLen >> 8);
  for (u32 i = 0; i < payloadLen; ++i) out[kHeader + i] = payload[i];
  u16 c = crc16(out, kHeader + payloadLen);
  out[kHeader + payloadLen] = (u8)c; out[kHeader + payloadLen + 1] = (u8)(c >> 8);
  return kHeader + payloadLen + kTrailer;
}

u8 parse_frame(const u8* d, u32 n, ParsedFrame* f) {
  if (n < kHeader + kTrailer || d[0] != kMagic0 || d[1] != kMagic1) return ST_BAD_FRAME;
  if (d[2] != INFONO_PROTOCOL_VERSION) return ST_BAD_VERSION;
  u32 len = (u32)d[8] | ((u32)d[9] << 8);
  if (len > kMaxPayload || kHeader + len + kTrailer != n) return ST_BAD_LENGTH;
  u16 c = crc16(d, kHeader + len);
  if ((u16)(d[kHeader + len] | (d[kHeader + len + 1] << 8)) != c) return ST_BAD_CRC;
  f->type = d[3];
  f->seq = (u16)(d[4] | (d[5] << 8));
  f->cmd = (u16)(d[6] | (d[7] << 8));
  f->payload = d + kHeader;
  f->len = len;
  return ST_OK;
}

// ------------------------------------------------------------------ SHA-256
static const u32 K[64] = {
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
  0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
  0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2};
static inline u32 ror(u32 x, int n) { return (x >> n) | (x << (32 - n)); }

struct Sha {
  u32 h[8]; u8 blk[64]; u32 n; u64 total;
  void init() {
    static const u32 iv[8] = {0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19};
    for (int i = 0; i < 8; ++i) h[i] = iv[i];
    n = 0; total = 0;
  }
  void compress() {
    u32 w[64];
    for (int i = 0; i < 16; ++i) w[i] = (u32)blk[4 * i] << 24 | (u32)blk[4 * i + 1] << 16 | (u32)blk[4 * i + 2] << 8 | blk[4 * i + 3];
    for (int i = 16; i < 64; ++i) {
      u32 s0 = ror(w[i - 15], 7) ^ ror(w[i - 15], 18) ^ (w[i - 15] >> 3);
      u32 s1 = ror(w[i - 2], 17) ^ ror(w[i - 2], 19) ^ (w[i - 2] >> 10);
      w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }
    u32 a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
    for (int i = 0; i < 64; ++i) {
      u32 t1 = hh + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i];
      u32 t2 = (ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & b) ^ (a & c) ^ (b & c));
      hh = g; g = f; f = e; e = d + t1; d = c; c = b; b = a; a = t1 + t2;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  void update(const u8* d, u32 len) {
    for (u32 i = 0; i < len; ++i) { blk[n++] = d[i]; if (n == 64) { compress(); n = 0; } }
    total += len;
  }
  void final(u8 out[32]) {
    u64 bits = total * 8;
    u8 pad = 0x80; update(&pad, 1);
    u8 z = 0; while (n != 56) update(&z, 1);
    u8 lenb[8]; for (int i = 0; i < 8; ++i) lenb[i] = (u8)(bits >> (56 - 8 * i));
    update(lenb, 8);
    for (int i = 0; i < 8; ++i) { out[4 * i] = (u8)(h[i] >> 24); out[4 * i + 1] = (u8)(h[i] >> 16); out[4 * i + 2] = (u8)(h[i] >> 8); out[4 * i + 3] = (u8)h[i]; }
  }
};

void sha256(const u8* data, u32 len, u8 out[32]) { Sha s; s.init(); s.update(data, len); s.final(out); }

void hmac_sha256(const u8* key, u32 keyLen, const u8* msg, u32 msgLen, u8 out[32]) {
  u8 k[64]; fw_zero(k, 64);
  if (keyLen > 64) sha256(key, keyLen, k); else fw_copy(k, key, keyLen);
  u8 ipad[64], opad[64];
  for (int i = 0; i < 64; ++i) { ipad[i] = k[i] ^ 0x36; opad[i] = k[i] ^ 0x5c; }
  u8 inner[32];
  Sha s; s.init(); s.update(ipad, 64); s.update(msg, msgLen); s.final(inner);
  s.init(); s.update(opad, 64); s.update(inner, 32); s.final(out);
}

}  // namespace proto
}  // namespace infono
