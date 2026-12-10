# Infono firmware & simulator architecture

Status: implemented and tested (firmware core 0.1.0, protocol v1). Hardware-specific parts are clearly marked as not yet possible.

## Decision record

| Decision | Choice | Why |
| --- | --- | --- |
| Firmware language | C++17 subset, C API (`firmware/include/infono/infono.h`) | Compiles for every target incl. bare-metal DSPs; C ABI binds to WebAssembly, JNI, Swift, JSI. |
| Runtime constraints | No heap, exceptions, RTTI, virtual calls, libc or libm in the core | Same source runs freestanding (WebAssembly today, chipset tomorrow). Math is implemented in `fw_base.hpp`. |
| App framework | Keep the existing **React Native / Expo** companion app | It already implements every consumer screen and a clean `InfonoDeviceAdapter` seam. Rewriting it in Flutter would discard working, approved UI. |
| Simulator runtime | Firmware compiled to **WebAssembly** (plain `clang --target=wasm32`, no Emscripten) running in an AudioWorklet | One build runs on Windows, macOS, Android and iOS browsers *and* inside the companion app (WebView). The browser uses WASAPI / Core Audio / AAudio / AVAudioSession underneath. |
| Native hosts | CMake static library + offline CLI host | Tests, CI and manufacturer tooling run the identical core natively. |
| Control protocol | Binary framed protocol + parameter registry | Same bytes over BLE, WebSocket, WebView bridge or in-process calls. |

## Layers

```
 firmware/                         portable core — the code that will ship on the headphones
   core/fw_base.hpp                types, deterministic math, atomics (freestanding)
   core/params.def                 parameter registry (single source of truth, wire ids)
   core/engine.*                   real-time audio engine (audio context only)
   core/device.*                   control context: validation, safety, dials, presets, persistence, protocol
   core/api.cpp                    C API
   dsp/                            biquads, EQ, filters, pitch, reverb, compressor, gate, limiter, noise
   crossover/                      3-way Linkwitz-Riley crossover (LR2 / LR4, phase compensation)
   drivers/                        the twelve driver outputs: gain, delay, polarity, phase, mute/solo, limiter, meters
   protocol/                       framing, CRC-16, SHA-256 / HMAC
   diagnostics/selftest.cpp        measurement suite (runs natively and in WebAssembly)
   include/infono/infono.h         public C API + HAL callback struct
 platforms/wasm/                   WebAssembly shim + build script
 platforms/embedded/               template + requirements for the future chipset port
 protocol/ts/                      TypeScript protocol client, generated parameter table, wasm host wrapper
 protocol/schemas/params.json      generated registry (consumed by docs, app, tests)
 simulator/cli/                    offline host: WAV in -> 12 driver WAVs + monitor + telemetry
 simulator/web/                    interactive simulator (AudioWorklet host, 3D model, diagnostics)
 tests/firmware/                   native runner (selftest + real-time performance + block-size checks)
 tests/protocol/                   TypeScript client <-> WebAssembly firmware integration tests
```

## Signal flow (per channel; environmental = 0, music = 1)

```
input (mic | device audio) -> input gain -> [+ background noise if routed here]
 -> noise gate -> high-pass -> low-pass -> 10-band EQ -> pitch shift -> compressor -> reverb
 -> balance -> volume x mute x conversation mode (safety-capped) -> channel limiter
 -> per side: 3-way crossover -> low / mid / high driver
      -> driver gain, polarity, delay, phase allpass, mute/solo, driver limiter, meters
```

The 12 driver signals are the firmware's real outputs. On hardware each feeds one DAC/amplifier path.
For listening on ordinary headphones the engine also produces a **stereo monitoring downmix**
(left six drivers -> left ear, right six -> right ear) with monitor gain, live-mic opt-in, feedback protection,
emergency mute, a 1 s start-up fade and a master limiter. The downmix is a monitoring aid only — it does not
reproduce the acoustics of twelve physical drivers.

