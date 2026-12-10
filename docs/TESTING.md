# Test report and device checklist

## Environment limits for this build

The project was written in an offline environment: the npm registry was unreachable, so **no packages could be installed** and the app
could not be launched in Expo Go, a simulator or on a device. The first run on your machine (`npm run setup`, `npm start`) is therefore
the first real launch. Please run the checklist below and report anything that misbehaves.

## What was verified

| Check | Result |
| --- | --- |
| TypeScript, strict mode, `noUnusedLocals`, whole app (`app/` + `src/`) | 0 errors — checked against stand-in type declarations for React Native / Expo libraries, so your own types are fully checked but library prop types are not. Run `npm run typecheck` after install for the full check. |
| Logic test suites (`npm test`) | 31 / 31 passing |
| Formatting | Prettier (`.prettierrc`) applied to all source |
| ESLint (`expo lint`) | Not run — requires installed packages |
| `expo-doctor` | Not run — requires installed packages |

### Automated test coverage (`tests/`)

- **Simulated hardware**: initial state (connected, 96 %, env 60 %, music 75 %, ANC on); left dial ⇒ environment, right dial ⇒ music;
  sensitivity; rotation stops at safety limits; rotation / press / full locks block only hardware input; app commands still work while
  locked; default press actions; conversation mode restore; multipoint max two sources; disconnect and injected command failures;
  firmware update success and failure; battery drain, single low-battery alert, power-off at 0 %; auto-off after idle; device persistence.
- **Store**: volume commands reach the device; hardware dial events update shared state; preset apply / dirty / save / discard / restore;
  mutes don't mark presets dirty; custom preset create / rename / duplicate / reorder / delete; built-ins undeletable; safety limits clamp
  sliders and presets; parental PIN protects limits; locked presets; factory reset blocked while locked; disconnected controls blocked;
  reconnection restores settings; "Switch preset" dial action; persistence across relaunch; factory reset; per-channel effect parameters;
  corrupt saved data recovery; command failure resync.
- **Demo DSP**: EQ response accuracy; effect chain output finite and toggles respected; pitch shift keeps length; all eight background
  sounds generate and encode to WAV. Rendering speed on a laptop CPU: full effect chain ≈ 95 ms, ambience loops 15–120 ms.

## Not yet tested (needs a device)

- Launch in Expo Go on iOS and Android; release builds via EAS.
- Visual comparison with the concept images on small (iPhone SE / 360 dp) and large (Pro Max / tablets in portrait) screens.
- Gesture feel: horizontal sliders and vertical EQ sliders inside scrolling pages, dial-tester rotation, single vs double tap.
- Safe areas and edge-to-edge on Android 15+, notch / Dynamic Island on iOS.
- Audio playback through `expo-audio` (background-noise preview, audio demo), including iOS silent switch.
- `expo-file-system` `File` API writing generated WAV files to cache.
- VoiceOver / TalkBack labels and adjustable sliders.
- Chained dialogs on iOS (menu → PIN → confirm); a short delay is built in for iOS modal presentation.

## Manual checklist

1. Home shows the headphones, "Connected", 96 %, Environment 60 %, Music 75 %, ANC On.
2. Drag and tap both sliders; tap the ear / note icons to mute; values persist after closing and reopening the app.
3. Expand Audio Effects; open each effect; switch Environment / Music / Both; change values; Home summaries update.
4. Change a value → "Unsaved changes" appears on Home and Presets → Save and Discard both work.
5. Presets: apply each built-in; Create Preset; ••• menu: rename, edit icon, duplicate, move, restore, delete (with confirmation).
6. Devices: Disconnect → Home explains controls are unavailable → Reconnect restores the same values.
7. Pair New Device: scanning animation → list → pair → success; multipoint off leaves one connected; change priority and active source.
8. Forget headphones → Home shows "No headphones paired" → pair again.
9. Dial Controls: change press actions and locks; test in the dial tester; locks block the tester but not the app sliders.
10. Hearing & Safety: set music limit to 50 % → Home slider stops at 50 %, dial tester stops at 50 %, Gym preset caps at 50 %.
11. Turn on parental controls (PIN) → leave the page, wait 5 minutes or relaunch → limits need the PIN; locked presets block editing.
12. Power: set auto-off 10 min; in the simulator pause playback (Home) and "Advance clock 10 minutes" → headphones turn off.
13. Firmware: Check → Install → progress → restart → "Update complete"; simulator "Fails" scenario shows an error.
14. Simulator: battery to 15 % shows a low-battery alert; "Lose connection" and "Reconnect"; "Fail next command" shows an error toast and
    the control snaps back.
15. Support: open each topic and each troubleshooting flow; "Share diagnostic summary" opens the share sheet.
16. General › Factory reset (two confirmations) returns everything to defaults.

## Firmware, protocol and simulator tests (added with the firmware core)

| Suite | Command | Result at time of writing |
| --- | --- | --- |
| Firmware measurement suite + host performance (native) | `npm run test:firmware` | 60 / 60 pass |
| Same measurement suite inside WebAssembly | `npm run test:protocol` (last test) and the simulator's Engineering › Self-test | pass (57 in-wasm measurements) |
| TS protocol client ↔ wasm firmware | `npm run test:protocol` | 8 / 8 pass |
| App adapter + store ↔ wasm firmware, WebView bridge, LAN relay with PIN auth | `npm run test:integration` | 11 / 11 pass |
| App ↔ firmware parameter mapping | `npm test` (`tests/firmwareMapping.test.ts`) | 7 / 7 pass |
| Existing app suites (adapter, store, DSP) | `npm test` | 13 + 14 + 4 pass |
| Browser simulator end-to-end (headless Chromium, fake mic) | `python3 simulator/web/tests/e2e.py /tmp/shots` | pass, no console errors |

Results are measured, not asserted: each firmware test compares a numerical measurement against an acceptance
window (see `firmware/build/test-results.json`). Not yet tested: the Expo app in a real React Native runtime
(no `node_modules` in the build environment), Safari / real phones, and anything that needs physical hardware.
