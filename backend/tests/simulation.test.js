import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateLiveWatts,
  deriveDeviceStatus,
  normalizeBluetoothState,
  simulateRoomThermalStep,
} from '../src/services/simulationEngine.js';
import {
  consumeEmailAuthToken,
  issueEmailAuthToken,
  signSessionToken,
  verifySessionToken,
} from '../src/services/tokenService.js';

test('calculateLiveWatts reflects brightness and ON/OFF state for lights', () => {
  const lightOn = { type: 'light', is_on: true, wattage_rating: 20, properties: { brightness: 50 } };
  const lightOff = { type: 'light', is_on: false, wattage_rating: 20, properties: { brightness: 50 } };

  assert.equal(calculateLiveWatts(lightOn), 10);
  assert.equal(calculateLiveWatts(lightOff), 0);
});

test('deriveDeviceStatus formats door lock and AC status clearly', () => {
  const doorLocked = { type: 'door', is_on: true, properties: { locked: true, isOpen: false } };
  const acCool = { type: 'ac', is_on: true, properties: { mode: 'cool', targetTemp: 22 } };

  assert.equal(deriveDeviceStatus(doorLocked), 'locked');
  assert.equal(deriveDeviceStatus(acCool), 'cool • 22°C');
});

test('simulateRoomThermalStep cools room when AC is active', () => {
  const room = { ambient_temp_c: 26.0 };
  const devices = [{ type: 'ac', is_on: true, properties: { targetTemp: 22 } }];
  const nextTemp = simulateRoomThermalStep(room, devices);

  assert.ok(nextTemp < 26.0, `Expected temp to decrease from 26.0, got ${nextTemp}`);
});

test('normalizeBluetoothState stays disconnected until a real nearby BLE device connects', () => {
  const unlinked = normalizeBluetoothState({ id: '12345678-abcd-ef01-2345-6789abcdef01', properties: {} });
  assert.equal(unlinked.connected, false);
  assert.equal(unlinked.paired, false);
  assert.equal(unlinked.hardwareDeviceName, null);

  const linked = normalizeBluetoothState({
    id: '12345678-abcd-ef01-2345-6789abcdef01',
    properties: {
      bluetooth: {
        enabled: true,
        paired: true,
        connected: true,
        hardwareDeviceId: 'ble-hw-1',
        hardwareDeviceName: 'SmartBulb-BLE',
      },
    },
  });
  assert.equal(linked.connected, true);
  assert.equal(linked.hardwareDeviceName, 'SmartBulb-BLE');
});

test('signSessionToken and email auth tokens verify and expire cleanly', () => {
  const signed = signSessionToken({ id: 'u1', email: 'test@example.com', full_name: 'Test' });
  const parsed = verifySessionToken(signed);
  assert.equal(parsed.id, 'u1');
  assert.equal(parsed.email, 'test@example.com');
  assert.equal(verifySessionToken(`${signed}tampered`), null);

  const code = issueEmailAuthToken('login', 'test@example.com', { fullName: 'Test' });
  assert.match(code, /^\d{6}$/);
  assert.equal(consumeEmailAuthToken('login', 'test@example.com', '000000'), null);
  const matched = consumeEmailAuthToken('login', 'test@example.com', code);
  assert.equal(matched.email, 'test@example.com');
  // Single-use token cannot be consumed twice
  assert.equal(consumeEmailAuthToken('login', 'test@example.com', code), null);
});
