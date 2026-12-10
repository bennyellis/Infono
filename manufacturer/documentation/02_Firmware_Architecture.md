# 02 — Firmware Architecture

## Design rules

The core is written to run unchanged on a headphone DSP/MCU:

- C++17 subset, **C API** (`firmware/include/infono/infono.h`) — binds to any SDK.
- **No dynamic memory, exceptions, RTTI, virtual calls, libc or libm** in the core. Math (exp, log, sin/cos, fast
  dB conversion) is implemented in `firmware/core/fw_base.hpp`; the same source already builds freestanding for
  WebAssembly with `clang --target=wasm32 -nostdlib`.
- All buffers are statically sized by two compile-time limits: `INFONO_MAX_SAMPLE_RATE` (default 96000) and
  `INFONO_MAX_BLOCK` (default 256 frames).
- Deterministic: identical output for any host block size (tested: 256 vs 37-frame blocks differ by 0.0).

## Modules

| Module | Path | Role |
|---|---|---|
| Base | `core/fw_base.hpp` | Types, math, atomics, PRNG |
| Parameter registry | `core/params.def` | Every parameter once: wire id, range, default, step, flags, unit |
| Engine (audio context) | `core/engine.*` | Two channel strips, 12 drivers, monitor downmix, telemetry, taps |
| Device (control context) | `core/device.*` | Validation, safety rules, dials, presets, persistence, protocol dispatch |
| DSP blocks | `dsp/` | Biquads, EQ, filters, pitch, reverb, compressor, gate, limiter, noise |
| Crossover | `crossover/` | 3-way Linkwitz-Riley (see document 04) |
| Drivers | `drivers/` | Per-driver gain/delay/polarity/phase/mute/solo/limiter/meters |
| Protocol | `protocol/` | Framing, CRC-16, SHA-256, HMAC |
| Self-test | `diagnostics/selftest.cpp` | Measurement suite usable on any host |
| C API | `core/api.cpp` | Public entry points |

## Hardware abstraction layer

The core never calls the platform directly. A port supplies an `infono_hal` struct of callbacks (any may be NULL):

| Callback | Used for | Hardware implementation |
|---|---|---|
| `send_frame(session, data, len)` | Protocol responses / notifications | BLE GATT notify (fragmented by transport) |
| `storage_read / storage_write(key, …)` | Settings (key 1) and presets (key 2), ≤ 8 KB each, CRC-32 protected | Flash / EEPROM, power-fail-safe |
| `random_bytes` | Authentication nonces | Hardware TRNG |
| `battery(level, charging)` | `GET_BATTERY` | Fuel gauge / PMIC |
| `media_command(0/1/2)` | Dial actions play/pause, next, previous | AVRCP |
| `log(level, msg)` | Diagnostics | UART / RTT |

Audio I/O, encoders and the BLE stack are driven by the port calling into the core (see
`platforms/embedded/infono_port_template.c`, which compiles as C99/C11 against the public header).

## Threading contract

| Context | Entry points | Rules |
|---|---|---|
| Audio | `infono_process()` | Never allocates, blocks, logs or calls the HAL. Any frame count; internally ≤ 256-frame chunks. |
| Control | everything else (`infono_handle_frame`, `infono_tick`, `infono_dial_*`, `infono_param_*`, …) | Single thread / task, not re-entrant, not ISR-safe. |

Control → audio: lock-free single-producer/single-consumer queue of `(param index, value)`; the engine applies
pending changes at block start and recomputes only affected modules. Gains ramp linearly (10–30 ms) to avoid
clicks. Audio → control: telemetry via a seqlock double buffer; diagnostic taps via lock-free ring buffers.
`infono_tick()` should run every 5–20 ms (double-press timeout, debounced flash writes after 1 s idle, telemetry notifications).

## Memory (measured)

`infono_instance_size()` printed by a test program built with g++ for x86-64:

| Build | Instance RAM |
|---|---|
| `INFONO_MAX_SAMPLE_RATE=48000` (recommended for the headphones) | **466,384 bytes (≈ 455 KiB)** |
| `INFONO_MAX_SAMPLE_RATE=96000` (simulator default) | **800,720 bytes (≈ 782 KiB)** |

Breakdown at 48 kHz (computed from the buffer declarations): reverb delay lines ≈ 268 KB (two channels),
pitch delay lines 64 KB (4096 samples × 2 sides × 2 channels; 8192 when built for 96 kHz), driver delay lines + block buffers ≈ 61 KB,
diagnostic taps 32 KB, protocol/persistence scratch ≈ 15 KB. Reduction options for constrained chips (not yet
implemented): compile out taps (−32 KB), cap
reverb room size (−up to 50 %). On a 32-bit target pointer-size differences change the total by < 1 KB.

Code size: the core (excluding the self-test suite) compiled with clang 18 for Cortex-M7, `-Os`,
hard-float: **≈ 54 KB of `.text`** (api 0.9 KB, device 11.5 KB, engine 29.7 KB, params 10.2 KB, protocol 1.6 KB);
not linked, so final size depends on the toolchain runtime. The WebAssembly build including the self-test is 142,705 bytes.

## Porting

See `platforms/embedded/README.md`. In short: build the core with the chip's compiler and 48 kHz limits,
implement the HAL, connect the TDM/I2S DMA callback to `infono_process`, the BLE control characteristic to
`infono_handle_frame`, the encoders to `infono_dial_*`, and call `infono_tick` from the control loop. The
core needs from the toolchain only a few compiler-runtime helpers (on Cortex-M7: `__aeabi_*` integer/double
conversions, `memcpy`, and `sqrt`/`sqrtf` unless built with `-fno-math-errno`), which every ARM toolchain provides.

## Versioning

| Item | Where | Current |
|---|---|---|
| Firmware version | `INFONO_FW_VERSION_*` | 0.1.0 |
| Protocol version | frame byte 2, `HELLO` | 1 |
| Settings schema | settings/presets blobs, `HELLO` | 1 — unknown parameter ids in stored data are skipped, so older blobs load in newer firmware |
| Parameter ids | `params.def` | never reused; ids are wire-stable |
