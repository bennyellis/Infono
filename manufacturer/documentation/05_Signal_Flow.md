# 05 — Signal Flow

Colours used throughout Infono material: environmental audio = teal/green, music/device audio = blue/purple,
ANC = separate colour (conceptual only), warnings/clipping = orange/red.

## Audio

![Audio signal flow](figures/signal_flow.svg)

Both channels are processed by separate instances of every block — no state or parameter is shared, so a change
on one channel never modifies the other (tested: −240 dB cross-channel leakage, i.e. none).

Background noise (white, pink, brown, rain, ocean, wind, forest, fan — procedurally generated, no recordings) is
injected after the input gain of one selected channel (`BG_ROUTE`, default music).

ANC: on hardware, ANC acts on the acoustic leakage path and needs feed-forward/feedback microphones and
the real acoustic transfer functions. The firmware contains only a **conceptual model** (`ANC_MODEL_*`
parameters) that estimates residual attenuation for a given anti-noise path delay and gain mismatch and reports
it as telemetry. It does not process audio and is not a prediction of real ANC performance.

## Control

![Control flow](figures/control_flow.svg)

Whenever any interface (app, simulator UI, physical dial, remote phone) changes a setting:

1. The command reaches the firmware core.
2. The firmware validates it (range, quantisation, safety caps, atomic batch).
3. The audio engine applies it at the next block boundary with click-free ramps.
4. The sender receives the applied values; every other connected interface gets `PARAMS_CHANGED`.
5. Visualisations update from telemetry measured in the engine (not from UI state).

Diagram sources: `visualization/diagrams/*.mmd` (rendered with mermaid-cli).
