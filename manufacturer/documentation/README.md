# Infono — Manufacturer Engineering Documentation

Firmware core 0.1.0 · control protocol v1 · prepared for prospective hardware manufacturers.

Infono is being developed software-first. The firmware that will run on the headphones already exists as a
portable C/C++ core and is exercised by an interactive simulator and an automated measurement suite. This
package describes that software, the hardware it needs, and what can only be validated on a physical prototype.

| # | Document | Contents |
|---|---|---|
| 01 | [Product Overview](01_Product_Overview.md) | What Infono is, responsibilities split, status classification |
| 02 | [Firmware Architecture](02_Firmware_Architecture.md) | Core, HAL, threading, memory, porting |
| 03 | [Protocol Specification](03_Protocol_Specification.md) | Frames, commands, notifications, parameters, BLE mapping, auth |
| 04 | [Twelve-Driver Audio Architecture](04_Twelve_Driver_Audio_Architecture.md) | Drivers, digital crossover specification |
| 05 | [Signal Flow](05_Signal_Flow.md) | Audio and control flow diagrams |
| 06 | [Physical Controls](06_Physical_Controls.md) | Dial behaviour specification |
| 07 | [Hardware Requirements](07_Hardware_Requirements.md) | Outputs, mics, compute and memory budget, peripherals |
| 08 | [Companion App Integration](08_Companion_App_Integration.md) | How the app talks to firmware |
| 09 | [Firmware Deployment & OTA](09_Firmware_Deployment_and_OTA.md) | Manufacturer deliverables, bring-up process |
| 10 | [Physical Validation Checklist](10_Physical_Validation_Checklist.md) | What must be proven on a prototype |
| 11 | [Known Limitations](11_Known_Limitations.md) | What is not done or cannot be known yet |
| 12 | [Test Report](12_Test_Report.md) | Generated from the latest automated run |

## Status vocabulary used throughout

| Label | Meaning |
|---|---|
| **Implemented & tested** | Code exists in the firmware core and is covered by numerical tests that pass. |
| **Simulated hardware behaviour** | Behaviour of a hardware element imitated in software (e.g. dials driven from a UI, an ANC model). |
| **Conceptual physical design** | Industrial/internal design shown for communication only; not dimensioned, not validated. |
| **Unverified hardware assumption** | A requirement or estimate we believe is right but that depends on a chipset or prototype. |
| **Requires physical validation** | Can only be confirmed by measurement on real hardware. |

Infono makes no claims of hearing protection, medical benefit or acoustic performance. Safety-related
features described here (limiters, volume caps, sudden-sound protection) are signal-processing functions whose
acoustic effect has not been measured.
