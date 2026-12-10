# Infono — mobile app

Companion app for the Infono Bluetooth headphones (in development). It runs on iOS and Android and can talk to four kinds of device
(Settings › Device Mode):

- **Virtual device** — the real Infono firmware core (C++, compiled to WebAssembly) runs on the phone inside an embedded simulator page.
  Your microphone feeds the environmental channel, demo audio feeds the music channel, and all twelve virtual driver signals are computed.
- **Remote desktop simulator** — the phone controls the firmware running in the desktop simulator through a small local relay.
- **Physical headphones** — reserved for future hardware; it says plainly that no compatible headphones exist yet.
- **Demo (no audio)** — the original scripted device (`MockInfonoDeviceAdapter`); default, no microphone or Bluetooth access.

The app never reads or changes the phone's real Bluetooth connections.

- React Native + Expo (SDK 58) + TypeScript, Expo Router
- Zustand (single shared store) with AsyncStorage persistence
- Reanimated + Gesture Handler, Lucide icons, react-native-svg
- No server, account, paid API or internet connection required

## Quick start

Requirements: Node.js 20 LTS or newer, npm, and the **Expo Go** app (SDK 58) on your phone for quick testing.

```bash
cd infono
npm run setup          # npm install, then `expo install --fix` pins every Expo package to the SDK 58 versions
npm start              # opens Expo dev tools; scan the QR code with Expo Go (Android) or the Camera app (iOS)
```

Versions in `package.json` are pinned to the Expo SDK 58 recommendations. `npm run setup` also runs `expo install --fix`, which
corrects any patch-level drift; EAS cloud builds do the same through the `eas-build-post-install` script. `.npmrc` sets
`legacy-peer-deps` so a minor peer range mismatch cannot block an install.

Web: `npm run web` runs the app in a browser (useful for demos without a phone build). Haptics and the phone-side audio
preview are not available on web.

If `npm install` reports peer-dependency conflicts, install the SDK-matched versions directly:

```bash
npm install expo@~58.0.0 zustand@^5
npx expo install react react-native expo-router expo-linking expo-constants expo-status-bar expo-splash-screen \
  expo-system-ui expo-haptics expo-audio expo-file-system react-native-safe-area-context react-native-screens \
  react-native-reanimated react-native-worklets react-native-gesture-handler react-native-svg \
  @react-native-async-storage/async-storage lucide-react-native
npx expo install -- --save-dev typescript @types/react @types/node eslint eslint-config-expo
```

### Checks

```bash
npm run typecheck      # tsc --noEmit (strict)
npm run lint           # expo lint (ESLint 9 flat config)
npm test               # logic tests: simulated hardware, store, presets, safety, persistence, DSP, firmware mapping
npm run test:protocol  # protocol client <-> WebAssembly firmware
npm run test:integration  # app adapter + store <-> real firmware; remote mode through the relay
npm run doctor         # expo-doctor dependency check
```

## Testing in Expo Go

Everything in the app runs in Expo Go — no native modules beyond the Expo SDK are used.

- Background-noise "Phone preview" and the **Audio demo** (Effect screen › "Hear a demo") generate audio on the phone and play it with
  `expo-audio`. Turn off silent mode on iOS if you hear nothing.
- **Hardware simulator**: Settings › General › Developer › Hardware simulator (development builds), or tap
  "Infono · Version 1.0.0" on the Settings page five times (any build). Use it to change battery, drop / restore the connection, turn the
  dials, simulate a second device connecting, choose firmware outcomes, add latency and force command failures.
- **Dial tester**: Settings › Dial Controls. Rotate a knob, tap once or twice. Input goes through the simulated hardware, so dial locks and
  volume limits behave as they will on real headphones.

## Device modes

### Virtual device (firmware on the phone)

The simulator page (built by the web-simulator workstream into `simulator/web/dist/infono-simulator.inline.html`, with the firmware
`.wasm` inlined) is embedded into the app:

```bash
npm run build:wasm          # firmware -> simulator/web/firmware/infono.wasm (needs clang + wasm-ld)
# build the web simulator (see simulator/web/README.md), then:
npm run embed:simulator     # -> src/virtual/simulatorHtml.generated.ts
```

The page runs in a `react-native-webview` that stays mounted (invisible) at the root layout while Virtual mode is active, so audio keeps
running between screens; "Open the virtual Infono" shows it full screen. App ⇄ page messages: `{t:'ready'}`, `{t:'frame', b:<base64>}`
(both directions), optional `{t:'media'}` / `{t:'view'}` — see `src/virtual/bridge.ts`.

- `react-native-webview` is supported in **Expo Go**, so Virtual mode works there; `getUserMedia` inside the WebView needs iOS 14.5+ and
  Android System WebView with microphone permission. The app asks for `RECORD_AUDIO` on Android before loading the page; iOS shows the
  `NSMicrophoneUsageDescription` prompt (set in `app.json`) on first use.
