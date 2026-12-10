# 04 — Twelve-Driver Audio Architecture & Digital Crossover Specification

## 1. Drivers

Each earcup holds six drivers; each channel owns three per side. The firmware computes twelve independent
output signals in this fixed, wire-stable order:

| Index | Earcup | Channel | Band | | Index | Earcup | Channel | Band |
|---|---|---|---|---|---|---|---|---|
| 0 | Left | Environmental | Low | | 6 | Left | Music | Low |
| 1 | Left | Environmental | Mid | | 7 | Left | Music | Mid |
| 2 | Left | Environmental | High | | 8 | Left | Music | High |
| 3 | Right | Environmental | Low | | 9 | Right | Music | Low |
| 4 | Right | Environmental | Mid | | 10 | Right | Music | Mid |
| 5 | Right | Environmental | High | | 11 | Right | Music | High |

![Driver layout](figures/twelve_drivers.svg)

Driver dimensions, types, enclosure/chamber design, placement and amplifier topology are **not decided**; all
values below are configurable engineering parameters, not manufacturing specifications.

## 2. Per-driver processing (implemented & tested)

After the crossover, each of the 12 signals passes through its own block (`firmware/drivers/driver_bank.hpp`):

| Stage | Parameter (per driver d) | Range | Notes |
|---|---|---|---|
| Gain | `DRVd_GAIN` | −24 … +12 dB | Linear 10 ms ramp |
| Polarity | `DRVd_POLARITY` | normal / inverted | |
| Delay | `DRVd_DELAY` | 0 … 10 000 µs | Fractional (linear interpolation), for acoustic time alignment |
| Phase | `DRVd_PHASE_FREQ` | 0 = off, 10 … 20 000 Hz | First-order allpass at that frequency |
| Mute / solo | `DRVd_MUTE`, `DRVd_SOLO` | | Solo of any driver silences all non-soloed drivers (engineering use) |
| Driver limiter | `DRVd_LIMIT` | −24 … 0 dBFS (default −0.5) | Instant-attack peak limiter, output never exceeds ceiling |
| Meters | telemetry | | Peak, RMS, decaying peak-hold, cumulative count of samples ≥ 0 dBFS *before* the limiter (would-clip indicator) |

Tests (document 12): one source at a time reaches exactly its three drivers (leakage measured at the −240 dB
floor, i.e. true digital silence); with +12 dBFS input the worst driver peak stayed at −2.2 dBFS (ceiling −0.5).

## 3. Channel processing before the crossover

Per channel: input gain → (background noise, if routed) → noise gate → HPF → LPF → 10-band EQ → pitch shift →
compressor → reverb → balance → volume × mute × conversation mode (capped by safety maxima) → channel limiter.
Ranges are in the parameter table (document 03 §9). Latency added by processing: 0 ms except pitch shifting
(≈ 25 ms when enabled — reported live as `latencyMs`) and any driver delay set.

## 4. Digital crossover specification

One three-way crossover per side per channel (four instances), `firmware/crossover/crossover.hpp`.

### Topology

```
low  = sign_L · LP(f1)^n · AP(f2)      (AP = phase-compensation allpass, optional)
mid  = sign_M · HP(f1)^n · LP(f2)^n
high = sign_H · HP(f1)^n · HP(f2)^n
```

| Slope (`XO_*_SLOPE`) | Sections | Section Q | Polarity (L, M, H) | Compensation allpass |
|---|---|---|---|---|
| 0 — LR2, 12 dB/oct | n = 1 | 0.5 | +, −, + | first-order at f2 |
| 1 — LR4, 24 dB/oct (default) | n = 2 | 0.7071 (Butterworth, cascaded) | +, +, + | second-order, Q 0.7071, at f2 |

With compensation on (`XO_*_PHASE_COMP` = 1, default) the electrical sum of the three bands is
AP(f1)·AP(f2): **flat magnitude**, frequency-dependent phase. Filters are RBJ bilinear biquads designed in double
precision and run in single precision (transposed direct form II).

### Parameters

| Parameter | Default | Range | Status |
|---|---|---|---|
| `XO_ENV_LOW_FREQ`, `XO_MUS_LOW_FREQ` (f1) | 300 Hz | 80 … 1000 Hz | Placeholder until drivers are chosen |
| `XO_ENV_HIGH_FREQ`, `XO_MUS_HIGH_FREQ` (f2) | 3000 Hz | 1000 … 12 000 Hz (forced ≥ 1.5·f1) | Placeholder until drivers are chosen |
| `XO_*_SLOPE` | LR4 | LR2 / LR4 | |
| `XO_*_PHASE_COMP` | on | on / off | |

Environmental and music crossovers are configured independently, because the two driver sets may differ.

### Measured and computed responses (48 kHz, defaults)

![LR4 crossover](figures/crossover_lr4.svg)
![LR2 crossover](figures/crossover_lr2.svg)

Curves are computed from the design equations by `tools/plot_crossover.py`; the markers on the LR4 figure are
**measured** by running the real firmware through the offline host (`infono_sim_cli`) with tones at 40 Hz – 18 kHz
and reading the music-left low/mid/high driver WAV files.

| Check | Result | Source |
|---|---|---|
| Electrical sum deviation, design, 20 Hz – 20 kHz, LR4 and LR2 | < 0.001 dB | self-test |
| Sum of three driver signals vs input, 8 tones through the full engine | 0.0003 dB max | self-test |
| Sum of three driver signals, 10 tones via `infono_sim_cli` | 0.0004 dB max | `figures/crossover_summary.json` |
| Each band at its crossover frequency | −6.02 dB | measured (LR4) |
| Band dominance: 80 Hz → low, 1 kHz → mid, 10 kHz → high | 45.9 / 36.9 / 46.9 dB over the other two bands | self-test |

These are **electrical** responses. Acoustic summation depends on driver responses, positions, chambers and
the ear — it **requires physical validation** and will need per-driver gain, delay, phase and EQ tuning on the prototype.

## 5. Monitoring downmix (simulator only)

For listening on ordinary stereo headphones the engine sums the left six drivers to the left ear and the right
six to the right (environmental drivers only when live-mic monitoring is switched on), then applies monitor
gain (default −12 dB), emergency mute, a 1 s start-up fade and a −1 dBFS master limiter. It does **not**
reproduce the acoustic experience of twelve drivers. On hardware the monitor outputs are unused.
