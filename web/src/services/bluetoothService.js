/**
 * Real-time Web Bluetooth GATT Manager.
 * Connects strictly to physical nearby Bluetooth Low Energy devices discovered
 * via the browser's navigator.bluetooth.requestDevice() and gatt.connect().
 */

const liveGattConnections = new Map(); // homeDeviceId -> BluetoothDevice

export function isWebBluetoothSupported() {
  return typeof navigator !== 'undefined' && Boolean(navigator.bluetooth && navigator.bluetooth.requestDevice);
}

export function getActiveHardwareIds() {
  const active = [];
  for (const [homeDeviceId, bleDevice] of liveGattConnections.entries()) {
    if (bleDevice?.gatt?.connected) {
      active.push(bleDevice.id);
    } else {
      liveGattConnections.delete(homeDeviceId);
    }
  }
  return active;
}

export function isHomeDevicePhysicallyConnected(homeDeviceId) {
  const bleDevice = liveGattConnections.get(homeDeviceId);
  return Boolean(bleDevice?.gatt?.connected);
}

/**
 * Prompts the browser's native Bluetooth chooser for real nearby BLE devices,
 * opens a live GATT connection, and invokes onDisconnected if the device leaves range.
 */
export async function connectNearbyBluetoothDevice(homeDeviceId, onDisconnected) {
  if (!isWebBluetoothSupported()) {
    return {
      ok: false,
      reason: 'Web Bluetooth is not supported in this browser. Open SmartHome in Chrome or Edge on localhost/HTTPS.',
    };
  }

  try {
    const availability = await navigator.bluetooth.getAvailability?.();
    if (availability === false) {
      return {
        ok: false,
        reason: 'Bluetooth adapter is turned off or unavailable on this computer.',
      };
    }

    const bleDevice = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: ['battery_service', 'device_information', 'generic_access'],
    });

    if (!bleDevice.gatt) {
      return {
        ok: false,
        reason: `"${bleDevice.name || 'Selected device'}" does not expose a GATT server for BLE connection.`,
      };
    }

    await bleDevice.gatt.connect();

    // Clean up any previous GATT connection bound to this home device
    const previous = liveGattConnections.get(homeDeviceId);
    if (previous && previous !== bleDevice && previous.gatt?.connected) {
      previous.gatt.disconnect();
    }

    const handleDisconnect = () => {
      liveGattConnections.delete(homeDeviceId);
      bleDevice.removeEventListener('gattserverdisconnected', handleDisconnect);
      onDisconnected?.(homeDeviceId, bleDevice);
    };

    bleDevice.addEventListener('gattserverdisconnected', handleDisconnect);
    liveGattConnections.set(homeDeviceId, bleDevice);

    return {
      ok: true,
      hardwareDeviceId: bleDevice.id,
      hardwareDeviceName: bleDevice.name || `Nearby BLE (${bleDevice.id.slice(0, 8)})`,
    };
  } catch (err) {
    return {
      ok: false,
      reason: err?.message || 'Nearby Bluetooth connection cancelled or failed.',
    };
  }
}

export function disconnectNearbyBluetoothDevice(homeDeviceId) {
  const bleDevice = liveGattConnections.get(homeDeviceId);
  if (bleDevice) {
    if (bleDevice.gatt?.connected) {
      bleDevice.gatt.disconnect();
    }
    liveGattConnections.delete(homeDeviceId);
  }
}
