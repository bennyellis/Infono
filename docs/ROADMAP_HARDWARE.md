# Hardware roadmap

The firmware core, protocol, simulator and companion app exist and are tested in software. Turning Infono into
physical headphones requires a manufacturer platform and the steps below.

1. **Select a manufacturer and chipset** that can drive twelve independent, synchronous output paths and has a
   floating-point DSP/MCU with ≈ 200 MFLOPS and ≈ 600 KB free RAM for the audio core —
   [hardware requirements](../manufacturer/documentation/07_Hardware_Requirements.md).
2. **Obtain the deliverables** (SDK, rights, schematics, specs, programming/recovery/signing tools, a programmable
   sample) — [deployment & deliverables](../manufacturer/documentation/09_Firmware_Deployment_and_OTA.md).
3. **Port the core** using [the embedded template](../platforms/embedded/README.md); implement BLE GATT per the
   [protocol specification](../manufacturer/documentation/03_Protocol_Specification.md).
4. **Connect the companion app** in Physical Device Mode — [app integration](../manufacturer/documentation/08_Companion_App_Integration.md).
5. **Validate physically** — [checklist](../manufacturer/documentation/10_Physical_Validation_Checklist.md); tune
   crossovers per [the 12-driver architecture](../manufacturer/documentation/04_Twelve_Driver_Audio_Architecture.md).
6. **Design OTA, secure boot and production flashing** with the manufacturer; release a signed production image.

Open items and caveats: [known limitations](../manufacturer/documentation/11_Known_Limitations.md).
Latest measurements: [test report](../manufacturer/documentation/12_Test_Report.md).

Generate a shareable package (no source code unless requested):

```bash
python3 tools/export_package.py                  # manufacturer-facing package
python3 tools/export_package.py --include-source # adds firmware/protocol/platform source
```
