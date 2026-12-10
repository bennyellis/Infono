/*
 * Infono firmware core — public C API.
 *
 * This is the only interface hosts use: the desktop/web simulator (via WebAssembly),
 * mobile native modules (JNI / Swift / JSI), the automated tests, and — later — the
 * chipset-specific firmware shell. It is plain C so every toolchain can bind to it.
 *
 * Threading contract
 *   - infono_process() is the real-time audio entry point. It never allocates,
 *     blocks, logs or calls host callbacks.
 *   - Every other function belongs to the control context (one thread, or the
 *     same thread between audio callbacks). Parameter changes made here reach the
 *     audio context through a lock-free single-producer/single-consumer queue.
 */
#ifndef INFONO_H
#define INFONO_H

#ifdef __cplusplus
extern "C" {
#endif

typedef unsigned char infono_u8;
typedef unsigned short infono_u16;
typedef unsigned int infono_u32;
#ifdef __cplusplus
typedef decltype(sizeof(0)) infono_size;
#else
#include <stddef.h>
typedef size_t infono_size;
#endif

#define INFONO_DRIVER_COUNT 12
#define INFONO_CHANNEL_ENV 0
#define INFONO_CHANNEL_MUS 1

/* ---------------------------------------------------------------- HAL callbacks
 * Implemented by each host / chipset port. Any may be NULL. Called only from the
 * control context. */
typedef struct infono_hal {
  void* user;
  /* Transport: deliver a protocol frame (response or notification) to a session. */
  void (*send_frame)(void* user, infono_u32 session, const infono_u8* data, infono_u32 len);
  /* Non-volatile storage. Return bytes read / 1 on successful write, 0 on failure. */
  infono_u32 (*storage_read)(void* user, infono_u32 key, infono_u8* buf, infono_u32 cap);
  int (*storage_write)(void* user, infono_u32 key, const infono_u8* buf, infono_u32 len);
  /* Fill with cryptographically suitable random bytes (used for auth nonces). */
  void (*random_bytes)(void* user, infono_u8* buf, infono_u32 len);
  /* Battery: level 0..100, charging 0/1. Return 0 if unknown (simulator). */
  int (*battery)(void* user, infono_u8* level, infono_u8* charging);
  /* Media transport commands produced by dial actions: 0 play/pause, 1 next, 2 previous. */
  void (*media_command)(void* user, int command);
  /* Diagnostic log line (control context only). level 0 debug .. 3 error. */
  void (*log)(void* user, int level, const char* message);
} infono_hal;

/* ---------------------------------------------------------------- telemetry */
typedef struct infono_channel_telemetry {
  float in_peak, in_rms;          /* after input gain, before effects (linear) */
  float out_peak, out_rms;        /* after volume / limiter, before crossover */
  float gate_gain;                /* 0..1 */
  float gate_open;                /* 0 / 1 */
  float comp_gr_db;               /* <= 0 */
  float limiter_gr_db;            /* <= 0 */
  float pitch_ratio;              /* 1 = no shift */
  float effective_gain;           /* volume x mute x conversation (linear) */
} infono_channel_telemetry;

typedef struct infono_driver_telemetry {
  float peak, rms, peak_hold;     /* linear, per telemetry period */
  float gain_db;
  infono_u32 clip_count;          /* cumulative samples >= 0 dBFS before the driver limiter */
  infono_u32 flags;               /* bit0 muted, bit1 soloed, bit2 audible, bit3 inverted */
} infono_driver_telemetry;

typedef struct infono_telemetry {
  infono_u32 seq;                 /* increments every audio block */
  infono_u32 blocks;
  float sample_rate;
  infono_u32 block_size;
  infono_channel_telemetry ch[2];
  infono_driver_telemetry drv[INFONO_DRIVER_COUNT];
  float mon_peak[2], mon_rms[2];
  float master_gr_db;
  infono_u32 master_limited_samples;
  infono_u32 flags;               /* bit0 emergency mute, bit1 feedback trip, bit2 startup ramp,
                                     bit3 live mic monitoring, bit4 ANC on, bit5 conversation */
  float anc_model_atten_db[3];    /* conceptual model at 100 Hz, 500 Hz, 2 kHz */
  float anc_residual_rms;         /* conceptual: modelled residual of env mic leakage */
  float bg_rms;
  float latency_ms;               /* algorithmic latency of the current configuration */
  float xo_freq[2][2];            /* [channel][low/high] crossover frequencies in use */
  infono_u32 xrun_underruns;      /* host-reported (infono_report_xruns) */
  infono_u32 xrun_overruns;
} infono_telemetry;

/* Diagnostic taps (ring buffers of recent samples). */
enum infono_tap_source {
  INFONO_TAP_ENV_IN = 0, INFONO_TAP_ENV_PRE_PITCH, INFONO_TAP_ENV_POST_PITCH, INFONO_TAP_ENV_OUT,
  INFONO_TAP_MUS_IN, INFONO_TAP_MUS_PRE_PITCH, INFONO_TAP_MUS_POST_PITCH, INFONO_TAP_MUS_OUT,
  INFONO_TAP_MON_L, INFONO_TAP_MON_R,
  INFONO_TAP_DRIVER_0 = 16 /* .. INFONO_TAP_DRIVER_0 + 11 */
};
#define INFONO_TAP_SLOTS 4
#ifndef INFONO_TAP_SIZE
#define INFONO_TAP_SIZE 2048   /* samples per tap ring (power of two) */
#endif

/* ---------------------------------------------------------------- params */
typedef struct infono_param_info {
  infono_u16 id;
  infono_u16 flags;
  float min, max, def, step;
  const char* name;
  const char* unit;
  infono_u8 group;
} infono_param_info;

/* ---------------------------------------------------------------- self test */
typedef struct infono_test_result {
  const char* name;
  const char* unit;
  float measured;
  float lo, hi;                   /* acceptance window (inclusive) */
  int passed;
} infono_test_result;

typedef struct infono_instance infono_instance;

const char* infono_version(void);
infono_u32 infono_protocol_version(void);

infono_size infono_instance_size(void);
/* Construct an instance in caller-provided memory (>= infono_instance_size(), 16-byte aligned).
 * sample_rate 8000..INFONO_MAX_SAMPLE_RATE. Loads persisted settings through the HAL. */
infono_instance* infono_create(void* memory, infono_size size, const infono_hal* hal, float sample_rate);
/* Change sample rate (control context, audio stopped). Settings are kept. */
int infono_set_sample_rate(infono_instance* inst, float sample_rate);

/* Real-time processing. Any input may be NULL (silence). Outputs: stereo monitor
 * downmix, and optionally the 12 driver signals (drivers may be NULL, or an array
 * of 12 pointers each of which may be NULL). Any frame count is accepted. */
void infono_process(infono_instance* inst,
                    const float* env_l, const float* env_r,
                    const float* mus_l, const float* mus_r,
                    float* mon_l, float* mon_r,
                    float* const* drivers, infono_u32 frames);

/* Control context. */
void infono_tick(infono_instance* inst, infono_u32 now_ms);   /* call every 5-20 ms */
void infono_handle_frame(infono_instance* inst, infono_u32 session, const infono_u8* data, infono_u32 len);
void infono_session_open(infono_instance* inst, infono_u32 session, int requires_auth);
void infono_session_close(infono_instance* inst, infono_u32 session);
/* Pairing secret for authenticated (remote) sessions; up to 32 bytes. */
void infono_set_pairing_secret(infono_instance* inst, const infono_u8* secret, infono_u32 len);

int infono_param_set(infono_instance* inst, infono_u16 id, float value);  /* 0 ok, <0 error */
float infono_param_get(const infono_instance* inst, infono_u16 id);
void infono_dial_rotate(infono_instance* inst, int side, int detents);  /* side 0 left, 1 right */
void infono_dial_press(infono_instance* inst, int side, infono_u32 now_ms);

infono_u32 infono_param_count(void);
const infono_param_info* infono_param_info_at(infono_u32 index);

/* Copies the latest consistent telemetry snapshot. Returns 1 on success. */
int infono_get_telemetry(const infono_instance* inst, infono_telemetry* out);
void infono_set_tap(infono_instance* inst, infono_u32 slot, infono_u32 source);
/* Copies the most recent n (<= INFONO_TAP_SIZE) samples of a tap slot, oldest first. */
infono_u32 infono_read_tap(const infono_instance* inst, infono_u32 slot, float* out, infono_u32 n);
/* Host-reported audio I/O health, folded into diagnostics. */
void infono_report_xruns(infono_instance* inst, infono_u32 underruns, infono_u32 overruns);

/* Runs the built-in measurement suite on a scratch instance located in `scratch`
 * (>= infono_instance_size()). Writes up to max results; returns the count. */
infono_u32 infono_selftest(void* scratch, infono_size scratch_size, infono_test_result* results, infono_u32 max);

#ifdef __cplusplus
}
#endif
#endif /* INFONO_H */
