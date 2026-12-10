import type { InfonoDeviceAdapter } from './InfonoDeviceAdapter';
import { DeviceCommandError } from './types';

/**
 * Placeholder for the production Bluetooth adapter.
 *
 * Deliberately NOT implemented: the headphone chipset, firmware and control protocol
 * have not been chosen yet, so no transport, service UUIDs or message format is assumed.
 * See docs/BLUETOOTH_INTEGRATION.md for the integration plan and the checklist of
 * decisions the hardware team needs to make first.
 *
 * When implementing, keep the class signature `implements InfonoDeviceAdapter` and
 * switch the factory in src/hardware/index.ts. No UI or store code should need to change.
 */
export function createBluetoothAdapter(): InfonoDeviceAdapter {
  throw new DeviceCommandError(
    'createBluetoothAdapter',
    'The Bluetooth adapter is not available until the Infono hardware protocol is defined.',
    'unsupported',
  );
}
