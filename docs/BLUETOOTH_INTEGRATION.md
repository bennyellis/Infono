# Bluetooth & firmware integration plan

The app talks to headphones only through `InfonoDeviceAdapter` (`src/hardware/InfonoDeviceAdapter.ts`). Screens and the store never
change when the device behind it changes.

## What exists now

The control protocol is no longer hypothetical. **Infono protocol v1** is implemented in the portable firmware core
(`firmware/protocol/`, see `docs/FIRMWARE_ARCHITECTURE.md`) and in TypeScript (`protocol/ts/infono-protocol.ts`), and the app already
speaks it:

| Piece | File | Status |
| --- | --- | --- |
| Protocol client (framing, CRC-16, seq matching, HMAC auth, notifications) | `protocol/ts/infono-protocol.ts` | Implemented, tested against the real firmware |
| Parameter registry (ids, ranges, steps) | `protocol/ts/params.generated.ts` (generated from `firmware/core/params.def`) | Implemented |
| App model ⇄ firmware parameters | `src/hardware/firmwareMapping.ts` | Implemented, round-trip tested |
| Adapter over any transport | `src/hardware/FirmwareInfonoDeviceAdapter.ts` | Implemented; used by Virtual and Remote modes |
| Transports | WebView bridge (`src/virtual/bridge.ts`), WebSocket relay (`src/hardware/transports/websocketLink.ts`) | Implemented |
| BLE transport | — | **Not implemented**: needs hardware (see below) |

A physical-headphone adapter is therefore `new FirmwareInfonoDeviceAdapter({ kind: …, openLink: openBleLink })` plus a BLE
`FirmwareLink`. Everything above the transport — validation, safety rules, dial handling, settings sync, reconnection restore — is shared
with the virtual device that already runs the same firmware.

Until hardware exists, **Physical device** mode (`createPhysicalPlaceholderAdapter`) reports truthfully that nothing is paired and nothing
can be found. It never simulates a successful connection.

## Proposed BLE GATT mapping (to confirm with the chipset vendor)

One vendor service carrying protocol v1 frames unchanged:

| Item | Proposal |
| --- | --- |
| Service | `Infono Control`, 128-bit UUID to be allocated (advertised, used as scan filter) |
| Command characteristic | Write Without Response (+ Write for flow-controlled bursts); app → headphones |
| Notify characteristic | Notify; headphones → app (responses and notifications share it; responses are matched by `seq`) |
| Fragmentation | Every GATT packet starts with a 1-byte segment header: bit7 = first segment, bit6 = last segment, bits0-5 = rolling segment counter. Payload = the next `ATT_MTU − 3 − 1` bytes of the frame. The receiver concatenates until "last", then validates the frame CRC. A lost segment (counter gap) drops the frame; the sender's request times out and retries. |
| MTU | Request 247 (BLE 4.2+ DLE). Frames are ≤ 1036 bytes, i.e. ≤ 5 segments at MTU 247 or ≤ 54 at the 23-byte default. |
| Security | LE Secure Connections bonding with encrypted characteristics. The protocol's HMAC challenge stays available for transports that are not link-encrypted (relay, USB tooling). |
| Audio | Stays on A2DP / LE Audio. The control service never carries audio; microphone audio is processed on the headphones. |

`FirmwareLink.onClose` maps to GATT disconnection; the adapter's back-off reconnect and the store's "restore settings on reconnect" then
apply unchanged.

## Decisions still needed from the hardware/firmware team

| Topic | Question |
| --- | --- |
| Chipset / SDK | Which Bluetooth SoC and vendor SDK? Does the SDK allow a custom GATT service alongside its own? |
| DSP capacity | Can the selected DSP run both channels + 12 driver paths at the chosen sample rate? (Use `firmware/build/infono_tests` numbers only as a host reference.) |
| Battery | Battery is reported through `GET_BATTERY` once the HAL `battery` callback is implemented; the app already handles "unknown". |
| Multipoint | Max sources, priority model, how sources are identified — not yet part of protocol v1 (the app's source screens currently only work in Demo mode). |
| Firmware updates | DFU mechanism, image signing, resume/rollback. `FW_UPDATE_BEGIN` is reserved and answers `UNSUPPORTED` today. |
| Identity | Model name, serial format, hardware revision (reported by `HELLO`). |

## Implementation steps for the BLE transport

1. Add a BLE library suitable for Expo development builds (for example `react-native-ble-plx` with its config plugin, or the vendor's SDK
   wrapped as an Expo module). This requires a **development build** (`npx expo prebuild` / EAS) — Expo Go cannot load custom native code.
2. Add platform permissions in `app.json`: iOS `NSBluetoothAlwaysUsageDescription`; Android `BLUETOOTH_SCAN`, `BLUETOOTH_CONNECT`
   (Android 12+) and location for older versions.
3. Write `src/hardware/transports/bleLink.ts` returning a `FirmwareLink` (scan with the service-UUID filter, connect, negotiate MTU,
   subscribe to the notify characteristic, implement the segment header above, `onClose` on disconnect).
4. Return `new FirmwareInfonoDeviceAdapter({ kind: …, openLink: openBleLink, … })` for the `physical` mode in `src/hardware/index.ts`
   (the adapter's `kind` union may gain `'bluetooth'` handling for labels).
5. Run `npm run test:integration` (same adapter logic, in-process transport) and then the hardware-in-the-loop checklist in
   `docs/FEATURE_STATUS.md`.

## Behaviour the app already handles

- Reconnection: the store pushes the full desired configuration on every `connected` transition.
- Coalescing: rapid slider changes are collapsed per parameter.
- Failures: toast + resync to the adapter snapshot.
- Safety: the store clamps before sending; the firmware clamps again and applies cross-parameter rules (lowering a maximum volume pulls the
  current volume down). Firmware-side changes arrive as `PARAMS_CHANGED` and are adopted with origin `hardware`.
- Multi-interface sync: the firmware never echoes a change to the session that made it, so every notification the app receives comes
  from the dials, a firmware rule or another interface (for example the desktop simulator's own controls) and is adopted.

## Not intended

The production design should **not** stream environmental microphone audio to the phone for processing. The headphones' DSP processes both
channels; the app only sends parameters. Virtual device mode runs the firmware on the phone only because no headphones exist yet.
