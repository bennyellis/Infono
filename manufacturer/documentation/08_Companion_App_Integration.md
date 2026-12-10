# 08 — Companion App Integration

## App

React Native / Expo (TypeScript) for iOS and Android. All headphone access goes through one interface,
`InfonoDeviceAdapter` (`src/hardware/InfonoDeviceAdapter.ts`); screens never talk to a transport directly.

## Device modes

| Mode | Implementation | Status |
|---|---|---|
| Physical Device | BLE adapter speaking protocol v1 (document 03) | Not possible until hardware and its BLE stack exist; the app must not pretend a connection |
| Virtual Device | The WebAssembly build of the **same firmware core**, hosted in the app (or the browser simulator), with the phone's microphone and music | Implemented by the simulator / app workstreams |
| Remote / Engineering | The app controls a desktop simulator over an authenticated local connection (HMAC pairing code) | Implemented by the simulator / app workstreams |

Because every mode speaks the same protocol, the app code path for real headphones is the one already exercised
against the virtual device.

## Client library

`protocol/ts/infono-protocol.ts` (dependency-free; browser, Node, Hermes): framing, CRC, typed decoders, HMAC
authentication, sequence-matched requests with timeouts, a local mirror of all parameter values kept current by
`PARAMS_CHANGED`, and events for telemetry and dial input. `protocol/ts/params.generated.ts` is generated from the
firmware registry, so app validation uses the same ranges as firmware (`sanitizeParam`).

## Rules for the app

1. Send changes with `SET_PARAMS`; adopt the *applied* values in the response (firmware may clamp).
2. Adopt `PARAMS_CHANGED` with origin *hardware* (dials) and *firmware* (resets).
3. On (re)connection, call `HELLO`, authenticate if required, then read all parameters (`GET_PARAMS` paging) —
   or push the app's desired configuration, as the app's store already does on every `connected` transition.
4. Coalesce slider drags (the app's command queue already does) and limit telemetry over BLE to ≤ 20 Hz.
5. Never send raw microphone audio to the phone in production; the headphones process both channels locally.

## Integration test

`tests/protocol/firmware-integration.test.ts` runs the TypeScript client against the WebAssembly firmware:
hello/sync, atomic clamped writes, cross-session synchronisation with a measured audio change, dial input with
hardware origin, HMAC authentication, telemetry, and the full firmware self-test inside WebAssembly.
