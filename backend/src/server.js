import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import authRoutes from './routes/auth.js';
import homeRoutes from './routes/home.js';
import automationRoutes from './routes/automation.js';
import analyticsRoutes from './routes/analytics.js';
import {
  appendActivityLog,
  appendEnergyLogs,
  ensureDemoHomeSeeded,
  getHomeSnapshot,
  listLocalActiveUserIds,
  updateDevice,
  updateRoom,
  updateRule,
} from './services/dataStore.js';
import { evaluateWithAiEngine } from './services/aiBridge.js';
import {
  canSendNotification,
  sendAiAutomationNotification,
  sendEnergySpikeAlertEmail,
} from './services/emailService.js';
import { broadcastToUser } from './services/realtimeBus.js';
import { simulateRoomThermalStep } from './services/simulationEngine.js';

const app = express();
const PORT = Number(process.env.PORT || 4000);

app.use(cors());
app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'smarthome-backend', time: new Date().toISOString() });
});

app.use('/api/auth', authRoutes);
app.use('/api', homeRoutes);
app.use('/api', automationRoutes);
app.use('/api/analytics', analyticsRoutes);

/**
 * Software Simulation Tick (every 15 seconds):
 * - Records live energy consumption for active virtual devices
 * - Updates simulated room ambient temperatures
 * - Runs AI Autopilot if enabled for local active homes
 */
async function runSimulationTick() {
  const userIds = listLocalActiveUserIds();
  const hoursPerTick = 15 / 3600;

  for (const userId of userIds) {
    try {
      const snapshot = await getHomeSnapshot(userId);
      if (!snapshot.profile) continue;

      const roomsById = Object.fromEntries(snapshot.rooms.map((r) => [r.id, r]));
      const rate = Number(snapshot.profile.electricity_rate_per_kwh ?? 7.5);
      const energyBatch = [];

      // 1. Update ambient room temperatures
      for (const room of snapshot.rooms) {
        const roomDevices = snapshot.devices.filter((d) => d.room_id === room.id);
        const nextTemp = simulateRoomThermalStep(room, roomDevices);
        if (nextTemp !== Number(room.ambient_temp_c)) {
          await updateRoom(userId, room.id, { ambient_temp_c: nextTemp });
        }
      }

      // 2. Accumulate simulated kWh energy tick for active devices
      for (const dev of snapshot.devices) {
        if (Number(dev.live_watts) <= 0) continue;
        // Scale slightly so live charts visibly progress during real-time demos
        const kwh = Number(((Number(dev.live_watts) / 1000) * hoursPerTick * 12).toFixed(5));
        energyBatch.push({
          id: `tick_${Date.now()}_${dev.id}`,
          user_id: userId,
          device_id: dev.id,
          device_name: dev.name,
          device_type: dev.type,
          room_name: roomsById[dev.room_id]?.name || 'General',
          kwh_used: kwh,
          estimated_cost: Number((kwh * rate).toFixed(5)),
          recorded_at: new Date().toISOString(),
        });
      }
      await appendEnergyLogs(energyBatch);

      // 3. Energy spike notification (>= 1500W threshold)
      const totalLiveWatts = snapshot.devices.reduce((sum, d) => sum + Number(d.live_watts || 0), 0);
      if (
        totalLiveWatts >= 1500 &&
        snapshot.profile.email_alerts_enabled &&
        canSendNotification(userId, 'energy_spike', 15 * 60 * 1000)
      ) {
        sendEnergySpikeAlertEmail({
          email: snapshot.profile.email,
          fullName: snapshot.profile.full_name,
          liveWatts: Number(totalLiveWatts.toFixed(1)),
          thresholdWatts: 1500,
        }).catch(() => {});
      }

      // 4. Auto-pilot evaluation (only acts if rules/inactivity trigger)
      if (snapshot.profile.ai_autopilot_enabled) {
        const aiResult = await evaluateWithAiEngine({
          profile: snapshot.profile,
          rooms: snapshot.rooms,
          devices: snapshot.devices,
          rules: snapshot.rules,
        });
        for (const act of aiResult.actions || []) {
          const updated = await updateDevice(userId, act.device_id, act.patch);
          const log = await appendActivityLog(userId, {
            device_id: updated.id,
            room_name: act.room_name || 'Home',
            actor: act.rule_id ? 'schedule' : 'ai',
            action: `AI Auto: ${act.device_name}`,
            details: act.reason,
          });
          if (act.rule_id) {
            await updateRule(userId, act.rule_id, { last_triggered_at: new Date().toISOString() });
          }
          broadcastToUser(userId, 'home_update', { type: 'ai_action', device: updated, log });
        }

        if (
          (aiResult.actions || []).length > 0 &&
          snapshot.profile.email_alerts_enabled &&
          canSendNotification(userId, 'ai_autopilot', 10 * 60 * 1000)
        ) {
          sendAiAutomationNotification({
            email: snapshot.profile.email,
            fullName: snapshot.profile.full_name,
            actions: aiResult.actions,
            engine: aiResult.engine,
          }).catch(() => {});
        }
      }

      const fresh = await getHomeSnapshot(userId);
      broadcastToUser(userId, 'telemetry_tick', {
        rooms: fresh.rooms,
        devices: fresh.devices,
        ts: new Date().toISOString(),
      });
    } catch (err) {
      console.error('[SimTick Error]', err.message);
    }
  }
}

await ensureDemoHomeSeeded();

if (process.env.NODE_ENV !== 'test') {
  setInterval(runSimulationTick, 15000);
  app.listen(PORT, () => {
    console.log(`SmartHome Backend running on http://localhost:${PORT}`);
  });
}

export default app;
