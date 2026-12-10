# 11 — Known Limitations (firmware 0.1.0)

## Cannot be validated without hardware

Physical ANC performance · actual twelve-driver acoustics · microphone directionality · embedded chipset
latency and CPU load · battery life · thermal behaviour · wireless reliability · fit and comfort ·
manufacturing feasibility.

## Simulated or conceptual

- **ANC** is a conceptual model (delay/mismatch residual estimate reported as telemetry). It does not process audio.
- **Stereo monitoring downmix** lets the simulator be heard on normal headphones; it does not reproduce twelve drivers.
- **3D model, X-ray and exploded views** are conceptual visualisations, not CAD; internal placement is illustrative.
- **Dials, battery, Bluetooth link** are simulated in the virtual device.

## Not implemented yet

- Chipset port, BLE GATT transport and fragmentation, OTA/DFU (`FW_UPDATE_BEGIN` returns UNSUPPORTED).
- `BATTERY` and `FAULT` notifications are defined but not emitted.
- Encoder debouncing (belongs in the port).
- Fixed-point DSP variant (needed only if the chosen DSP lacks a floating-point unit).
- Memory reductions for small chips (document 02).
- Host-reported audio under/overruns are accepted by the API but not yet included in telemetry.

## Algorithmic notes

- Pitch shifting uses a correlation-aligned two-grain delay-line method: ≈ 25 ms latency, measured accuracy within
  0.2 % (+12 st on 440 Hz → 878.8 Hz). Strongly polyphonic material may show mild grain artefacts.
- The reverb is a Schroeder/Moorer network; measured RT60 for a 1.0 s setting is ≈ 0.79 s (accepted window 0.6–1.5 s)
  because comb damping shortens the nominal decay.
- Compressor and gate use instantaneous peak detection (no look-ahead).

## Protocol details to address

- Ports must still open each remote session with authentication required (`infono_session_open(id, 1)`);
  since 0.1.0-r2 a frame on a never-opened session other than local session 0 is refused with `NOT_AUTHORIZED`.
- Authentication secrets are set by the port; the provisioning scheme depends on the BLE bonding design.
