# Architecture

```
 Screens (app/)  ──read──▶  Zustand store (src/state)  ──commands──▶  InfonoDeviceAdapter (src/hardware)
        ▲                         │   ▲                                      │
        └──── re-render ──────────┘   └───────── events (origin: hardware) ──┘
                                  │
                                  └── AsyncStorage (app state)      Mock adapter ── AsyncStorage (simulated device)
```

## Layers

| Layer | Location | Responsibility |
| --- | --- | --- |
| UI | `app/`, `src/components`, `src/features` | Rendering and gestures only. No device logic. |
| State | `src/state` | Single source of truth. Validates and clamps input, enforces safety limits and parental locks, persists, talks to the adapter. |
| Hardware abstraction | `src/hardware/InfonoDeviceAdapter.ts` | Transport-agnostic contract between app and headphones. |
| Simulated hardware | `src/hardware/MockInfonoDeviceAdapter.ts` | Realistic device: latency, events, battery, auto-off, dial input, locks, multipoint, firmware, failures. |
| Audio parameters | `src/audio`, `src/types/audio.ts` | Parameter schema, defaults, presets, EQ curves. |
| Demo audio | `src/audio/dsp.ts`, `player.ts`, `AmbientPreviewController.tsx` | Phone-side rendering for demonstrations. Not part of the hardware path. |

## Data flow rules

1. **The store is the source of truth for what the user wants**; the adapter reports what the device has confirmed.
2. UI actions update the store immediately (optimistic) and enqueue a command. `commandQueue.ts` coalesces rapid changes per key
   (e.g. slider drags send only the latest value while a command is in flight).
3. Adapter events with `origin: 'hardware'` (dial rotation, presses, limit clamping, factory reset) are adopted into the store.
   App-originated echoes are ignored, so sliders never jitter.
4. If a command fails, the store shows a toast and resynchronises to the adapter's last confirmed state.
5. On every transition to `connected` the store pushes the complete desired configuration (safety limits first, then audio, dials, power,
   behaviour). This is how "reconnection restores the last known settings" works, and it is transport-independent.
6. Volume limits are enforced in three places: the store (sliders, presets), the adapter (dials, firmware-side), and the UI (limit marker).

## State schema (persisted, `infono.app.v1`)

```ts
{
  version: 1,
  audio: AudioSnapshot,              // volumes, mutes, ANC, per-channel effects, background noise
  presets: Preset[],                 // built-ins (editable, restorable) + custom, in user order
  activePresetId: string | null,
  dials: DialSettings,               // single/double actions, lock mode per dial, sensitivity
  safety: SafetyLimits,
  power: PowerSettings,
  behavior: HeadphoneBehavior,       // voice prompts, prompt language, indicator lights
  settings: { startupPresetId, rememberLastSettings, parental: { pin, protectSettings, lockPresets }, phonePreview }
}
```

`persistence.ts` merges saved data with defaults, so new fields can be added without migrations breaking old installs; corrupt JSON falls back
to defaults. The simulated device persists separately under `infono.mock-device.v1`.

A preset stores `volumes`, `anc`, `effects` and `backgroundNoise`. Mute states are momentary and excluded; "unsaved changes" compares
these fields against the preset (after applying current safety limits).

## Parental controls

A PIN turns parental controls on. Protected areas (`ProtectedArea`): `safety` and `reset` always; `settings` and `presets` when their
toggles are on. A correct PIN unlocks for five minutes. Enforcement lives in the store (actions refuse when locked) and the UI asks for the
PIN first through `useDialogs().requirePin()`.

> The PIN is stored in AsyncStorage in plain text. That is adequate for a demo; for production move it to `expo-secure-store` (or the
> headphones, if the firmware supports it) and add a recovery process.

## Component conventions

- Every tappable element uses `PressableScale` (press feedback + haptics) or a `Pressable` with an accessibility role and label.
- Touch targets are at least 44 pt (`HIT`).
- Colours, spacing, radii and type come only from `src/theme/tokens.ts`.
- Screens use `<Screen tab>` (brand header + tab-bar padding) or `<Screen header={<SubHeader … />}>`.
- Confirmations, prompts, pickers and the PIN pad come from `DialogProvider` — no `Alert.alert`, so styling is consistent.
- Screens never import the mock adapter. Pairing scans and the dial tester use `getDeviceAdapter()` and the optional `simulator` hooks.
