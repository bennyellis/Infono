# 10 — Physical Validation Checklist

Everything below works in software today; none of it has been validated acoustically or on hardware. Pass
criteria marked **TBD** are to be set by Infono's acoustic engineer with the manufacturer.

| # | Feature | Validate on prototype by | Pass criteria |
|---|---|---|---|
| 1 | 12 independent driver paths | Drive each driver alone (`DRVd_SOLO`, test tone); probe amp output and measure acoustic output per driver | Only the selected driver active; crosstalk TBD |
| 2 | Driver identification / wiring | Per-driver sweep; confirm slot ↔ physical driver ↔ polarity | 12/12 correct |
| 3 | Crossover acoustic summation | Ear-simulator (IEC 60318-4 / HATS) sweep per channel; tune `XO_*`, `DRVd_GAIN/DELAY/PHASE` | Target response TBD |
| 4 | Environmental channel pass-through | Reference sound field vs ear-simulator response, mic → driver latency | Latency TBD (budget: < 10 ms suggested, unverified) |
| 5 | Channel independence | Music only vs environmental only; cross-leakage acoustically | TBD |
| 6 | Volume law and safety caps | SPL at ear simulator vs volume %, dials and app; caps honoured | Max SPL TBD; must comply with applicable regulations in target markets |
| 7 | Limiters / sudden-sound protection | Impulsive sources (clap, slam) into the mics | Peak SPL limit TBD |
| 8 | Feedback (howl) | Max environmental gain with cups on/off the head, on a table, cupped hands | No sustained oscillation (criteria TBD) |
| 9 | ANC | Standard ANC attenuation measurement on HATS, 20 Hz–2 kHz | TBD — the simulator's ANC model gives no prediction |
| 10 | Effects (EQ, pitch, comp, gate, reverb, pan) | Listening panel + measurement through ear simulator | TBD |
| 11 | Latency end to end | Mic-to-ear and Bluetooth-to-ear | TBD |
| 12 | Dials | Detent/step mapping, single vs double press reliability (n ≥ 200 presses), locks, worn on head | False-trigger rate TBD |
| 13 | Bluetooth | Range, multipoint, reconnection, coexistence of A2DP + control GATT, telemetry at 20 Hz | TBD |
| 14 | Companion app | Physical Device Mode against prototype: every screen and setting round-trips | 100 % functional |
| 15 | Settings persistence | Power-cycle, brown-out during flash write | No corruption; CRC fallback works |
| 16 | Battery | Life at defined use profiles (ANC on/off, both channels active) | TBD |
| 17 | Charging | USB-C charging, thermal during charge | TBD |
| 18 | Thermal | Surface temperature under maximum DSP + amp load | Limits TBD / regulatory |
| 19 | CPU / memory headroom | Measure DSP load with all effects + BLE + ANC on the chipset | ≥ 30 % headroom suggested |
| 20 | Fit and comfort | Wear trials, clamping force, weight | TBD |
| 21 | Firmware update and recovery | OTA, interrupted OTA, rollback, factory recovery | No bricking |
| 22 | Manufacturing | Flashing station, signed-image enforcement, end-of-line tests | TBD |
| 23 | Regulatory | RF, EMC, battery transport, safety, acoustic exposure | Market-specific |
