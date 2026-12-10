# 03 — Control Protocol Specification (v1)

Status: **implemented & tested** in the firmware core (`firmware/protocol/`, `firmware/core/device.cpp`) and the
TypeScript client (`protocol/ts/infono-protocol.ts`), over in-process, WebAssembly and WebView transports.
The BLE mapping below is a **proposal** pending the chipset choice.

## 1. Frame format

All multi-byte fields little-endian.

| Offset | Size | Field |
|---|---|---|
| 0 | 1 | Magic `0x49` ('I') |
| 1 | 1 | Magic `0x4E` ('N') |
| 2 | 1 | Protocol version (`1`) |
| 3 | 1 | Type: `0` command, `1` response, `2` notification |
| 4 | 2 | Sequence number (responses echo the command's; notifications use 0) |
| 6 | 2 | Command / notification id |
| 8 | 2 | Payload length `n` (≤ 1024) |
| 10 | n | Payload |
| 10+n | 2 | CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF, no reflection, no xor-out) over bytes `[0, 10+n)` |

Maximum frame: 1036 bytes. A frame that fails validation is answered with a 1-byte status response
(`BAD_FRAME`, `BAD_VERSION`, `BAD_LENGTH` or `BAD_CRC`), echoing seq/cmd when the header is readable.

**Every response payload starts with a status byte.** On error the payload is exactly that byte.
`OK` and `CLAMPED` responses carry the documented body.

## 2. Status codes

| Code | Name | Meaning |
|---|---|---|
| 0 | OK | Success |
| 1 | UNKNOWN_COMMAND | Command id not implemented |
| 2 | BAD_LENGTH | Payload size wrong for the command |
| 3 | BAD_PARAM | Unknown parameter id / slot / scope / side |
| 4 | CLAMPED | Accepted; at least one value was clamped, quantised or capped — the response holds applied values |
| 5 | NOT_AUTHORIZED | Session requires authentication |
| 6 | BUSY | Reserved |
| 7 | UNSUPPORTED | Not available on this device (e.g. battery in the simulator, firmware update) |
| 8 | BAD_CRC | CRC mismatch |
| 9 | BAD_VERSION | Protocol version mismatch |
| 10 | STORAGE | Persistent storage write failed |
| 11 | LOCKED | Reserved |
| 12 | BAD_FRAME | Not an Infono frame |
| 13 | EMPTY_SLOT | Preset slot unused |

## 3. Commands

`f32` = IEEE-754 single. `str[N]` = N bytes, UTF-8, zero-padded.

