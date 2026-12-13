import { AI_ENGINE_URL } from '../config/clients.js';

/**
 * Evaluates SmartHome state by calling the Python AI Automation microservice.
 * If the Python microservice is offline, runs a transparent local fallback so
 * simulations remain uninterrupted while reporting which engine executed.
 */
export async function evaluateWithAiEngine({ profile, rooms, devices, rules, currentTime = null }) {
  const payload = {
    profile,
    rooms,
    devices,
    rules,
    current_time: currentTime || new Date().toISOString(),
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(`${AI_ENGINE_URL}/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      return { ...data, engine: 'python-ai' };
    }
  } catch {
    // Python AI engine not reachable; fall through to deterministic fallback.
  }

  return runLocalFallbackEvaluation(payload);
}

function runLocalFallbackEvaluation({ profile, rooms, devices, rules, current_time }) {
  const now = new Date(current_time);
  const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const currentDay = dayNames[now.getDay()];
  const roomMap = Object.fromEntries(rooms.map((r) => [r.id, r]));

  const actions = [];
  const suggestions = [];
  const inactivityThreshold = Number(profile?.inactivity_light_off_mins ?? 20);
  const preferredTemp = Number(profile?.preferred_temp_c ?? 23);
  const rate = Number(profile?.electricity_rate_per_kwh ?? 7.5);
  const currency = profile?.currency_symbol || '₹';

  // 1. Intelligent inactivity & away-mode actions
  for (const dev of devices) {
    const room = roomMap[dev.room_id];
    const roomName = room?.name || 'Home';
    const inactiveMins = (now.getTime() - new Date(dev.last_active_at || now).getTime()) / 60000;

    if (profile?.away_mode && dev.type !== 'door' && dev.is_on) {
      actions.push({
        device_id: dev.id,
        device_name: dev.name,
        room_name: roomName,
        reason: 'Away Mode active — powering down non-security device',
        patch: { is_on: false },
      });
      continue;
    }

    if (profile?.away_mode && dev.type === 'door' && !dev.properties?.locked) {
      actions.push({
        device_id: dev.id,
        device_name: dev.name,
        room_name: roomName,
        reason: 'Away Mode active — securing smart door lock',
        patch: { is_on: true, properties: { locked: true, isOpen: false } },
      });
      continue;
    }

    if (dev.type === 'light' && dev.is_on && room && !room.occupancy && inactiveMins >= inactivityThreshold) {
      actions.push({
        device_id: dev.id,
        device_name: dev.name,
        room_name: roomName,
        reason: `AI detected ${roomName} unoccupied for ${Math.round(inactiveMins)}m — switching off light`,
        patch: { is_on: false },
      });
    }

    if (dev.type === 'ac' && dev.is_on) {
      const target = Number(dev.properties?.targetTemp ?? 23);
      if (profile?.eco_mode && (target < 24 || dev.properties?.mode !== 'eco')) {
        actions.push({
          device_id: dev.id,
          device_name: dev.name,
          room_name: roomName,
          reason: 'Eco Mode active — raising AC setpoint to 25°C Eco',
          patch: { properties: { targetTemp: 25, mode: 'eco' } },
        });
      } else if (Math.abs(target - preferredTemp) >= 2 && !profile?.eco_mode) {
        suggestions.push({
          id: `sug_ac_${dev.id}`,
          title: `Optimize ${dev.name} setpoint`,
          detail: `Set ${dev.name} from ${target}°C to ${Math.max(preferredTemp, 24)}°C Eco to save ~18% cooling power.`,
          estimated_monthly_savings_kwh: 28.4,
        });
      }
    }
  }

  // 2. Time & schedule rule checks
  for (const rule of rules || []) {
    if (!rule.enabled || rule.trigger_type !== 'schedule' || !rule.schedule_time) continue;
    const days = rule.days_of_week || dayNames;
    if (!days.includes(currentDay)) continue;
    if (rule.schedule_time === nowHHMM) {
      const targetRooms = rule.condition_json?.rooms || (rule.condition_json?.room ? [rule.condition_json.room] : null);
      for (const dev of devices) {
        const rName = roomMap[dev.room_id]?.name;
        if (targetRooms && !targetRooms.includes(rName)) continue;
        if (rule.action_json?.lockDoors && dev.type === 'door') {
          actions.push({
            device_id: dev.id,
            device_name: dev.name,
            room_name: rName,
            rule_id: rule.id,
            reason: `Scheduled rule "${rule.name}" at ${nowHHMM}`,
            patch: { is_on: true, properties: { locked: true, isOpen: false } },
          });
        } else if (rule.action_json?.turnOffTypes?.includes(dev.type) && dev.is_on) {
          actions.push({
            device_id: dev.id,
            device_name: dev.name,
            room_name: rName,
            rule_id: rule.id,
            reason: `Scheduled rule "${rule.name}" at ${nowHHMM}`,
            patch: { is_on: false },
          });
        }
      }
    }
  }

  if (suggestions.length === 0) {
    suggestions.push({
      id: 'sug_general_1',
      title: 'Enable Eco Cooling Schedule during Peak Hours',
      detail: 'Shifting Hall AC from 23°C to 25°C Eco between 14:00–18:00 can reduce daily kWh by ~15%.',
      estimated_monthly_savings_kwh: 24.5,
    });
  }

  return {
    engine: 'node-fallback',
    evaluated_at: now.toISOString(),
    actions,
    suggestions,
  };
}
