/**
 * Software-based Virtual Smart Home Device Simulation Engine.
 * Calculates live wattage draw, updates simulated device properties,
 * models ambient room temperature changes, and generates realistic telemetry.
 */

export const DEVICE_CATALOG = {
  light: {
    label: 'Smart Light',
    defaultWattage: 12,
    defaultProperties: { brightness: 80, colorTemp: 3500 },
  },
  fan: {
    label: 'Ceiling Fan',
    defaultWattage: 65,
    defaultProperties: { speed: 3, oscillate: true },
  },
  ac: {
    label: 'Air Conditioner',
    defaultWattage: 1450,
    defaultProperties: { targetTemp: 23, mode: 'cool', fanSpeed: 'auto' },
  },
  tv: {
    label: 'Smart TV',
    defaultWattage: 120,
    defaultProperties: { volume: 28, channel: 'News HD', input: 'Stream' },
  },
  door: {
    label: 'Smart Door Lock',
    defaultWattage: 5,
    defaultProperties: { locked: true, isOpen: false, autoLock: true },
  },
};

export function normalizeDeviceProperties(type, incoming = {}) {
  const catalog = DEVICE_CATALOG[type] || DEVICE_CATALOG.light;
  return { ...catalog.defaultProperties, ...incoming };
}

/**
 * Normalizes Bluetooth Low Energy metadata for each home device.
 * Connections are strictly restricted to real-time nearby physical BLE devices
 * paired and connected via the browser's Web Bluetooth GATT API.
 */
export function normalizeBluetoothState(device) {
  const existing = device.properties?.bluetooth || {};
  const hasRealHardware = Boolean(existing.hardwareDeviceId && existing.hardwareDeviceName);
  const enabled = existing.enabled !== undefined ? Boolean(existing.enabled) : true;
  const paired = hasRealHardware && Boolean(existing.paired);
  const connected = enabled && paired && Boolean(existing.connected);

  return {
    enabled,
    paired,
    connected,
    rssi: connected && existing.rssi !== undefined ? existing.rssi : null,
    mac: existing.mac || null,
    protocol: connected ? existing.protocol || 'Web Bluetooth GATT' : 'Web Bluetooth (Standby)',
    hardwareDeviceId: hasRealHardware ? existing.hardwareDeviceId : null,
    hardwareDeviceName: hasRealHardware ? existing.hardwareDeviceName : null,
    lastSeenAt: connected ? existing.lastSeenAt || new Date().toISOString() : null,
  };
}

/**
 * Calculates instantaneous power consumption in Watts based on device state & settings.
 */
export function calculateLiveWatts(device) {
  const rating = Number(device.wattage_rating || DEVICE_CATALOG[device.type]?.defaultWattage || 15);
  const props = device.properties || {};

  if (device.type === 'door') {
    // Smart door locks draw low standby power plus momentary motor power when unlocked/open.
    return device.is_on || !props.locked ? 4.5 : 1.5;
  }

  if (!device.is_on) {
    // Minimal vampire standby draw for AC/TV, 0 for lights/fans.
    return device.type === 'ac' || device.type === 'tv' ? 1.5 : 0;
  }

  switch (device.type) {
    case 'light': {
      const brightness = Math.max(10, Math.min(100, Number(props.brightness ?? 80)));
      return Number((rating * (brightness / 100)).toFixed(2));
    }
    case 'fan': {
      const speed = Math.max(1, Math.min(5, Number(props.speed ?? 3)));
      return Number((rating * (0.3 + 0.14 * speed)).toFixed(2));
    }
    case 'ac': {
      const target = Number(props.targetTemp ?? 23);
      const modeFactor = props.mode === 'eco' ? 0.65 : props.mode === 'fan' ? 0.15 : 1.0;
      // Lower target temperatures require higher compressor duty cycle.
      const tempFactor = Math.max(0.55, Math.min(1.2, 1 + (24 - target) * 0.06));
      return Number((rating * modeFactor * tempFactor).toFixed(2));
    }
    case 'tv': {
      const vol = Number(props.volume ?? 28);
      return Number((rating * (0.75 + (vol / 100) * 0.25)).toFixed(2));
    }
    default:
      return rating;
  }
}