- Use wired headphones. Live microphone monitoring is opt-in inside the simulator; all processing stays on the phone.

### Remote desktop simulator

```bash
npm run relay               # node tools/relay/infono-relay.mjs  (ws://0.0.0.0:8787, no dependencies)
```

Open the desktop simulator, enable phone control (it joins the relay as `role=device` in a room and shows a 6-digit PIN), then on the
phone: Settings › Device Mode › Remote desktop simulator → relay address (e.g. `192.168.1.20:8787`), room, PIN → Connect.

Relay contract (for the desktop page): `ws://HOST:8787/?role=device&room=ROOM`; it receives `[0xFF, sid, 1|0]` when a phone session
opens/closes and `[sid, …frame]` for each protocol frame; it answers with `[sid, …frame]` (`sid = 0xFE` broadcasts). The device must
open firmware session `sid` with authentication required and set the PIN as the pairing secret.

The relay only forwards bytes; the PIN authenticates the phone to the firmware (HMAC-SHA256 challenge). Traffic is **not encrypted** —
use a trusted local network. Android release builds block cleartext `ws://` by default; for LAN use in a release build enable cleartext
traffic (e.g. `expo-build-properties` → `android.usesCleartextTraffic`) or serve the relay behind `wss://`. iOS asks for local-network
access (`NSLocalNetworkUsageDescription`).

### Engineering mode

Settings › General › Developer › Engineering mode. Shows firmware version, session state, live driver levels from firmware telemetry and a
protocol log; in Virtual mode it also opens the simulator's engineering view.

## Building standalone apps

Production builds use EAS Build (free tier available, an Expo account is needed for cloud builds only):

```bash
npm install -g eas-cli
eas login
eas build:configure           # first time only; links the project
eas build -p android --profile preview      # installable .apk for testers
eas build -p android --profile production   # .aab for Google Play
eas build -p ios --profile production       # .ipa for App Store / TestFlight (Apple Developer account required)
```

Local builds without EAS:

```bash
npx expo prebuild             # generates ios/ and android/
npx expo run:android --variant release      # needs Android Studio + SDK
npx expo run:ios --configuration Release    # needs macOS + Xcode
```

Bundle identifiers are `com.infono.app` on both platforms (`app.json`). Change them before publishing if Infono uses a different domain.

iOS: builds for a physical iPhone need an Apple Developer team for signing (EAS handles certificates; for `expo run:ios --device` set your
team in Xcode). Microphone (`NSMicrophoneUsageDescription`) and local-network usage strings are already in `app.json`; App Store review
expects the microphone purpose string to match what the app does.

## Project structure

```
app/                        Expo Router screens
  (tabs)/                   Home, Presets, Devices, Settings + custom tab bar
  effects/[id].tsx          Effect panels (EQ, pitch, panning, reverb, compression, noise gate, background noise)
  presets/                  Preset editor and Preset Manager
  devices/                  Pairing flow, headphone details, source details, connection priority
  settings/                 General, Dial Controls, Hearing & Safety, Power & Battery, Preferences, Firmware
  support/                  Help topics and interactive troubleshooting
  demo.tsx                  Optional phone-side audio demonstration
  dev/simulator.tsx         Developer hardware simulator
src/
  hardware/                 InfonoDeviceAdapter, Mock adapter, FirmwareInfonoDeviceAdapter (protocol v1), device modes,
                            firmware parameter mapping, transports (WebSocket relay), physical-mode placeholder
  virtual/                  Virtual device: WebView host, bridge, embedded simulator page (generated)
  state/                    Zustand store, persistence, selectors, command queue
  audio/                    Audio parameter defaults, built-in presets, EQ curves, demo DSP, WAV encoder, phone player
  components/               Reusable UI library (Slider, Toggle, Segmented, Card, Sheet, dialogs, PIN pad, tab bar, status)
  features/                 Screen-specific components
  theme/tokens.ts           Design tokens (colours, spacing, radii, type)
  types/                    Shared TypeScript schemas
assets/images/              Logo, headphone render (transparent), app icon, splash
assets/concepts/            The approved concept images
docs/                       Architecture, Bluetooth integration plan, feature status, test report
tests/                      Node test suites (no device needed)
```

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — layers, data flow, state schema, conventions
- [docs/BLUETOOTH_INTEGRATION.md](docs/BLUETOOTH_INTEGRATION.md) — how to replace the mock with real hardware
- [docs/FEATURE_STATUS.md](docs/FEATURE_STATUS.md) — functional vs simulated vs hardware-dependent features
- [docs/TESTING.md](docs/TESTING.md) — what has been tested and what still needs device testing
