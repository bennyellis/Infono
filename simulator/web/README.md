# Infono web simulator

Interactive simulator that runs the **real Infono firmware core** (C++ compiled to WebAssembly, `firmware/` →
`platforms/wasm/build.sh` → `firmware/infono.wasm`) inside an AudioWorklet. Works in current Chrome, Edge, Safari and Firefox on
Windows, macOS, Android and iOS (microphone needs `https://` or `localhost`).

## Run

```bash
node simulator/web/build.mjs                 # bundles src/ -> dist/ (needs esbuild; no other dependencies)
cd simulator/web/dist && python3 -m http.server 8080
# open http://localhost:8080   (phones on the LAN need https for the microphone)
```

`dist/infono-simulator.inline.html` is the same app as one self-contained file (JS + wasm inlined) for the companion app's WebView.

## Architecture

| File | Role |
| --- | --- |
| `src/worklet.ts` | AudioWorklet: input 0 = environmental (mic / scene), input 1 = music, output = stereo monitoring downmix. Hosts `WasmInfonoDevice`; ticks the firmware every 10 ms; posts raw telemetry ~30 Hz; measures processing time per 128-frame quantum. |
| `src/host.ts` | AudioContext, worklet node, protocol sessions (UI = 0, remote = 1/3, app WebView = 2), taps, localStorage persistence of firmware settings, control tick while audio is suspended. |
| `src/main.ts`, `src/ui.ts` | UI. Controls write firmware parameters **only through the Infono protocol** (`InfonoClient`); displayed values are the firmware's applied values. |
| `src/sources.ts`, `src/scenes.ts` | Microphone, file playback, tab/system audio capture, test signals, procedurally generated demo scenes (Airplane, Gym, Office, Sound sensitivity, Music production, Custom). |
| `src/render/` | Hand-written WebGL2 renderer + procedural concept model. Exterior / X-ray / Exploded / Signal-flow. Driver glow, signal paths and dial angles come from firmware telemetry and parameters. |
| `src/remote.ts` | Device side of LAN remote control: `ws://host:8787/?role=device&room=ROOM`, frames `[session][protocol frame]`, control `[0xFF, session, 1/0]`. Remote sessions require HMAC auth with the displayed 6-digit PIN. |
| `src/embed.ts` | WebView bridge: page→RN `{t:'ready'}`, `{t:'frame', b}`; RN→page `{t:'frame', b}`, `{t:'media', cmd}`, `{t:'view', view}` via `window.InfonoBridge.receive(json)` or `message` events. |
| `src/selftest-worker.ts` | Runs the firmware measurement suite on a separate wasm instance (Engineering › Automated firmware tests). |

## Test

```bash
python3 simulator/web/tests/e2e.py /tmp/infono-shots   # headless Chromium: audio, telemetry, mute, pan, dials, mic, scenes, self-test, embed bridge, screenshots
```

## Honest limits

The stereo monitoring downmix is not twelve-driver acoustics; ANC is a labelled conceptual model; host CPU figures describe this
browser, not a headphone chipset; internal component placement is conceptual. Physical Device mode never fakes a connection.

## Hosted copy

A build is published at https://bennyellis.github.io/Infono/ (branch `gh-pages`). Because it is served over
HTTPS, phone browsers allow the microphone there. Update it with `tools/publish_pages.sh`. Audio is processed
on the device that opens the page; nothing is uploaded.
