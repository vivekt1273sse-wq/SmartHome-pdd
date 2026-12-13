import express from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  appendActivityLog,
  createDevice,
  createRoom,
  deleteDevice,
  deleteRoom,
  getHomeSnapshot,
  updateDevice,
  updateProfile,
  updateRoom,
} from '../services/dataStore.js';
import { broadcastToUser, subscribeUserStream } from '../services/realtimeBus.js';
import {
  canSendNotification,
  sendSecurityAlertEmail,
  sendTestNotificationEmail,
} from '../services/emailService.js';

const router = express.Router();
router.use(requireAuth);

router.get('/snapshot', async (req, res) => {
  try {
    const snapshot = await getHomeSnapshot(req.user.id);
    res.json(snapshot);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ userId: req.user.id, ts: new Date().toISOString() })}\n\n`);
  const unsubscribe = subscribeUserStream(req.user.id, res);
  const heartbeat = setInterval(() => {
    res.write(`: heartbeat\n\n`);
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
});

// Rooms CRUD
router.get('/rooms', async (req, res) => {
  const { rooms } = await getHomeSnapshot(req.user.id);
  res.json({ rooms });
});

router.post('/rooms', async (req, res) => {
  try {
    const { name, icon, occupancy, ambient_temp_c } = req.body || {};
    if (!name || !name.trim()) return res.status(400).json({ error: 'Room name is required.' });
    const room = await createRoom(req.user.id, { name, icon, occupancy, ambient_temp_c });
    const log = await appendActivityLog(req.user.id, {
      room_name: room.name,
      actor: 'user',
      action: 'Room Created',
      details: `Added room "${room.name}"`,
    });
    broadcastToUser(req.user.id, 'home_update', { type: 'room_created', room, log });
    res.status(201).json({ room });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.patch('/rooms/:id', async (req, res) => {
  try {
    const room = await updateRoom(req.user.id, req.params.id, req.body || {});
    broadcastToUser(req.user.id, 'home_update', { type: 'room_updated', room });
    res.json({ room });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/rooms/:id', async (req, res) => {
  try {
    await deleteRoom(req.user.id, req.params.id);
    broadcastToUser(req.user.id, 'home_update', { type: 'room_deleted', roomId: req.params.id });
    res.json({ deleted: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Devices CRUD & Simulation Controls
router.get('/devices', async (req, res) => {
  const { devices } = await getHomeSnapshot(req.user.id);
  res.json({ devices });
});

router.post('/devices', async (req, res) => {
  try {
    const { room_id, name, type, is_on, wattage_rating, properties } = req.body || {};
    if (!room_id || !name || !type) {
      return res.status(400).json({ error: 'room_id, name, and type are required.' });
    }
    const device = await createDevice(req.user.id, { room_id, name, type, is_on, wattage_rating, properties });
    const snapshot = await getHomeSnapshot(req.user.id);
    const roomName = snapshot.rooms.find((r) => r.id === room_id)?.name || 'Room';
    const log = await appendActivityLog(req.user.id, {
      device_id: device.id,
      room_name: roomName,
      actor: 'user',
      action: 'Device Added',
      details: `Added ${device.name} (${device.type}) in ${roomName}`,
    });
    broadcastToUser(req.user.id, 'home_update', { type: 'device_created', device, log });
    res.status(201).json({ device });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.patch('/devices/:id', async (req, res) => {
  try {
    const device = await updateDevice(req.user.id, req.params.id, req.body || {});
    const snapshot = await getHomeSnapshot(req.user.id);
    const roomName = snapshot.rooms.find((r) => r.id === device.room_id)?.name || 'Room';
    const log = await appendActivityLog(req.user.id, {
      device_id: device.id,
      room_name: roomName,
      actor: 'user',
      action: `${device.name} Updated`,
      details: `${device.is_on ? 'ON' : 'OFF'} • ${device.status} (${device.live_watts}W)`,
    });
    broadcastToUser(req.user.id, 'home_update', { type: 'device_updated', device, log });

    if (
      device.type === 'door' &&
      (!device.properties?.locked || device.properties?.isOpen) &&
      snapshot.profile?.email_alerts_enabled &&
      canSendNotification(req.user.id, `door_${device.id}`, 2 * 60 * 1000)
    ) {
      sendSecurityAlertEmail({
        email: snapshot.profile.email || req.user.email,
        fullName: snapshot.profile.full_name || req.user.full_name,
        title: `${device.name} ${device.properties?.isOpen ? 'Opened' : 'Unlocked'}`,
        details: `${device.name} in ${roomName} changed to status "${device.status}".`,
      }).catch(() => {});
    }

    res.json({ device, log });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/devices/:id/toggle', async (req, res) => {
  try {
    const snapshot = await getHomeSnapshot(req.user.id);
    const existing = snapshot.devices.find((d) => d.id === req.params.id);
    if (!existing) return res.status(404).json({ error: 'Device not found' });

    const patch =
      existing.type === 'door'
        ? {
            is_on: true,
            properties: {
              locked: !existing.properties?.locked,
              isOpen: false,
            },
          }
        : { is_on: !existing.is_on };

    const device = await updateDevice(req.user.id, req.params.id, patch);
    const roomName = snapshot.rooms.find((r) => r.id === device.room_id)?.name || 'Room';
    const actionLabel =
      device.type === 'door'
        ? device.properties?.locked
          ? 'Door Locked'
          : 'Door Unlocked'
        : device.is_on
          ? 'Turned ON'
          : 'Turned OFF';

    const log = await appendActivityLog(req.user.id, {
      device_id: device.id,
      room_name: roomName,
      actor: 'user',
      action: `${device.name} ${actionLabel}`,
      details: `Status: ${device.status} • Load: ${device.live_watts}W${device.bluetooth?.connected ? ' • via BLE' : ''}`,
    });
    broadcastToUser(req.user.id, 'home_update', { type: 'device_updated', device, log });

    if (
      device.type === 'door' &&
      (!device.properties?.locked || device.properties?.isOpen) &&
      snapshot.profile?.email_alerts_enabled &&
      canSendNotification(req.user.id, `door_${device.id}`, 2 * 60 * 1000)
    ) {
      sendSecurityAlertEmail({
        email: snapshot.profile.email || req.user.email,
        fullName: snapshot.profile.full_name || req.user.full_name,
        title: `${device.name} ${device.properties?.isOpen ? 'Opened' : 'Unlocked'}`,
        details: `${device.name} in ${roomName} changed to status "${device.status}".`,
      }).catch(() => {});
    }

    res.json({ device, log });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Real-time nearby Web Bluetooth GATT state endpoints
router.post('/devices/:id/bluetooth', async (req, res) => {
  try {
    const snapshot = await getHomeSnapshot(req.user.id);
    const existing = snapshot.devices.find((d) => d.id === req.params.id);
    if (!existing) return res.status(404).json({ error: 'Device not found' });

    const currentBle = existing.bluetooth || {};
    const body = req.body || {};
    const wantsConnect = body.connected !== undefined ? Boolean(body.connected) : !currentBle.connected;

    const hardwareDeviceId =
      body.hardwareDeviceId !== undefined ? body.hardwareDeviceId : currentBle.hardwareDeviceId;
    const hardwareDeviceName =
      body.hardwareDeviceName !== undefined ? body.hardwareDeviceName : currentBle.hardwareDeviceName;

    if (wantsConnect && (!hardwareDeviceId || !hardwareDeviceName)) {
      return res.status(400).json({
        error: 'A real nearby Bluetooth device (Web Bluetooth GATT) must be paired to connect.',
      });
    }

    const nextBle = wantsConnect
      ? {
          enabled: true,
          paired: true,
          connected: true,
          hardwareDeviceId,
          hardwareDeviceName,
          protocol: 'Web Bluetooth GATT',
          rssi: body.rssi ?? null,
          mac: body.mac ?? null,
          lastSeenAt: new Date().toISOString(),
        }
      : {
          enabled: body.enabled !== undefined ? Boolean(body.enabled) : true,
          paired: false,
          connected: false,
          hardwareDeviceId: null,
          hardwareDeviceName: null,
          protocol: 'Web Bluetooth (Standby)',
          rssi: null,
          mac: null,
          lastSeenAt: null,
        };

    const device = await updateDevice(req.user.id, req.params.id, {
      properties: { bluetooth: nextBle },
    });

    const roomName = snapshot.rooms.find((r) => r.id === device.room_id)?.name || 'Room';
    const log = await appendActivityLog(req.user.id, {
      device_id: device.id,
      room_name: roomName,
      actor: 'user',
      action: `BLE ${device.bluetooth?.connected ? 'Connected' : 'Disconnected'}: ${device.name}`,
      details: device.bluetooth?.connected
        ? `Nearby BLE GATT connected: ${device.bluetooth.hardwareDeviceName}`
        : body.reason || 'Disconnected nearby Bluetooth device',
    });
    broadcastToUser(req.user.id, 'home_update', { type: 'bluetooth_updated', device, log });
    res.json({ device, log });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/bluetooth/sync', async (req, res) => {
  try {
    const activeIds = new Set(Array.isArray(req.body?.activeHardwareIds) ? req.body.activeHardwareIds : []);
    const snapshot = await getHomeSnapshot(req.user.id);
    const updatedDevices = [];

    for (const dev of snapshot.devices) {
      const ble = dev.bluetooth || {};
      if (ble.connected && ble.hardwareDeviceId && !activeIds.has(ble.hardwareDeviceId)) {
        const updated = await updateDevice(req.user.id, dev.id, {
          properties: {
            bluetooth: {
              ...ble,
              paired: false,
              connected: false,
              hardwareDeviceId: null,
              hardwareDeviceName: null,
              rssi: null,
              lastSeenAt: null,
            },
          },
        });
        updatedDevices.push(updated);
      } else {
        updatedDevices.push(dev);
      }
    }

    res.json({ devices: updatedDevices });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/devices/:id', async (req, res) => {
  try {
    await deleteDevice(req.user.id, req.params.id);
    broadcastToUser(req.user.id, 'home_update', { type: 'device_deleted', deviceId: req.params.id });
    res.json({ deleted: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// User Preferences
router.get('/preferences', async (req, res) => {
  const { profile } = await getHomeSnapshot(req.user.id);
  res.json({ preferences: profile });
});

router.put('/preferences', async (req, res) => {
  try {
    const profile = await updateProfile(req.user.id, req.body || {});
    const log = await appendActivityLog(req.user.id, {
      actor: 'user',
      action: 'Preferences Updated',
      details: `AI Autopilot: ${profile.ai_autopilot_enabled ? 'ON' : 'OFF'}, Eco Mode: ${profile.eco_mode ? 'ON' : 'OFF'}, Away Mode: ${profile.away_mode ? 'ON' : 'OFF'}`,
    });
    broadcastToUser(req.user.id, 'home_update', { type: 'preferences_updated', profile, log });
    if (
      req.body?.away_mode === true &&
      profile?.email_alerts_enabled &&
      canSendNotification(req.user.id, 'away_mode', 2 * 60 * 1000)
    ) {
      sendSecurityAlertEmail({
        email: profile.email || req.user.email,
        fullName: profile.full_name || req.user.full_name,
        title: 'Away Security Mode Activated',
        details: 'All non-security appliances will power down and smart doors will lock automatically.',
      }).catch(() => {});
    }
    res.json({ preferences: profile });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/activity', async (req, res) => {
  const { activityLogs } = await getHomeSnapshot(req.user.id);
  res.json({ activityLogs });
});

router.post('/notifications/test', async (req, res) => {
  try {
    const snapshot = await getHomeSnapshot(req.user.id);
    const targetEmail = String(req.body?.email || snapshot.profile?.email || req.user.email || '').trim();
    const delivery = await sendTestNotificationEmail({
      email: targetEmail,
      fullName: snapshot.profile?.full_name || req.user.full_name,
    });
    const log = await appendActivityLog(req.user.id, {
      actor: 'system',
      action: 'Resend Test Notification',
      details: delivery.sent
        ? `Delivered notification test to ${targetEmail}`
        : `Resend notice for ${targetEmail}: ${delivery.error || 'failed'}`,
    });
    broadcastToUser(req.user.id, 'home_update', { type: 'notification_test', log });
    res.json({ delivery, email: targetEmail, log });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
