# 07 — Hardware Requirements

Everything here is derived from the implemented firmware. Figures marked **estimate** are calculations, not
measurements on a headphone chipset; they must be confirmed on the selected platform.

## 1. Audio outputs — twelve independent paths (mandatory)

The firmware produces 12 independent driver signals per sample frame (document 04). The hardware must deliver
each to its own driver through its own conversion and amplification path. Acceptable topologies
(unverified — to be proposed by the manufacturer):

- one 12-channel (or 16-slot) **TDM** DAC/amplifier chain fed by a single TDM port (the port template assumes this), or
- six stereo **I2S** DACs/amps (or three 4-channel TDM devices) on multiple serial ports, or
- smart amplifiers with on-chip DSP, provided the core's 12 outputs reach them unmixed.

A conventional two-output topology is **not** acceptable. Requirements per path: independent gain and mute
(done in firmware), 24-bit or better word length, 48 kHz, sample-synchronous across all 12 paths (the firmware
time-aligns drivers in software with `DRVd_DELAY`; clock skew between DACs would break that).

## 2. Inputs

| Input | Requirement |
|---|---|
| Environmental microphones | ≥ 2 (one per earcup) feeding the environmental channel L/R, 48 kHz. ANC typically needs additional feed-forward / feedback mics — count and placement to be defined by the manufacturer's acoustic design |
| Bluetooth audio | A2DP sink (LE Audio preferred where available), decoded PCM delivered to the core at 48 kHz |
| Rotary encoders | 2 × incremental encoder with push switch (document 06) |

## 3. Compute budget

### Measured on hosts (not on a headphone chipset)

| Measurement | Result | How |
|---|---|---|
| All effects on both channels, 48 kHz, 128-frame blocks, 10 s | 3.3 % of one core | `infono_tests`, Intel Xeon @ 2.1 GHz (cloud VM), see document 12 |
| 99.9th-percentile block time | 7.0 % of the 2.67 ms block budget | same run |
| Offline host, default settings | 51× real time | `infono_sim_cli`, 30 s, same machine, incl. WAV/telemetry I/O |
| Offline host, all effects | 36× real time | same |

Desktop CPU load does **not** predict headphone-chipset load (different ISA, clock, caches, SIMD, memory).

### Estimated operations per sample frame (estimate, counted from the source)

"Operation" ≈ one floating-point multiply, add, compare or memory access. Counts are per stereo frame at 48 kHz.

| Block | Per channel | Notes |
|---|---|---|
| Input gain, balance, volume ramps | ~10 | |
| Noise gate | ~35 | includes fast log2 |
| HPF + LPF (each when enabled) | ~20 each | one biquad per side |
| 10-band EQ | up to ~100 | only non-zero bands run |
| Pitch shift | ~80 + alignment search ≈ 15 averaged | alignment runs on each grain restart (≈ 50 per s at ±12 st) |
| Compressor | ~50 | |
| Reverb | ~130 | 8 combs + 4 allpasses per side |
| Channel limiter | ~10 | |
| Crossover (LR4, both sides) | ~90 | 9 biquads per side |
| **Channel total** | **~110 (minimum) … ~560 (all effects)** | |
| 12 drivers (gain, delay, limiter, meters) | ~260 | +~5 per driver with phase allpass |
| Background noise, monitor, telemetry | ~50 | |

Estimated total: **~25 M operations/s** with effects off, **~70 M operations/s** with every effect on, at 48 kHz.
Recommendation (estimate): a DSP or MCU sustaining ≥ 200 MFLOPS single-precision with hardware FPU, for ≥ 2×
headroom over the all-effects case plus BLE stack and ANC. A fixed-point-only DSP would require porting the DSP
blocks to fixed point — not done.

## 4. Memory (measured)

| Configuration | Firmware instance RAM | Code (`.text`, Cortex-M7 `-Os`, excl. self-test) |
|---|---|---|
| 48 kHz limit (recommended) | 466,384 B | ≈ 54 KB |
| 96 kHz limit | 800,720 B | ≈ 54 KB |

Measured with `sizeof` via `infono_instance_size()` (x86-64 build) and `llvm-size` on objects compiled by clang 18
for `armv7em` / Cortex-M7. Add the vendor BLE stack, audio framework, DMA buffers (port template: 6 KB for 64-frame
double-buffered 12-slot TDM + 2 mics) and stack. Reduction options are listed in document 02 (≈ −100 KB feasible).

Non-volatile storage: 2 records of ≤ 8 KB (settings, presets), written at most once per second of idle after a
change. Firmware image storage depends on the OTA scheme (document 09).

## 5. Other required peripherals

| Peripheral | Purpose | Firmware hook |
|---|---|---|
| Bluetooth (Classic A2DP/AVRCP and/or LE Audio, plus BLE GATT for control) | Audio, media keys, app control | `infono_handle_frame`, `send_frame`, `media_command` |
| True random number generator | Authentication nonces | `random_bytes` |
| Battery fuel gauge / PMIC | `GET_BATTERY` | `battery` |
| Rechargeable battery + USB-C charging | Power | none (charging handled by PMIC) |
| Flash / EEPROM | Settings, presets, firmware images | `storage_read/write` |
| 2 rotary encoders with push | Dials | `infono_dial_rotate/press` |
| Debug UART/RTT, SWD/JTAG or vendor equivalent | Development | `log` |
| ANC hardware path (mics, low-latency filter path) | ANC | not yet in firmware — chip-specific |

## 6. Open hardware parameters

Chipset, microphone count/positions, driver sizes and types, acoustic chambers, amplifier topology and power,
crossover frequencies, battery capacity, encoder model. All are configurable or abstracted in firmware; none are
specified by Infono yet.

## Latency (hard requirement for the environmental path)

Target ≤ 1 ms microphone-to-driver on the environmental (hear-through) path. The firmware itself adds 0 samples of
latency on that path at default settings (measured; see `docs/LATENCY.md`). The selected hardware must therefore
provide: low-latency ADC/DAC filter modes, and a DSP able to run the environmental path in 1–16-sample blocks.
Status: requirement — **needs physical validation** on the engineering sample.