| Id | Name | Request payload | Response body (after status) |
|---|---|---|---|
| 0x0001 | HELLO | — | `u16 protocol`, `u8 fwMajor, u8 fwMinor, u8 fwPatch`, `u32 capabilities`, `u16 paramCount`, `u8 driverCount (12)`, `u8 auth (0 none, 1 required, 2 authenticated)`, `str[32] model`, `str[16] hwRevision`, `str[20] serial`, `u16 settingsSchema` |
| 0x0002 | GET_CAPABILITIES | — | `u32 capabilities`, `u32 sampleRate`, `u32 maxSampleRate`, `u16 maxBlock`, `u8 presetSlots (8)`, `u8 maxSessions (4)`, `u16 maxPayload (1024)` |
| 0x0003 | AUTH_CHALLENGE | — | `u8[16] nonce` |
| 0x0004 | AUTH_RESPONSE | `u8[32] HMAC-SHA256(secret, nonce)` | — (OK or NOT_AUTHORIZED; the nonce is single-use) |
| 0x0010 | GET_PARAM_TABLE | `u16 start`, `u8 count` | `u16 total`, then per entry `u16 id, u16 flags, f32 min, f32 max, f32 default, f32 step` (20 B) |
| 0x0011 | GET_PARAMS | empty or `0xFF, u16 startIndex` (paged dump), **or** `u16 id …` (any number of ids) | `u16 total`, then `(u16 id, f32 value)…` up to the payload limit |
| 0x0012 | SET_PARAMS | `(u16 id, f32 value)…` (≥ 1) | `(u16 id, f32 applied)…`. **Atomic**: if any id is unknown the whole batch is rejected with BAD_PARAM and nothing changes |
| 0x0013 | RESET_PARAMS | `u8 scope` — 0 audio/preset params, 1 env effects, 2 music effects, 3 engineering, 4 factory (also clears presets) | — |
| 0x0020 | DIAL_INPUT | `u8 side (0 L, 1 R)`, `u8 kind (0 rotate, 1 press)`, `i8 detents` (rotate) | — (effects arrive as notifications) |
| 0x0030 | PRESET_SAVE | `u8 slot (0–7)`, `str[≤24] name` | — |
| 0x0031 | PRESET_RECALL | `u8 slot` | — (EMPTY_SLOT if unused) |
| 0x0032 | PRESET_LIST | — | `u8 slots`, then per slot `u8 used, str[24] name` |
| 0x0033 | PRESET_DELETE | `u8 slot` | — |
| 0x0040 | GET_BATTERY | — | `u8 level %`, `u8 charging` (UNSUPPORTED when the HAL has no gauge) |
| 0x0041 | GET_TELEMETRY | — | compact telemetry block (§5) |
| 0x0042 | SET_NOTIFY | `u8 telemetryHz (0 off, max 60)`, optional `u8 paramNotifications (default 1)` | — |
| 0x0050 | FW_INFO | — | same body as HELLO |
| 0x0051 | FW_UPDATE_BEGIN | reserved | always UNSUPPORTED until a DFU mechanism is chosen (document 09) |
| 0x0060 | SAVE_SETTINGS | — | — (forces the otherwise 1-s-debounced flash write; STORAGE on failure) |

Capability bits: 0 twelve drivers, 1 dual channel, 2 EQ10, 3 pitch, 4 pan, 5 reverb, 6 compressor, 7 gate,
8 background noise, 9 ANC, 10 ANC simulated only, 11 presets, 12 telemetry, 13 dials, 14 battery, 15 OTA,
16 auth, 17 virtual device. The simulator reports bits 0–13, 16, 17 (no battery, no OTA, ANC simulated only).

## 4. Notifications

| Id | Name | Payload |
|---|---|---|
| 0x8001 | PARAMS_CHANGED | `u8 origin (0 app — including safety-cap side effects of an app write, 1 hardware — dial input and dial actions, 2 firmware — RESET_PARAMS)`, then `(u16 id, f32 value)…` (split across frames if large). Sent to every authenticated session with parameter notifications on, except the session whose `SET_PARAMS` caused it. |
| 0x8002 | DIAL_EVENT | `u8 side`, `u8 kind (0 rotate, 1 press)`, `i8 detents` for rotate / `u8 gesture (1 single, 2 double, 0 blocked)` for press, `u8 action` (index in §6 of document 06, 10 = none), `u8 result (0 ok, 1 limited at 0/max, 2 blocked by lock)` |
| 0x8003 | TELEMETRY | compact telemetry block (§5), at the session's SET_NOTIFY rate |
| 0x8004 | BATTERY | reserved — not emitted by firmware 0.1.0 |
| 0x8005 | FAULT | reserved (`u16 code`) — not emitted by firmware 0.1.0 |

## 5. Compact telemetry block (260 bytes)

`u32 seq`, `f32 sampleRate`, `u32 flags` (bit0 emergency mute, 1 feedback protection tripped, 2 start-up ramp,
3 live mic monitoring, 4 ANC on, 5 conversation mode); for env then music channel:
`f32 inRms, outRms, gateGain, compGainReductionDb, limiterGainReductionDb, pitchRatio`; for each of 12 drivers:
`f32 peak, f32 rms, u32 clipCount, u8 flags (bit0 muted, 1 soloed, 2 audible, 3 inverted)`;
`f32 monPeakL, monPeakR, monRmsL, monRmsR, masterGrDb`; `f32 ancModelAttenDb[3]` (100 Hz, 500 Hz, 2 kHz,
**conceptual model**); `f32 ancResidualRms, bgRms, latencyMs`. Levels are linear full-scale over the last ~20 ms.

