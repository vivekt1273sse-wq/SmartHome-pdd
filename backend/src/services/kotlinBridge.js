import { KOTLIN_SERVICE_URL } from '../config/clients.js';

/**
 * Calls the Kotlin/Ktor SmartHome efficiency & INR forecast service.
 * Falls back cleanly if the JVM service is not running locally.
 */
export async function analyzeWithKotlinService({ profile, rooms, devices }) {
  const payload = {
    profile: {
      electricity_rate_per_kwh: Number(profile?.electricity_rate_per_kwh ?? 7.5),
      currency_symbol: profile?.currency_symbol || '₹',
      eco_mode: Boolean(profile?.eco_mode),
      away_mode: Boolean(profile?.away_mode),
    },
    rooms: rooms.map((r) => ({
      id: r.id,
      name: r.name,
      occupancy: Boolean(r.occupancy),
      ambient_temp_c: Number(r.ambient_temp_c ?? 24.0),
    })),
    devices: devices.map((d) => ({
      id: d.id,
      room_id: d.room_id,
      name: d.name,
      type: d.type,
      is_on: Boolean(d.is_on),
      live_watts: Number(d.live_watts ?? 0),
    })),
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(`${KOTLIN_SERVICE_URL}/api/kotlin/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      return await res.json();
    }
  } catch {
    // Kotlin/Ktor service offline; use deterministic mirror fallback.
  }

  return runKotlinMirrorFallback(payload);
}

function runKotlinMirrorFallback({ profile, rooms, devices }) {
  const roomsById = Object.fromEntries(rooms.map((r) => [r.id, r]));
  const totalWatts = devices.reduce((sum, d) => sum + Number(d.live_watts || 0), 0);
  const rate = Number(profile.electricity_rate_per_kwh ?? 7.5);
  const currency = profile.currency_symbol || '₹';

  const projectedDailyKwh = Math.round(((totalWatts / 1000) * 10.5) * 100) / 100;
  const projectedMonthlyInr = Math.round(projectedDailyKwh * 30 * rate * 100) / 100;
  const peakRiskLevel = totalWatts >= 2200 ? 'High' : totalWatts >= 1100 ? 'Moderate' : 'Low';

  const roomGrades = rooms.map((room) => {
    const roomDevices = devices.filter((d) => d.room_id === room.id);
    const activeDevices = roomDevices.filter((d) => d.is_on).length;
    const liveWatts = Math.round(roomDevices.reduce((s, d) => s + Number(d.live_watts || 0), 0) * 10) / 10;
    const idleLights = roomDevices.filter((d) => d.type === 'light' && d.is_on && !room.occupancy).length;

    const grade =
      idleLights > 0
        ? 'C'
        : liveWatts > 1300 && !profile.eco_mode
          ? 'B'
          : liveWatts > 200
            ? 'A'
            : 'A+';

    const statusNote =
      idleLights > 0
        ? `${idleLights} light(s) ON while unoccupied`
        : liveWatts === 0
          ? 'Zero phantom draw'
          : `${activeDevices} active • ${liveWatts}W load`;

    return {
      roomId: room.id,
      roomName: room.name,
      activeDevices,
      liveWatts,
      grade,
      statusNote,
    };
  });

  const recommendations = [];
  const unoccupiedOn = devices.filter((d) => {
    const r = roomsById[d.room_id];
    return d.is_on && d.type !== 'door' && r && !r.occupancy;
  });
  if (unoccupiedOn.length > 0) {
    const savedWatts = Math.round(unoccupiedOn.reduce((s, d) => s + Number(d.live_watts || 0), 0));
    recommendations.push(
      `Switch off ${unoccupiedOn.length} device(s) in unoccupied rooms to immediately cut ${savedWatts}W.`
    );
  }
  if (totalWatts >= 1400 && !profile.eco_mode) {
    recommendations.push(
      `High cooling load (${Math.round(totalWatts)}W) detected — enable Eco Mode to reduce monthly bill by ~18%.`
    );
  }
  if (recommendations.length === 0) {
    recommendations.push('All rooms are operating within optimal Kotlin power-efficiency thresholds.');
  }

  return {
    engine: 'kotlin-fallback',
    totalLiveWatts: Math.round(totalWatts * 10) / 10,
    peakRiskLevel,
    projectedDailyKwh,
    projectedMonthlyInr,
    currencySymbol: currency,
    roomGrades,
    recommendations,
  };
}
