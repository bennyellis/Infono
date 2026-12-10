# Infono — mobile app

Companion app for the Infono Bluetooth headphones (in development). The app is complete and runs on iOS and Android, but every
headphone function goes through a **simulated hardware layer** (`MockInfonoDeviceAdapter`), so it works without any physical device.
It never reads or changes the phone's real Bluetooth connections.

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
npm test               # logic tests: simulated hardware, store, presets, safety, persistence, DSP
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
  hardware/                 InfonoDeviceAdapter interface, MockInfonoDeviceAdapter, Bluetooth placeholder, dial logic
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