## 6. Sessions and authentication

- Up to 4 concurrent sessions (session id = transport connection index chosen by the port).
- The port opens a session with `infono_session_open(session, requires_auth)`. Unauthenticated sessions on a
  session that requires auth may only send HELLO, AUTH_CHALLENGE and AUTH_RESPONSE; everything else returns NOT_AUTHORIZED.
- Authentication: `AUTH_CHALLENGE` returns a 16-byte nonce from the HAL TRNG; the client answers with
  `HMAC-SHA256(pairingSecret, nonce)`; comparison is constant-time; nonces are single-use.
- The pairing secret (≤ 32 bytes) is set by the port (`infono_set_pairing_secret`). In the simulator it is a
  6-digit code shown on screen for remote control from a phone.
- **Hardware recommendation (unverified assumption):** rely on BLE LE Secure Connections bonding for link
  encryption and derive the per-device secret during bonding; keep HMAC session auth as defence in depth.
- Note for porting: only session 0 (the local in-process channel) is implicitly opened. A frame on any other
  never-opened session is refused with `NOT_AUTHORIZED`; ports call `infono_session_open(id, 1)` for every remote
  connection before forwarding frames.

## 7. Proposed BLE GATT mapping (requires chipset validation)

| Element | UUID (proposal, to be registered) | Properties | Content |
|---|---|---|---|
| Infono Control Service | `6E4F0001-1A2B-4C3D-9E5F-0123456789AB` | — | — |
| Command characteristic | `6E4F0002-…` | Write, Write Without Response | Command frames |
| Event characteristic | `6E4F0003-…` | Notify | Responses + notifications |

Frames larger than (ATT MTU − 3) are split; each BLE packet carries a 1-byte header
(`bit7 = first, bit6 = last, bits0–5 = fragment counter`). Request MTU ≥ 247. Telemetry should be ≤ 20 Hz over BLE
(260-byte block ≈ 5.2 kB/s at 20 Hz). Audio stays on A2DP / LE Audio; this service carries control only.

## 8. Versioning rules

- Frames carry the protocol version; a mismatch returns BAD_VERSION.
- Parameter ids are never reused. New parameters get new ids; clients discover them via HELLO.paramCount and
  GET_PARAM_TABLE and must ignore ids they do not know.
- New commands get new ids; older firmware answers UNKNOWN_COMMAND.

## 9. Parameter table

Flags: `persist` saved in flash · `preset` part of an audio preset · `eng` engineering-only · `bool`/`enum`/`int`
value kinds · `momentary` never persisted. Values outside range are clamped and quantised to `step`; non-finite
values become the default. Volume writes are additionally capped by `SAFE_MAX_*_VOLUME`.
Enumerations: `BG_TYPE` 0 white, 1 pink, 2 brown, 3 rain, 4 ocean, 5 wind, 6 forest, 7 fan · `BG_ROUTE` 0 music, 1 env ·
`XO_*_SLOPE` 0 LR2, 1 LR4 · `DIAL_SENSITIVITY` 0 low, 1 medium, 2 high · `DIAL_*_LOCK` 0 unlocked, 1 rotation, 2 press, 3 full ·
dial actions — see document 06.

<!-- PARAMETER_TABLE_START -->
<!-- GENERATED by tools/gen_manufacturer_tables.py from protocol/schemas/params.json — do not edit -->
Firmware 0.1.0, protocol v1, 198 parameters.

#### Global (ANC model, background noise, conversation)

