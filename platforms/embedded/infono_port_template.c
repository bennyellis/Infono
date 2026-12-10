/*
 * Infono chipset port — TEMPLATE.
 *
 * Shows how the portable firmware core (firmware/include/infono/infono.h) is hosted on
 * a headphone SoC. Every `chip_*` / `bsp_*` symbol is a placeholder for the vendor SDK
 * of the chipset the manufacturer selects; none of them exist yet. Nothing in this
 * file has run on hardware.
 *
 * Compile check (no hardware needed):
 *   gcc -std=c11 -fsyntax-only -Wall -Wextra -DINFONO_PORT_SYNTAX_CHECK \
 *       -I firmware/include platforms/embedded/infono_port_template.c
 */
#include "infono/infono.h"

#include <stdint.h>
#include <string.h>

/* ------------------------------------------------------------------ board configuration */
#define PORT_SAMPLE_RATE      48000.0f   /* build the core with -DINFONO_MAX_SAMPLE_RATE=48000 */
#define PORT_BLOCK_FRAMES     64         /* DMA half-buffer, frames */
#define PORT_TDM_SLOTS        12         /* one slot per driver (see 07_Hardware_Requirements.md) */
#define PORT_MIC_CHANNELS     2          /* external environmental mics, L / R */
#define PORT_BLE_SESSION      0u         /* phone app over BLE */
#define PORT_INSTANCE_BYTES   (600u * 1024u)  /* >= infono_instance_size() for the 48 kHz build (~532 KB) */

/* ------------------------------------------------------------------ vendor SDK placeholders */
#ifdef INFONO_PORT_SYNTAX_CHECK
/* Declarations only, so the template can be syntax-checked without an SDK. */
int  chip_flash_read(uint32_t region, uint8_t* buf, uint32_t cap);          /* returns bytes read */
int  chip_flash_write(uint32_t region, const uint8_t* buf, uint32_t len);   /* returns 1 on success */
void chip_trng_fill(uint8_t* buf, uint32_t len);
int  chip_fuel_gauge_read(uint8_t* percent, uint8_t* charging);
void chip_avrcp_send(int op);                                              /* AVRCP play/next/prev */
void chip_ble_notify(uint32_t conn, const uint8_t* data, uint32_t len);   /* GATT notification */
void chip_log(int level, const char* msg);
uint32_t chip_millis(void);
void chip_i2s_tdm_start(int32_t* tx, int32_t* rx, uint32_t frames, void (*half_cb)(int half));
int32_t chip_encoder_read_delta(int side);                                 /* detents since last read */
int  chip_encoder_button(int side);                                        /* 1 = pressed edge */
float chip_a2dp_pop(float* l, float* r, uint32_t frames);                  /* decoded Bluetooth audio */
void chip_wait_event_ms(uint32_t ms);
#endif

/* ------------------------------------------------------------------ static memory */
static uint8_t g_instance_mem[PORT_INSTANCE_BYTES] __attribute__((aligned(64)));
static infono_instance* g_fw;

/* DMA buffers: double-buffered, interleaved 32-bit TDM. */
static int32_t g_tdm_tx[2 * PORT_BLOCK_FRAMES * PORT_TDM_SLOTS];
static int32_t g_mic_rx[2 * PORT_BLOCK_FRAMES * PORT_MIC_CHANNELS];

/* De-interleaved working buffers (audio context only). */
static float g_env_l[PORT_BLOCK_FRAMES], g_env_r[PORT_BLOCK_FRAMES];
static float g_mus_l[PORT_BLOCK_FRAMES], g_mus_r[PORT_BLOCK_FRAMES];
static float g_drv[INFONO_DRIVER_COUNT][PORT_BLOCK_FRAMES];

/* ------------------------------------------------------------------ HAL callbacks (control context) */
static void hal_send_frame(void* user, infono_u32 session, const infono_u8* data, infono_u32 len) {
  (void)user;
  /* BLE: the transport fragments frames larger than (ATT MTU - 3) — see 03_Protocol_Specification.md §BLE. */
  chip_ble_notify(session, data, len);
}
static infono_u32 hal_storage_read(void* user, infono_u32 key, infono_u8* buf, infono_u32 cap) {
  (void)user;
  int n = chip_flash_read(key, buf, cap);    /* key 1 = settings, key 2 = presets (<= 8 KB each) */
  return n > 0 ? (infono_u32)n : 0u;
}
static int hal_storage_write(void* user, infono_u32 key, const infono_u8* buf, infono_u32 len) {
  (void)user;
  /* Must be power-fail safe on hardware: write to an alternate sector, then switch. */
  return chip_flash_write(key, buf, len);
}
static void hal_random(void* user, infono_u8* buf, infono_u32 len) { (void)user; chip_trng_fill(buf, len); }
static int hal_battery(void* user, infono_u8* level, infono_u8* charging) {
  (void)user;
  return chip_fuel_gauge_read(level, charging);
}
static void hal_media(void* user, int cmd) { (void)user; chip_avrcp_send(cmd); /* 0 play/pause, 1 next, 2 previous */ }
static void hal_log(void* user, int level, const char* msg) { (void)user; chip_log(level, msg); }

