# 09 — Firmware Deployment, Updates and Manufacturer Deliverables

## Principle

Infono owns the firmware. The manufacturer provides a programmable platform and installs only firmware images
that Infono has approved and signed. Infono does not generate production binaries for unspecified hardware and
does not flash third-party headphones.

## What the manufacturer must provide

| # | Deliverable | Why |
|---|---|---|
| 1 | Exact chipset / module model(s) | Toolchain, FPU, memory, audio and BLE capabilities |
| 2 | Audio development kit / evaluation board | Bring-up before custom PCBs |
| 3 | SDK access (compiler, BSP, audio framework, BLE stack) | Build the port |
| 4 | Reference firmware for the platform | Starting point for drivers, power, BLE |
| 5 | Development and modification rights; licence terms for SDK and reference code | Infono must be allowed to ship its own firmware |
| 6 | Circuit schematics and PCB revision | Port and debug |
| 7 | Pin / peripheral assignments (TDM/I2S, mics, encoders, LEDs, PMIC, debug) | HAL implementation |
| 8 | Microphone specifications and positions | Environmental channel and ANC design |
| 9 | Speaker driver specifications (all 12: size, T/S parameters, frequency response, sensitivity) | Crossover and EQ tuning |
| 10 | Amplifier specifications and the number of independent output channels | Must support 12 paths (document 07) |
| 11 | Available memory and processing capability, measured headroom with BLE active | Compute budget |
| 12 | Firmware programming tools (factory and development) | Flashing |
| 13 | Recovery mechanism (ROM bootloader, USB DFU, test pads) | Unbricking |
| 14 | Production flashing procedure and station software | Manufacturing |
| 15 | Firmware signing / secure-boot requirements and key-management options | Approved-image enforcement |
| 16 | At least one functional programmable engineering sample (preferably 3+) | Validation |

## Bring-up process

1. Receive one functional programmable headphone sample.
2. Adapt the portable firmware to its chipset (implement the HAL — see `platforms/embedded/`).
3. Compile the hardware-specific firmware.
4. Install it on the sample.
5. Connect the existing Infono companion app (Physical Device Mode, BLE transport).
6. Physically test every feature (document 10).
7. Refine and validate the firmware (tuning crossovers, EQ, levels, ANC).
8. Provide the approved, signed production firmware to the manufacturer.
9. The manufacturer installs that firmware on production units.

## Firmware updates (OTA) — abstraction only

The protocol reserves `FW_UPDATE_BEGIN` (0x0051), which returns `UNSUPPORTED` today, and the capability bit `OTA`.
To be designed with the selected platform:

- transport (vendor OTA over BLE, BLE DFU, USB-C DFU);
- dual-bank / A-B images with rollback on failed boot;
- signature verification by a boot ROM / secure bootloader with Infono-controlled keys;
- resumable transfer, battery threshold before install, settings migration (settings carry a schema version and
  unknown parameters are ignored, so older settings load in newer firmware);
- the companion app's existing firmware UI (`app/settings/firmware.tsx`) drives the user flow.

## Version identifiers

Firmware semantic version (`INFONO_FW_VERSION_*`, reported by `HELLO`), protocol version, settings schema version,
hardware revision string (from the port). Release notes per firmware release are kept with the source.