Driver order (wire-stable): `0 env-L-low, 1 env-L-mid, 2 env-L-high, 3 env-R-low, 4 env-R-mid, 5 env-R-high,
6 music-L-low, 7 music-L-mid, 8 music-L-high, 9 music-R-low, 10 music-R-mid, 11 music-R-high`.

## Threading contract

- `infono_process()` is the only audio-context entry. It never allocates, blocks, logs or calls the HAL.
- Everything else is control context. Parameter changes cross to the audio context through a lock-free SPSC
  queue (`ParamQueue`); the engine recomputes only the modules marked dirty, at block boundaries.
- Gains ramp linearly (no zipper noise, exact silence at the end of a mute ramp).
- Telemetry goes the other way through a seqlock double buffer; diagnostic taps are lock-free ring buffers.
- Any host block size works (internally split into ≤ 256-frame chunks). Output is bit-identical across block
  sizes (tested).

## Parameters

`firmware/core/params.def` defines every parameter once: wire id, range, default, step, flags (persist / preset /
engineering / bool / enum / momentary) and unit. From it come the firmware tables, validation
(`param_sanitize`: clamp, quantise, non-finite -> default), persistence, capability reporting, the generated
TypeScript table (`protocol/ts/params.generated.ts`) and `protocol/schemas/params.json`.

Regenerate after editing the registry:

```bash
cmake --build firmware/build && firmware/build/infono_paramdump > /tmp/p.json && node tools/gen_protocol.mjs /tmp/p.json
platforms/wasm/build.sh
```

Cross-parameter safety rules live in `Device::set_param`: volumes are capped by the safety maxima (lowering a
maximum pulls the current volume down and notifies every client), the sudden-sound protection lowers the
environmental channel ceiling to -12 dBFS.

## Protocol v1 (summary)

Frame: `'I' 'N' | version | type | seq u16 | cmd u16 | len u16 | payload | CRC-16/CCITT-FALSE`, little-endian.
Responses echo `seq` and start with a status byte. Commands cover hello/identity, capabilities, HMAC-SHA256
challenge-response authentication, parameter table, get/set parameters (atomic batches, per-value clamping report),
reset scopes, dial input, presets, battery, telemetry, notification control and settings save. Notifications:
parameter changes (with origin app / hardware / firmware), dial events, telemetry, battery, faults.
Full byte layouts: `firmware/protocol/protocol.hpp` and `protocol/ts/infono-protocol.ts`.

Every change from any interface follows the same path: command -> firmware validation -> engine queue (audio
changes) -> response to the sender -> `PARAMS_CHANGED` to every other session -> each UI updates.

## Building

```bash
cmake -S firmware -B firmware/build -DCMAKE_BUILD_TYPE=Release && cmake --build firmware/build
firmware/build/infono_tests                     # native measurement suite + performance
platforms/wasm/build.sh                          # -> simulator/web/firmware/infono.wasm (needs clang + wasm-ld)
npm run test:protocol                            # TS client <-> wasm firmware integration tests
```

Compile-time limits: `INFONO_MAX_SAMPLE_RATE` (default 96000; use 48000 on memory-constrained chips),
`INFONO_MAX_BLOCK` (256). The instance needs ~800 KB at 96 kHz (reverb and pitch delay lines dominate).

## What the simulator cannot validate

Physical ANC performance, real twelve-driver acoustics, microphone directionality, embedded chipset latency and
CPU load, battery life, thermal behaviour, wireless reliability, fit/comfort, manufacturing feasibility.
These need a physical prototype. ANC in the simulator is a clearly labelled conceptual model
(`ANC_MODEL_*` parameters, `anc_model_atten_db` telemetry) — not a measurement.

## Related documents

- Manufacturer documentation: [manufacturer/documentation/](../manufacturer/documentation/README.md)
- Embedded porting guide: [platforms/embedded/README.md](../platforms/embedded/README.md)
- Hardware roadmap: [ROADMAP_HARDWARE.md](ROADMAP_HARDWARE.md)
