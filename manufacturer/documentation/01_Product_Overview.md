# 01 — Product Overview

## Product

Infono is a pair of wireless over-ear headphones with **two fully independent audio channels**:

- **Environmental channel** — sound captured by external microphones, processed and reproduced inside the earcups.
- **Music / device channel** — audio from a connected Bluetooth device.

Each channel has its own volume, mute and effects and is reproduced by its **own set of speaker drivers**:
each earcup holds six drivers (environmental low/mid/high + music low/mid/high), **twelve in total**. This
architecture is a core product requirement and must be preserved by any hardware design.

Physical controls: a knurled rotary dial on each earcup — left = environmental volume (ear/sound-wave icon),
right = music volume (musical-note icon); each dial also accepts single and double presses.
Other planned hardware: active noise cancellation, DSP, Bluetooth, rechargeable battery, USB-C charging, internal amplifiers.

Visual identity (from the approved reference images in `assets/`): matte white and matte black variants,
oval earcups, fabric cushions, curved headband, integrated yokes, raised knurled dials.

## Division of responsibilities

| Infono | Manufacturer |
|---|---|
| Firmware behaviour, DSP algorithms, control protocol, companion app | Hardware design, acoustics, electronics, chipset integration support |
| Porting the portable core to the selected chipset (with SDK access) | Engineering samples, SDK / tools / reference firmware, schematics |
| Validation of every feature on the prototype | Production assembly and installing the **approved** firmware image |

Infono retains ownership and control of the firmware, the app and product behaviour.

## What exists today

| Item | Status |
|---|---|
| Portable firmware core (C++17 subset with a C API; no heap/libc/exceptions) | Implemented & tested |
| Dual-channel DSP: gain, gate, HPF/LPF, 10-band EQ, ±12 st pitch, compressor, reverb, balance, limiters, 8 background-noise generators | Implemented & tested |
| 3-way digital crossovers → 12 independently processed and metered driver signals | Implemented & tested |
| Dial logic (rotation steps, single/double press, locks, actions) | Implemented & tested (inputs simulated) |
| Presets (8 slots), settings persistence with CRC and schema version | Implemented & tested (storage simulated) |
| Control protocol v1 with HMAC-SHA256 session authentication | Implemented & tested (over in-process / WebAssembly transports) |
| Interactive simulator (WebAssembly build of the same core) | Implemented; runs on desktop and mobile browsers |
| Companion app (React Native / Expo, iOS + Android) | Implemented; connects to the virtual device |
| ANC | **Simulated** — a labelled conceptual model only |
| Interactive 3D headphone model, X-ray / exploded views | **Conceptual physical design** |
| Chipset port, BLE transport, OTA, battery, real encoders | Not started — requires the manufacturer's platform |
| Acoustic performance of any kind | **Requires physical validation** |

## Package contents

See the [document index](README.md). Optional parts of an exported package: the standalone simulator
demo build, the conceptual 3D model, and — only when Infono explicitly chooses — firmware source code.
