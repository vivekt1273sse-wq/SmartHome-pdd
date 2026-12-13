import express from 'express';
import { requireAuth } from '../middleware/auth.js';
import { evaluateWithAiEngine } from '../services/aiBridge.js';
import {
  appendActivityLog,
  createRule,
  deleteRule,
  getHomeSnapshot,
  updateDevice,
  updateRule,
} from '../services/dataStore.js';
import { broadcastToUser } from '../services/realtimeBus.js';
import { canSendNotification, sendAiAutomationNotification } from '../services/emailService.js';

const router = express.Router();
router.use(requireAuth);

router.get('/rules', async (req, res) => {
  const { rules } = await getHomeSnapshot(req.user.id);
  res.json({ rules });
});

router.post('/rules', async (req, res) => {
  try {
    const { name, description, trigger_type, schedule_time, days_of_week, condition_json, action_json } = req.body || {};
    if (!name || !name.trim()) return res.status(400).json({ error: 'Rule name is required.' });

    const rule = await createRule(req.user.id, {
      name,
      description,
      trigger_type,
      schedule_time,
      days_of_week,
      condition_json,
      action_json,
    });
    const log = await appendActivityLog(req.user.id, {
      actor: 'user',
      action: 'Automation Rule Added',
      details: `Created "${rule.name}" (${rule.trigger_type}${rule.schedule_time ? ` @ ${rule.schedule_time}` : ''})`,
    });
    broadcastToUser(req.user.id, 'home_update', { type: 'rule_created', rule, log });
    res.status(201).json({ rule });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.patch('/rules/:id', async (req, res) => {
  try {
    const rule = await updateRule(req.user.id, req.params.id, req.body || {});
    broadcastToUser(req.user.id, 'home_update', { type: 'rule_updated', rule });
    res.json({ rule });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/rules/:id', async (req, res) => {
  try {
    await deleteRule(req.user.id, req.params.id);
    broadcastToUser(req.user.id, 'home_update', { type: 'rule_deleted', ruleId: req.params.id });
    res.json({ deleted: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

/**
 * Runs an immediate AI Automation evaluation cycle and applies returned device actions.
 */
router.post('/ai/run', async (req, res) => {
  try {
    const snapshot = await getHomeSnapshot(req.user.id);
    const simulatedTime = req.body?.simulated_time || null;
    const evaluation = await evaluateWithAiEngine({
      profile: snapshot.profile,
      rooms: snapshot.rooms,
      devices: snapshot.devices,
      rules: snapshot.rules,
      currentTime: simulatedTime,
    });

    const appliedDevices = [];
    const logs = [];

    for (const act of evaluation.actions || []) {
      try {
        const updated = await updateDevice(req.user.id, act.device_id, act.patch);
        appliedDevices.push(updated);
        const log = await appendActivityLog(req.user.id, {
          device_id: updated.id,
          room_name: act.room_name || 'Home',
          actor: act.rule_id ? 'schedule' : 'ai',
          action: `AI: ${act.device_name}`,
          details: act.reason,
        });
        logs.push(log);
        if (act.rule_id) {
          await updateRule(req.user.id, act.rule_id, { last_triggered_at: new Date().toISOString() });
        }
      } catch {
        // Skip stale device ids
      }
    }

    if (appliedDevices.length === 0) {
      const log = await appendActivityLog(req.user.id, {
        actor: 'ai',
        action: 'AI Optimization Scan Complete',
        details: `Engine (${evaluation.engine}) checked ${snapshot.devices.length} devices; all states optimal.`,
      });
      logs.push(log);
    }

    const updatedSnapshot = await getHomeSnapshot(req.user.id);

    let emailDelivery = null;
    if (
      appliedDevices.length > 0 &&
      snapshot.profile?.email_alerts_enabled &&
      canSendNotification(req.user.id, 'ai_manual', 60 * 1000)
    ) {
      emailDelivery = await sendAiAutomationNotification({
        email: snapshot.profile.email || req.user.email,
        fullName: snapshot.profile.full_name || req.user.full_name,
        actions: evaluation.actions || [],
        engine: evaluation.engine,
      });
    }

    broadcastToUser(req.user.id, 'home_update', {
      type: 'ai_cycle_complete',
      snapshot: updatedSnapshot,
      evaluation,
    });

    res.json({
      engine: evaluation.engine,
      appliedCount: appliedDevices.length,
      actions: evaluation.actions || [],
      suggestions: evaluation.suggestions || [],
      emailDelivery,
      snapshot: updatedSnapshot,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/ai/suggestions', async (req, res) => {
  try {
    const snapshot = await getHomeSnapshot(req.user.id);
    const evaluation = await evaluateWithAiEngine({
      profile: snapshot.profile,
      rooms: snapshot.rooms,
      devices: snapshot.devices,
      rules: snapshot.rules,
    });
    res.json({
      engine: evaluation.engine,
      suggestions: evaluation.suggestions || [],
      pendingActions: evaluation.actions || [],
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
