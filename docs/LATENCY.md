# Latency

"Zero latency" is the product goal; physically, every digital audio path adds some delay. The engineering target is
delay that nobody can perceive. This matters most for the **environmental (hear-through) channel**: outside sound
also leaks past the cushions acoustically, and if the processed copy arrives late the two combine into a hollow,
comb-filtered sound. The usual design target for that path is **≤ 1 ms from microphone to driver**. The music path is
far less sensitive (Bluetooth codec delay, outside the headphones' control, dominates it).

## What the firmware adds (measured)

From `firmware/build/infono_tests` (`firmware/diagnostics/selftest.cpp`, section 6b):

| Contribution | Measured | Notes |
| --- | --- | --- |
| Environmental path, default settings: impulse onset | **0 samples** | Filters, EQ, gate, compressor, limiters, crossover and driver stages are all causal IIR / zero-look-ahead. |
| Environmental path impulse peak | 0.02 ms | Phase of the minimum-phase crossover only. |
| Crossover group delay at 1 kHz (LR4, 300 Hz / 3 kHz) | 0.31 ms | Inherent to IIR crossovers; a linear-phase FIR crossover would cost several ms, so it is deliberately not used. |
| Pitch shift, **low-latency mode** (default on the environmental channel) | 6.5 ms | Any pitch shifter must look back at least a few cycles of the signal. Use only when the effect is wanted. |
| Pitch shift, quality mode (default on the music channel) | 25 ms | Better sound for music, where a short delay does not matter. |
| Reverb | 0 ms on the direct sound | The tail is added, the dry signal is not delayed. |
| Per-driver delay parameter | 0 by default | Engineering alignment tool, up to 10 ms. Included in telemetry `latency_ms`. |

The firmware reports its current algorithmic latency live (`latency_ms` in telemetry, shown in the simulator's
Engineering view), so a configuration that adds delay is always visible.

## What the hardware adds (must be chosen for it)

On the headphones, total mic-to-driver latency = ADC filter + input buffer + firmware + output buffer + DAC filter.

| Stage | Requirement for the environmental path |
| --- | --- |
| Processing block size | Run the environmental path in very small blocks: 1–16 samples (≤ 0.33 ms of buffering at 48 kHz). The core accepts any block size and produces bit-identical output regardless of it (tested). |
| ADC / DAC | Low-latency decimation / interpolation filters (many audio converters offer a "low-latency" filter mode with sub-millisecond group delay). Check datasheets. |
| Sample rate | Higher rates (96 kHz) halve block-buffering time for the same block size. |
| DSP | Must process the environmental path inside the per-sample/small-block interrupt budget. Music can use larger blocks. |
| Bluetooth | Does not affect the environmental path. For music, LE Audio (LC3) gives lower latency than classic A2DP codecs. |

These hardware figures are requirements to verify on a prototype; they cannot be measured in the simulator.

## Why the simulator sounds later than the headphones will

The simulator runs inside a phone or computer operating system. Microphone capture, the browser's audio
engine and Bluetooth/wired output typically add tens of milliseconds that **do not exist on the headphones**.
Use wired headphones for monitoring, and judge latency from the firmware's measured numbers above, not by ear in
the simulator.