/* ------------------------------------------------------------------ audio context (DMA ISR / audio task) */
static inline float s32_to_f(int32_t x) { return (float)x * (1.0f / 2147483648.0f); }
static inline int32_t f_to_s32(float x) {
  if (x > 0.9999999f) x = 0.9999999f;
  if (x < -1.0f) x = -1.0f;
  return (int32_t)(x * 2147483647.0f);
}

/* Called by the I2S/TDM driver when one half of the double buffer is free. Must finish within
 * PORT_BLOCK_FRAMES / sample rate (1.33 ms at 64 frames / 48 kHz). No allocation, no locks, no logging. */
static void audio_half_complete(int half) {
  const int32_t* mic = &g_mic_rx[half * PORT_BLOCK_FRAMES * PORT_MIC_CHANNELS];
  for (uint32_t i = 0; i < PORT_BLOCK_FRAMES; ++i) {
    g_env_l[i] = s32_to_f(mic[i * PORT_MIC_CHANNELS + 0]);
    g_env_r[i] = s32_to_f(mic[i * PORT_MIC_CHANNELS + 1]);
  }
  chip_a2dp_pop(g_mus_l, g_mus_r, PORT_BLOCK_FRAMES);   /* fills silence on underrun */

  float* drivers[INFONO_DRIVER_COUNT];
  for (int d = 0; d < INFONO_DRIVER_COUNT; ++d) drivers[d] = g_drv[d];
  /* Monitor outputs are not needed on hardware (NULL); the 12 driver signals are. */
  infono_process(g_fw, g_env_l, g_env_r, g_mus_l, g_mus_r, NULL, NULL, drivers, PORT_BLOCK_FRAMES);

  /* Interleave into TDM slots. Slot order = driver order (wire-stable):
   * 0 env-L-low 1 env-L-mid 2 env-L-high 3 env-R-low 4 env-R-mid 5 env-R-high
   * 6 mus-L-low 7 mus-L-mid 8 mus-L-high 9 mus-R-low 10 mus-R-mid 11 mus-R-high
   * Remap here if the board routes slots differently — never in the core. */
  int32_t* tx = &g_tdm_tx[half * PORT_BLOCK_FRAMES * PORT_TDM_SLOTS];
  for (uint32_t i = 0; i < PORT_BLOCK_FRAMES; ++i)
    for (int d = 0; d < PORT_TDM_SLOTS; ++d) tx[i * PORT_TDM_SLOTS + d] = f_to_s32(g_drv[d][i]);
}

/* ------------------------------------------------------------------ transports & inputs (control context) */
/* GATT write on the Infono control characteristic, after reassembly of a full frame. */
void port_ble_frame_received(uint32_t conn, const uint8_t* frame, uint32_t len) {
  infono_handle_frame(g_fw, conn, frame, len);
}
void port_ble_connected(uint32_t conn) {
  /* Production: require the app to authenticate (pairing secret provisioned at bonding). */
  infono_session_open(g_fw, conn, 1);
}
void port_ble_disconnected(uint32_t conn) { infono_session_close(g_fw, conn); }

/* Rotary encoders: sample in the control loop (or from a GPIO ISR that only sets flags —
 * the core's control functions are not ISR-safe and must not run concurrently with each other). */
static void poll_dials(uint32_t now) {
  for (int side = 0; side < 2; ++side) {
    int32_t det = chip_encoder_read_delta(side);   /* clockwise = positive = louder */
    if (det) infono_dial_rotate(g_fw, side, (int)det);
    if (chip_encoder_button(side)) infono_dial_press(g_fw, side, now);   /* core resolves single vs double */
  }
}

/* ------------------------------------------------------------------ entry point */
int infono_port_main(void) {
  if (infono_instance_size() > sizeof(g_instance_mem)) return -1;   /* rebuild core with 48 kHz limits */
  infono_hal hal;
  memset(&hal, 0, sizeof hal);
  hal.send_frame = hal_send_frame;
  hal.storage_read = hal_storage_read;
  hal.storage_write = hal_storage_write;
  hal.random_bytes = hal_random;
  hal.battery = hal_battery;
  hal.media_command = hal_media;
  hal.log = hal_log;

  g_fw = infono_create(g_instance_mem, sizeof g_instance_mem, &hal, PORT_SAMPLE_RATE);  /* loads settings */
  if (!g_fw) return -2;

  /* Placeholder secret: replace with a per-device value derived at BLE bonding. */
  static const infono_u8 secret[] = {'c', 'h', 'a', 'n', 'g', 'e', '-', 'm', 'e'};
  infono_set_pairing_secret(g_fw, secret, sizeof secret);

  chip_i2s_tdm_start(g_tdm_tx, g_mic_rx, PORT_BLOCK_FRAMES, audio_half_complete);

  for (;;) {                               /* control loop: 10 ms cadence */
    uint32_t now = chip_millis();
    poll_dials(now);
    infono_tick(g_fw, now);                /* double-press timeout, debounced flash save, telemetry */
    chip_wait_event_ms(10);
  }
}