| Id | Name | Min | Max | Default | Step | Unit | Flags |
|---|---|---|---|---|---|---|---|
| 0x0001 | ANC_ENABLE | 0 | 1 | 1 | 1 |  | persist, preset, bool |
| 0x0002 | ANC_MODEL_DEPTH | 0 | 40 | 25 | 0.5 | dB | persist, eng |
| 0x0003 | ANC_MODEL_DELAY | 0 | 200 | 30 | 1 | us | persist, eng |
| 0x0004 | ANC_MODEL_MISMATCH | 0 | 6 | 0.5 | 0.1 | dB | persist, eng |
| 0x0005 | ANC_MODEL_PASSIVE | 0 | 40 | 15 | 0.5 | dB | persist, eng |
| 0x0010 | BG_ENABLE | 0 | 1 | 0 | 1 |  | persist, preset, bool |
| 0x0011 | BG_TYPE | 0 | 7 | 1 | 1 |  | persist, preset, enum |
| 0x0012 | BG_VOLUME | 0 | 100 | 35 | 1 | % | persist, preset, int |
| 0x0013 | BG_ROUTE | 0 | 1 | 0 | 1 |  | persist, eng, enum |
| 0x0020 | CONVERSATION_MODE | 0 | 1 | 0 | 1 |  | bool, momentary |

#### Environmental channel

| Id | Name | Min | Max | Default | Step | Unit | Flags |
|---|---|---|---|---|---|---|---|
| 0x1000 | ENV_VOLUME | 0 | 100 | 60 | 1 | % | persist, preset, int |
| 0x1001 | ENV_MUTE | 0 | 1 | 0 | 1 |  | bool, momentary |
| 0x1002 | ENV_INPUT_GAIN | -24 | 24 | 0 | 0.5 | dB | persist, preset |
| 0x1010 | ENV_EQ_ENABLE | 0 | 1 | 0 | 1 |  | persist, preset, bool |
| 0x1011 | ENV_EQ_GAIN_31 | -12 | 12 | 0 | 0.5 | dB | persist, preset |
| 0x1012 | ENV_EQ_GAIN_62 | -12 | 12 | 0 | 0.5 | dB | persist, preset |
| 0x1013 | ENV_EQ_GAIN_125 | -12 | 12 | 0 | 0.5 | dB | persist, preset |
| 0x1014 | ENV_EQ_GAIN_250 | -12 | 12 | 0 | 0.5 | dB | persist, preset |
| 0x1015 | ENV_EQ_GAIN_500 | -12 | 12 | 0 | 0.5 | dB | persist, preset |
| 0x1016 | ENV_EQ_GAIN_1K | -12 | 12 | 0 | 0.5 | dB | persist, preset |
| 0x1017 | ENV_EQ_GAIN_2K | -12 | 12 | 0 | 0.5 | dB | persist, preset |
| 0x1018 | ENV_EQ_GAIN_4K | -12 | 12 | 0 | 0.5 | dB | persist, preset |
| 0x1019 | ENV_EQ_GAIN_8K | -12 | 12 | 0 | 0.5 | dB | persist, preset |
| 0x101A | ENV_EQ_GAIN_16K | -12 | 12 | 0 | 0.5 | dB | persist, preset |
| 0x1020 | ENV_PITCH_ENABLE | 0 | 1 | 0 | 1 |  | persist, preset, bool |
| 0x1021 | ENV_PITCH_SEMITONES | -12 | 12 | 0 | 1 | st | persist, preset, int |
| 0x1022 | ENV_PITCH_MODE | 0 | 1 | 1 | 1 |  | persist, preset, enum |
| 0x1030 | ENV_PAN_ENABLE | 0 | 1 | 0 | 1 |  | persist, preset, bool |
| 0x1031 | ENV_PAN_BALANCE | -100 | 100 | 0 | 1 |  | persist, preset, int |
| 0x1040 | ENV_REVERB_ENABLE | 0 | 1 | 0 | 1 |  | persist, preset, bool |
| 0x1041 | ENV_REVERB_ROOM | 0 | 100 | 40 | 1 | % | persist, preset, int |
| 0x1042 | ENV_REVERB_DECAY | 0.1 | 10 | 1.4 | 0.1 | s | persist, preset |
| 0x1043 | ENV_REVERB_MIX | 0 | 100 | 20 | 1 | % | persist, preset, int |
| 0x1050 | ENV_COMP_ENABLE | 0 | 1 | 0 | 1 |  | persist, preset, bool |
| 0x1051 | ENV_COMP_THRESHOLD | -60 | 0 | -18 | 0.5 | dB | persist, preset |
| 0x1052 | ENV_COMP_RATIO | 1 | 20 | 3 | 0.1 | x | persist, preset |
| 0x1053 | ENV_COMP_ATTACK | 0.1 | 100 | 10 | 0.1 | ms | persist, preset |
| 0x1054 | ENV_COMP_RELEASE | 10 | 1000 | 120 | 1 | ms | persist, preset |
| 0x1055 | ENV_COMP_MAKEUP | 0 | 24 | 3 | 0.5 | dB | persist, preset |
| 0x1060 | ENV_GATE_ENABLE | 0 | 1 | 0 | 1 |  | persist, preset, bool |
| 0x1061 | ENV_GATE_THRESHOLD | -80 | 0 | -50 | 0.5 | dB | persist, preset |
| 0x1062 | ENV_GATE_ATTACK | 0.1 | 50 | 2 | 0.1 | ms | persist, preset |
| 0x1063 | ENV_GATE_HOLD | 0 | 500 | 50 | 1 | ms | persist, preset |
| 0x1064 | ENV_GATE_RELEASE | 10 | 1000 | 150 | 1 | ms | persist, preset |
| 0x1070 | ENV_HPF_ENABLE | 0 | 1 | 0 | 1 |  | persist, preset, bool |
| 0x1071 | ENV_HPF_FREQ | 20 | 1000 | 80 | 1 | Hz | persist, preset |
| 0x1072 | ENV_LPF_ENABLE | 0 | 1 | 0 | 1 |  | persist, preset, bool |
| 0x1073 | ENV_LPF_FREQ | 1000 | 20000 | 18000 | 10 | Hz | persist, preset |
| 0x1080 | ENV_LIMIT_ENABLE | 0 | 1 | 1 | 1 |  | persist, eng, bool |
| 0x1081 | ENV_LIMIT_CEILING | -24 | 0 | -1 | 0.1 | dB | persist, eng |

