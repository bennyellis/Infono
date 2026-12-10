# 06 — Physical Controls Specification

Status: logic **implemented & tested** in the firmware core (`Device::dial_rotate`, `dial_press`, `tick`);
inputs are **simulated** (UI, protocol `DIAL_INPUT`) until encoders exist. The firmware executes dial actions
itself, so the dials work without the app.

## Hardware (unverified assumption)

Two rotary encoders with integrated push switch, raised knurled caps. Left earcup: ear + sound-wave icon.
Right earcup: musical-note icon. Detent count per revolution, torque and switch travel are open — choose so one
detent maps to one volume step below.

## Rotation

| Dial | Controls | Clockwise | Counter-clockwise |
|---|---|---|---|
| Left | Environmental volume (`ENV_VOLUME`) | Louder | Quieter |
| Right | Music volume (`MUS_VOLUME`) | Louder | Quieter |

- Step per detent by `DIAL_SENSITIVITY`: low **2 %**, medium **4 %** (default), high **8 %**.
- Volume is clamped to 0 … `SAFE_MAX_ENV_VOLUME` / `SAFE_MAX_MUS_VOLUME`; a clamped move reports result *limited*.
- Volume law (shared by firmware and app): 0 % = silence, otherwise gain = −50 dB × (1 − v/100); 100 % = 0 dB,
  50 % = −25 dB. Measured: 50 % → −24.9996 dB, 80 % → −10.0005 dB.
- Rotation does not change mute state.

## Presses

- A press starts a window of `DIAL_DOUBLE_WINDOW` ms (default **350**, range 150–800). A second press inside the
  window = **double press**; otherwise, when the window expires (checked by `infono_tick`), = **single press**.
- Single press default: mute/unmute that dial's channel. Double press default: left = toggle ANC, right = play/pause.

## Configurable actions (`DIAL_L_SINGLE`, `DIAL_L_DOUBLE`, `DIAL_R_SINGLE`, `DIAL_R_DOUBLE`)

| Value | Action | Effect |
|---|---|---|
| 0 | muteChannel | Toggle mute of the dial's channel |
| 1 | toggleAnc | Toggle `ANC_ENABLE` |
| 2 | playPause | HAL `media_command(0)` → AVRCP |
| 3 | nextTrack | `media_command(1)` |
| 4 | previousTrack | `media_command(2)` |
| 5 | switchPreset | Recall the next used firmware preset slot |
| 6 | conversationMode | Toggle: music −20 dB, environmental +3 dB |
| 7 | toggleNoiseGate | Both channels: all off if any on, else all on |
| 8 | toggleEq | Same rule for EQ |
| 9 | resetEffects | Reset both channels' effects (not volumes) |
| 10 | none | |

## Locks (`DIAL_L_LOCK`, `DIAL_R_LOCK`)

| Value | Rotation | Press |
|---|---|---|
| 0 unlocked | ✓ | ✓ |
| 1 rotation | blocked | ✓ |
| 2 press | ✓ | blocked |
| 3 full | blocked | blocked |

Blocked input produces a `DIAL_EVENT` with result *blocked* so the app can explain it.

## Notifications

Every dial interaction emits `DIAL_EVENT`; resulting parameter changes are sent as `PARAMS_CHANGED` with origin
*hardware* so the app adopts them.

## Requires physical validation

Detent feel, debounce timing (to be implemented in the port, not the core), accidental-press rate when wearing,
glove/hair interaction, icon legibility.
