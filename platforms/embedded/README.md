# Embedded port (future headphone chipset)

Status: **template only** — no chipset has been selected and nothing here has run on hardware.
`infono_port_template.c` compiles as C99/C11 against `firmware/include/infono/infono.h`:

```bash
gcc -std=c11 -fsyntax-only -Wall -Wextra -DINFONO_PORT_SYNTAX_CHECK -I firmware/include platforms/embedded/infono_port_template.c
```

## Steps

1. **Build the core** with the vendor compiler: `firmware/core/{params,engine,device,api}.cpp` and
   `firmware/protocol/protocol.cpp` (add `firmware/diagnostics/selftest.cpp` only for factory/self-test builds).
   Flags: C++17, `-fno-exceptions -fno-rtti`, `-DINFONO_MAX_SAMPLE_RATE=48000`, optimisation for speed, hard-float.
   The core needs only compiler-runtime helpers (`memcpy`, integer/double conversions, `sqrt`/`sqrtf` unless
   `-fno-math-errno`). No heap, libc I/O or RTOS calls.
2. **Reserve memory**: one statically allocated, 16-byte aligned block ≥ `infono_instance_size()`
   (531,896 B for the 48 kHz build). Placing it in fast RAM matters: the audio path touches delay lines every sample.
3. **Implement the HAL** (`infono_hal`): flash storage (keys 1 and 2, ≤ 8 KB each, power-fail safe), TRNG,
   fuel gauge, AVRCP media keys, BLE notify, logging.
4. **Audio**: from the TDM/I2S DMA half-complete callback, de-interleave mics and decoded Bluetooth audio, call
   `infono_process()` with 12 driver output buffers, interleave into TDM slots in driver order (remap in the port
   if the board differs). Block size 32–128 frames recommended.
5. **Control loop / task** (single context): BLE frame reassembly → `infono_handle_frame()`; encoders →
   `infono_dial_rotate()` / `infono_dial_press()`; `infono_tick()` every 5–20 ms.
6. **Sessions**: `infono_session_open(conn, 1)` on every BLE connection *before* forwarding frames;
   `infono_session_close()` on disconnect; provision the pairing secret at bonding.
7. **Verify**: run the self-test (`infono_selftest`) on the target once and compare with document 12; then the
   physical validation checklist.

## Rules

- `infono_process` runs in the audio context only; everything else in one control context. Do not call control
  functions from interrupts — set flags and handle them in the control loop.
- Never modify the portable core for a board; board specifics belong in the port. If the core needs a change,
  it is made once for all targets.
- Do not ship with the template's placeholder pairing secret.

See `manufacturer/documentation/02_Firmware_Architecture.md` and `07_Hardware_Requirements.md`.