#### Music channel

| Id | Name | Min | Max | Default | Step | Unit | Flags |
|---|---|---|---|---|---|---|---|
| 0x2000 | MUS_VOLUME | 0 | 100 | 75 | 1 | % | persist, preset, int |
| 0x2001 | MUS_MUTE | 0 | 1 | 0 | 1 |  | bool, momentary |
| 0x2002 | MUS_INPUT_GAIN | -24 | 24 | 0 | 0.5 | dB | persist, preset |
| 0x2010 | MUS_EQ_ENABLE | 0 | 1 | 0 | 1 |  | persist, preset, bool |
| 0x2011 | MUS_EQ_GAIN_31 | -12 | 12 | 0 | 0.5 | dB | persist, preset |
| 0x2012 | MUS_EQ_GAIN_62 | -12 | 12 | 0 | 0.5 | dB | persist, preset |
| 0x2013 | MUS_EQ_GAIN_125 | -12 | 12 | 0 | 0.5 | dB | persist, preset |
| 0x2014 | MUS_EQ_GAIN_250 | -12 | 12 | 0 | 0.5 | dB | persist, preset |
| 0x2015 | MUS_EQ_GAIN_500 | -12 | 12 | 0 | 0.5 | dB | persist, preset |
| 0x2016 | MUS_EQ_GAIN_1K | -12 | 12 | 0 | 0.5 | dB | persist, preset |
| 0x2017 | MUS_EQ_GAIN_2K | -12 | 12 | 0 | 0.5 | dB | persist, preset |
| 0x2018 | MUS_EQ_GAIN_4K | -12 | 12 | 0 | 0.5 | dB | persist, preset |
| 0x2019 | MUS_EQ_GAIN_8K | -12 | 12 | 0 | 0.5 | dB | persist, preset |
| 0x201A | MUS_EQ_GAIN_16K | -12 | 12 | 0 | 0.5 | dB | persist, preset |
| 0x2020 | MUS_PITCH_ENABLE | 0 | 1 | 0 | 1 |  | persist, preset, bool |
| 0x2021 | MUS_PITCH_SEMITONES | -12 | 12 | 0 | 1 | st | persist, preset, int |
| 0x2022 | MUS_PITCH_MODE | 0 | 1 | 0 | 1 |  | persist, preset, enum |
| 0x2030 | MUS_PAN_ENABLE | 0 | 1 | 0 | 1 |  | persist, preset, bool |
| 0x2031 | MUS_PAN_BALANCE | -100 | 100 | 0 | 1 |  | persist, preset, int |
| 0x2040 | MUS_REVERB_ENABLE | 0 | 1 | 0 | 1 |  | persist, preset, bool |
| 0x2041 | MUS_REVERB_ROOM | 0 | 100 | 40 | 1 | % | persist, preset, int |
| 0x2042 | MUS_REVERB_DECAY | 0.1 | 10 | 1.4 | 0.1 | s | persist, preset |
| 0x2043 | MUS_REVERB_MIX | 0 | 100 | 20 | 1 | % | persist, preset, int |
| 0x2050 | MUS_COMP_ENABLE | 0 | 1 | 0 | 1 |  | persist, preset, bool |
| 0x2051 | MUS_COMP_THRESHOLD | -60 | 0 | -18 | 0.5 | dB | persist, preset |
| 0x2052 | MUS_COMP_RATIO | 1 | 20 | 3 | 0.1 | x | persist, preset |
| 0x2053 | MUS_COMP_ATTACK | 0.1 | 100 | 10 | 0.1 | ms | persist, preset |
| 0x2054 | MUS_COMP_RELEASE | 10 | 1000 | 120 | 1 | ms | persist, preset |
| 0x2055 | MUS_COMP_MAKEUP | 0 | 24 | 3 | 0.5 | dB | persist, preset |
| 0x2060 | MUS_GATE_ENABLE | 0 | 1 | 0 | 1 |  | persist, preset, bool |
| 0x2061 | MUS_GATE_THRESHOLD | -80 | 0 | -50 | 0.5 | dB | persist, preset |
| 0x2062 | MUS_GATE_ATTACK | 0.1 | 50 | 2 | 0.1 | ms | persist, preset |
| 0x2063 | MUS_GATE_HOLD | 0 | 500 | 50 | 1 | ms | persist, preset |
| 0x2064 | MUS_GATE_RELEASE | 10 | 1000 | 150 | 1 | ms | persist, preset |
| 0x2070 | MUS_HPF_ENABLE | 0 | 1 | 0 | 1 |  | persist, preset, bool |
| 0x2071 | MUS_HPF_FREQ | 20 | 1000 | 80 | 1 | Hz | persist, preset |
| 0x2072 | MUS_LPF_ENABLE | 0 | 1 | 0 | 1 |  | persist, preset, bool |
| 0x2073 | MUS_LPF_FREQ | 1000 | 20000 | 18000 | 10 | Hz | persist, preset |
| 0x2080 | MUS_LIMIT_ENABLE | 0 | 1 | 1 | 1 |  | persist, eng, bool |
| 0x2081 | MUS_LIMIT_CEILING | -24 | 0 | -1 | 0.1 | dB | persist, eng |

