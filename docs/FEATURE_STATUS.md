# Feature status

**Functional** — works for real in the app today, independent of hardware.
**Simulated** — fully interactive and realistic, but the "device" side is the mock adapter.
**Hardware-dependent** — needs real headphones, firmware or a decision listed in BLUETOOTH_INTEGRATION.md.

The app now has four device modes (Settings › Device Mode). "Simulated" below refers to **Demo** mode (the scripted mock adapter).
In **Virtual** and **Remote** modes the same controls drive the real Infono firmware core (see the table at the end).

| Area | Feature | Status | Notes |
| --- | --- | --- | --- |
| App | Navigation, tabs, support, safe areas, animations, accessibility labels | Functional | |
| App | Persistence of every setting, preset, device name and lock | Functional | AsyncStorage |
| App | Shared state across all pages | Functional | Zustand |
| Home | Environment / music volume sliders, mute, limits | Simulated | Values go to mock adapter |
| Home | ANC toggle, play / pause / skip | Simulated | Playback state lives on the mock device; does not control the phone's media player |
| Home | Unsaved-changes save / discard | Functional | |
| Effects | EQ (10-band, curves, live graph), pitch, panning, reverb, compression, noise gate | Simulated | Parameters only; ranges are provisional |
| Effects | Per-channel parameters + "Both" editing | Functional | |
| Effects | Background noise selection, volume, play/stop | Simulated | Sent to headphones (mock) |
| Effects | Background noise phone preview (8 sounds) | Functional | Generated on the phone, no recordings or licences needed |
| Effects | Audio demo (EQ, pitch, pan, reverb, compression, gate) | Functional (approximation) | Phone-side DSP on a generated loop; not the final DSP sound |
| Presets | 9 built-ins, create from current, edit, rename, icon, duplicate, delete, reorder, restore | Functional | |
| Devices | Connect / disconnect / rename / forget headphones | Simulated | |
| Devices | Pairing flow (scan animation, discovery, success) | Simulated | Never touches the phone's Bluetooth |
| Devices | Paired sources, multipoint (max 2), priority, active source, rename, remove | Simulated | |
| Settings | Language preference | Functional / Hardware-dependent | Saved and sent as voice-prompt language; app UI is English-only |
| Settings | Dial actions, locks, sensitivity, defaults, dial tester | Simulated | Rotation mapping fixed by design |
| Settings | Volume limits, sudden sound protection | Simulated | Limits really constrain all app and dial controls; no acoustic measurement |
| Settings | Parental PIN, PIN-protected settings, locked presets | Functional | PIN stored locally (see ARCHITECTURE.md) |
| Settings | Auto power-off, battery optimisation, charging limit, low-battery alerts | Simulated | Mock battery drains/charges over time |
| Settings | Voice prompts, indicator lights, startup preset, remember last settings | Functional (app) / Simulated (device) | |
| Settings | Firmware check, download, install, completion | Simulated | No firmware is downloaded |
| Settings | Restore defaults, factory reset (with confirmations) | Functional | Resets app data and the simulated device |
| Support | Help topics, troubleshooting flows, diagnostic summary share | Functional | No support contact invented |
| Dev | Hardware simulator (battery, link loss, dials, multipoint, firmware, latency, failures) | Functional | |
| Hardware | Real Bluetooth control, DSP processing, OTA firmware, real battery / dial input | Hardware-dependent | `BluetoothInfonoDeviceAdapter` placeholder |
| Hardware | Model name, serial format, LED behaviour, prompt languages, warranty | Hardware-dependent | Shown as "to be confirmed" / "proposed" |

## Device modes (firmware integration)

| Mode | What runs | Status | Notes |
| --- | --- | --- | --- |
| Demo (no audio) | `MockInfonoDeviceAdapter` | Functional | Original behaviour; the only mode with simulated battery, multipoint sources and firmware-update flows. Default. |
| Virtual device | Real firmware (WebAssembly) in an embedded simulator page (`react-native-webview`) on the phone | Implemented — device runtime not verified here | Mic → environmental channel, demo audio → music channel, 12 driver signals. Needs the simulator page embedded (`npm run embed:simulator`). |
| Remote desktop simulator | Real firmware in the desktop simulator, reached via `tools/relay/infono-relay.mjs` | Implemented; relay + auth tested end-to-end in Node | PIN-authenticated (HMAC-SHA256 in firmware). Local network only, not encrypted. |
| Physical headphones | `createPhysicalPlaceholderAdapter` | Hardware-dependent | Reports that no compatible hardware exists. Never simulates a connection. |
| Engineering mode | Settings › General › Developer | Implemented | Firmware identity, live driver telemetry, protocol log; opens the simulator's engineering view in Virtual mode. |

### Firmware-backed modes (Virtual / Remote)

| Feature | Status | Notes |
| --- | --- | --- |
| Volumes, mutes, ANC flag, all effects, background noise, presets, conversation mode | Functional | Written to firmware parameters and validated there; real audio changes (integration-tested). |
| Dial tester | Functional | Goes through the firmware's dial handling (detents, locks, single/double press window). |
| Safety limits | Functional | Enforced by the firmware too; clamped values are adopted by the app. |
| Changes from other interfaces | Functional | Desktop UI / dials changes are adopted live. |
| Battery | Not available | Shown as "N/A" — the simulator has no battery and never invents a level. |
| Audio sources / multipoint | Not available | Not part of protocol v1; commands report "unsupported". |
| Firmware update | Not available | OTA needs physical hardware; the firmware screen explains this. |
| Power / LED / voice-prompt settings | App-side only | Stored by the adapter; no firmware representation yet. |
| ANC | Flag only | The firmware's ANC model is conceptual; no physical cancellation can be demonstrated. |
