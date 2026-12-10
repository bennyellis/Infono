# Bluetooth & firmware integration plan

The app talks to headphones only through `InfonoDeviceAdapter` (`src/hardware/InfonoDeviceAdapter.ts`). Shipping real hardware support
means writing one class that implements it and changing the factory in `src/hardware/index.ts`. Screens and the store should not change.

No protocol is assumed here. The decisions below belong to the hardware/firmware team.

## Decisions needed before implementation

| Topic | Question |
| --- | --- |
| Chipset / SDK | Which Bluetooth SoC and vendor SDK? Does it ship a mobile control library? |
| Control transport | BLE GATT custom service, vendor protocol over SPP/iAP2, or a vendor SDK? (Audio stays on A2DP/LE Audio; control is separate.) |
| Message format | Binary TLV, protobuf, JSON? Versioning? Max payload (MTU)? |
| Acknowledgement | Does every write get an ack? Timeouts and retries? |
| Notifications | Which state changes does the firmware push (battery, dial input, link changes)? |
| Dial actions | Does firmware execute press actions itself (recommended, works without the app) and report the new state? |
| DSP limits | Real ranges/resolution for EQ, pitch, reverb, compressor and gate; per-channel support; CPU limits on simultaneous effects. |
| Presets | Stored on the headphones, in the app, or both? How many slots? |
| Multipoint | Max sources, priority model, how sources are identified. |
| Firmware updates | DFU mechanism (vendor OTA, BLE DFU, USB), image signing, resume/rollback behaviour. |
| Security | Pairing/bonding requirements, encrypted characteristics, where the parental PIN lives. |
| Identity | Model name, serial format, hardware revision reporting. |

## Implementation steps

1. Add a BLE library suitable for Expo development builds (for example `react-native-ble-plx` with its config plugin, or the vendor's SDK
   wrapped as an Expo module). This requires a **development build** (`npx expo prebuild` / EAS) — Expo Go cannot load custom native code.
2. Add platform permissions in `app.json`: iOS `NSBluetoothAlwaysUsageDescription`; Android `BLUETOOTH_SCAN`, `BLUETOOTH_CONNECT`
   (Android 12+) and location for older versions.
3. Create `BluetoothInfonoDeviceAdapter implements InfonoDeviceAdapter` in `src/hardware/`:
   - Keep a local `DeviceSnapshot` cache; `getSnapshot()` returns it.
   - Map every command to protocol messages; reject with `DeviceCommandError` (`notConnected`, `timeout`, `rejected`, `unsupported`).
   - Translate firmware notifications into the existing `DeviceEvent`s. Use `origin: 'hardware'` for changes the user made on the
     headphones (dials, buttons) so the store adopts them.
   - Implement `scanForHeadphones` with a service-UUID filter; `pairHeadphones` should bond and then `connect`.
   - Emit `firmware` events with progress during DFU.
   - Leave `simulator` undefined.
4. Switch `getDeviceAdapter()` in `src/hardware/index.ts`, ideally behind a setting or build flag so sales demos can keep using the mock.
5. Run the existing test suites against the mock, then write hardware-in-the-loop tests for the same scenarios.

## Behaviour the store already handles

- Reconnection: pushes the full desired configuration on every `connected` transition.
- Coalescing: rapid slider changes are collapsed per parameter.
- Failures: toast + resync to the adapter snapshot.
- Safety: the store clamps before sending; firmware should clamp again (defence in depth). If the firmware clamps, emit an `audio`
  event with `origin: 'hardware'`.

## Not intended

The production design should **not** stream environmental microphone audio to the phone for processing. The headphones' DSP processes both
channels; the app only sends parameters. The phone-side DSP in `src/audio/dsp.ts` exists only for demonstrations.