#### Crossover — environmental

| Id | Name | Min | Max | Default | Step | Unit | Flags |
|---|---|---|---|---|---|---|---|
| 0x3000 | XO_ENV_LOW_FREQ | 80 | 1000 | 300 | 1 | Hz | persist, eng |
| 0x3001 | XO_ENV_HIGH_FREQ | 1000 | 12000 | 3000 | 10 | Hz | persist, eng |
| 0x3002 | XO_ENV_SLOPE | 0 | 1 | 1 | 1 |  | persist, eng, enum |
| 0x3003 | XO_ENV_PHASE_COMP | 0 | 1 | 1 | 1 |  | persist, eng, bool |

#### Crossover — music

| Id | Name | Min | Max | Default | Step | Unit | Flags |
|---|---|---|---|---|---|---|---|
| 0x3100 | XO_MUS_LOW_FREQ | 80 | 1000 | 300 | 1 | Hz | persist, eng |
| 0x3101 | XO_MUS_HIGH_FREQ | 1000 | 12000 | 3000 | 10 | Hz | persist, eng |
| 0x3102 | XO_MUS_SLOPE | 0 | 1 | 1 | 1 |  | persist, eng, enum |
| 0x3103 | XO_MUS_PHASE_COMP | 0 | 1 | 1 | 1 |  | persist, eng, bool |