export function deriveDeviceStatus(device) {
  const props = device.properties || {};
  if (device.type === 'door') {
    if (props.isOpen) return 'open';
    return props.locked ? 'locked' : 'unlocked';
  }
  if (!device.is_on) return 'off';
  switch (device.type) {
    case 'light':
      return `${props.brightness ?? 80}% brightness`;
    case 'fan':
      return `speed ${props.speed ?? 3}/5`;
    case 'ac':
      return `${props.mode ?? 'cool'} • ${props.targetTemp ?? 23}°C`;
    case 'tv':
      return `${props.input ?? 'Stream'} • Vol ${props.volume ?? 28}`;
    default:
      return 'active';
  }
}

/**
 * Advances room ambient temperature slightly based on active ACs/fans.
 */
export function simulateRoomThermalStep(room, roomDevices) {
  const activeAc = roomDevices.find((d) => d.type === 'ac' && d.is_on);
  const activeFan = roomDevices.find((d) => d.type === 'fan' && d.is_on);
  let temp = Number(room.ambient_temp_c ?? 24.5);

  if (activeAc) {
    const target = Number(activeAc.properties?.targetTemp ?? 23);
    temp += (target - temp) * 0.12;
  } else if (activeFan) {
    // Fans give mild circulation drift toward 25°C
    temp += (25.0 - temp) * 0.04;
  } else {
    // Drift gently toward typical indoor ambient 27.5°C
    temp += (27.5 - temp) * 0.02;
  }
  return Number(temp.toFixed(1));
}

/**
 * Generates realistic 30 days of hourly/daily energy records for immediate analytics visualization.
 */
export function generateHistoricalEnergyLogs({ userId, devices, roomsById, ratePerKwh = 7.5 }) {
  const logs = [];
  const now = new Date();

  for (let daysAgo = 29; daysAgo >= 0; daysAgo--) {
    const dayDate = new Date(now);
    dayDate.setDate(now.getDate() - daysAgo);

    // 4 representative time blocks per day (Night, Morning, Afternoon, Evening)
    const slots = [
      { hour: 2, factor: 0.35 },
      { hour: 9, factor: 0.7 },
      { hour: 15, factor: 1.1 },
      { hour: 21, factor: 1.25 },
    ];

    for (const slot of slots) {
      const slotDate = new Date(dayDate);
      slotDate.setHours(slot.hour, 0, 0, 0);
      if (slotDate > now) continue;

      for (const dev of devices) {
        const roomName = roomsById[dev.room_id]?.name || 'General';
        const baseDuty =
          dev.type === 'ac'
            ? slot.hour >= 14 ? 0.55 : 0.25
            : dev.type === 'light'
              ? slot.hour >= 18 || slot.hour < 6 ? 0.65 : 0.15
              : dev.type === 'tv'
                ? slot.hour >= 19 ? 0.75 : 0.2
                : dev.type === 'fan'
                  ? 0.5
                  : 0.9;

        const rating = Number(dev.wattage_rating || 15);
        const jitter = 0.82 + ((daysAgo * 7 + slot.hour + dev.name.length) % 35) / 100;
        const hoursInSlot = 6;
        const kwh = Number(((rating / 1000) * hoursInSlot * baseDuty * slot.factor * jitter).toFixed(4));
        const cost = Number((kwh * ratePerKwh).toFixed(4));

        logs.push({
          id: `hist_${daysAgo}_${slot.hour}_${dev.id}`,
          user_id: userId,
          device_id: dev.id,
          device_name: dev.name,
          device_type: dev.type,
          room_name: roomName,
          kwh_used: kwh,
          estimated_cost: cost,
          recorded_at: slotDate.toISOString(),
        });
      }
    }
  }
  return logs;
}