#### Drivers (12 × 7 parameters)

| Id | Name | Min | Max | Default | Step | Unit | Flags |
|---|---|---|---|---|---|---|---|
| 0x4000 + 0x10·d | DRVd_GAIN | -24 | 12 | 0 | 0.1 | dB | persist, eng |
| 0x4001 + 0x10·d | DRVd_DELAY | 0 | 10000 | 0 | 1 | us | persist, eng |
| 0x4002 + 0x10·d | DRVd_POLARITY | 0 | 1 | 0 | 1 |  | persist, eng, bool |
| 0x4003 + 0x10·d | DRVd_MUTE | 0 | 1 | 0 | 1 |  | eng, bool, momentary |
| 0x4004 + 0x10·d | DRVd_SOLO | 0 | 1 | 0 | 1 |  | eng, bool, momentary |
| 0x4005 + 0x10·d | DRVd_PHASE_FREQ | 0 | 20000 | 0 | 1 | Hz | persist, eng |
| 0x4006 + 0x10·d | DRVd_LIMIT | -24 | 0 | -0.5 | 0.1 | dB | persist, eng |

`d` = driver index 0–11 (0x4000 … 0x40B6). Names: `DRV0_ENV_L_LOW` … `DRV11_MUS_R_HIGH`.

#### Safety & monitoring

| Id | Name | Min | Max | Default | Step | Unit | Flags |
|---|---|---|---|---|---|---|---|
| 0x5000 | SAFE_MAX_ENV_VOLUME | 0 | 100 | 100 | 1 | % | persist, int |
| 0x5001 | SAFE_MAX_MUS_VOLUME | 0 | 100 | 100 | 1 | % | persist, int |
| 0x5002 | SAFE_SUDDEN_SOUND | 0 | 1 | 1 | 1 |  | persist, bool |
| 0x5003 | SAFE_FEEDBACK_PROTECT | 0 | 1 | 1 | 1 |  | persist, bool |
| 0x5010 | MON_GAIN | -60 | 0 | -12 | 0.5 | dB | persist |
| 0x5011 | MON_EMERGENCY_MUTE | 0 | 1 | 0 | 1 |  | bool, momentary |
| 0x5012 | MON_LIVE_MIC | 0 | 1 | 0 | 1 |  | bool, momentary |
| 0x5013 | MON_LIMIT_CEILING | -24 | 0 | -1 | 0.1 | dB | persist, eng |

#### Physical dials

| Id | Name | Min | Max | Default | Step | Unit | Flags |
|---|---|---|---|---|---|---|---|
| 0x6000 | DIAL_SENSITIVITY | 0 | 2 | 1 | 1 |  | persist, enum |
| 0x6001 | DIAL_L_SINGLE | 0 | 10 | 0 | 1 |  | persist, enum |
| 0x6002 | DIAL_L_DOUBLE | 0 | 10 | 1 | 1 |  | persist, enum |
| 0x6003 | DIAL_L_LOCK | 0 | 3 | 0 | 1 |  | persist, enum |
| 0x6004 | DIAL_R_SINGLE | 0 | 10 | 0 | 1 |  | persist, enum |
| 0x6005 | DIAL_R_DOUBLE | 0 | 10 | 2 | 1 |  | persist, enum |
| 0x6006 | DIAL_R_LOCK | 0 | 3 | 0 | 1 |  | persist, enum |
| 0x6007 | DIAL_DOUBLE_WINDOW | 150 | 800 | 350 | 10 | ms | persist, eng |

<!-- PARAMETER_TABLE_END -->
