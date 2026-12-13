import express from 'express';
import { requireAuth } from '../middleware/auth.js';
import { evaluateWithAiEngine } from '../services/aiBridge.js';
import { analyzeWithKotlinService } from '../services/kotlinBridge.js';
import { getEnergyLogs, getHomeSnapshot } from '../services/dataStore.js';
import { sendEnergyReportEmail } from '../services/emailService.js';

const router = express.Router();
router.use(requireAuth);

function buildPeriodReport(logs, period, ratePerKwh) {
  const now = new Date();
  const buckets = new Map();

  if (period === 'daily') {
    for (let h = 0; h < 24; h++) {
      const label = `${String(h).padStart(2, '0')}:00`;
      buckets.set(label, 0);
    }
    for (const row of logs) {
      const d = new Date(row.recorded_at);
      const label = `${String(d.getHours()).padStart(2, '0')}:00`;
      buckets.set(label, (buckets.get(label) || 0) + Number(row.kwh_used));
    }
  } else if (period === 'weekly') {
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const label = `${dayNames[d.getDay()]} ${d.getDate()}`;
      buckets.set(label, 0);
    }
    for (const row of logs) {
      const d = new Date(row.recorded_at);
      const label = `${dayNames[d.getDay()]} ${d.getDate()}`;
      if (buckets.has(label)) {
        buckets.set(label, buckets.get(label) + Number(row.kwh_used));
      }
    }
  } else {
    // monthly: 30 days grouped by date MM/DD
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const label = `${d.getMonth() + 1}/${d.getDate()}`;
      buckets.set(label, 0);
    }
    for (const row of logs) {
      const d = new Date(row.recorded_at);
      const label = `${d.getMonth() + 1}/${d.getDate()}`;
      if (buckets.has(label)) {
        buckets.set(label, buckets.get(label) + Number(row.kwh_used));
      }
    }
  }

  const labels = Array.from(buckets.keys());
  const kwhSeries = Array.from(buckets.values()).map((v) => Number(v.toFixed(3)));
  const costSeries = kwhSeries.map((v) => Number((v * ratePerKwh).toFixed(3)));

  const byDevice = new Map();
  const byRoom = new Map();
  let totalKwh = 0;

  for (const row of logs) {
    const kwh = Number(row.kwh_used);
    totalKwh += kwh;
    byDevice.set(row.device_name, (byDevice.get(row.device_name) || 0) + kwh);
    byRoom.set(row.room_name, (byRoom.get(row.room_name) || 0) + kwh);
  }

  const deviceBreakdown = Array.from(byDevice.entries())
    .map(([name, kwh]) => ({
      name,
      kwh: Number(kwh.toFixed(2)),
      cost: Number((kwh * ratePerKwh).toFixed(2)),
    }))
    .sort((a, b) => b.kwh - a.kwh);

  const roomBreakdown = Array.from(byRoom.entries())
    .map(([room, kwh]) => ({
      room,
      kwh: Number(kwh.toFixed(2)),
      cost: Number((kwh * ratePerKwh).toFixed(2)),
    }))
    .sort((a, b) => b.kwh - a.kwh);

  return {
    period,
    labels,
    kwhSeries,
    costSeries,
    totalKwh: Number(totalKwh.toFixed(2)),
    estimatedCost: Number((totalKwh * ratePerKwh).toFixed(2)),
    deviceBreakdown,
    roomBreakdown,
  };
}

router.get('/energy', async (req, res) => {
  try {
    const period = ['daily', 'weekly', 'monthly'].includes(req.query.period)
      ? req.query.period
      : 'weekly';

    const snapshot = await getHomeSnapshot(req.user.id);
    const rate = Number(snapshot.profile?.electricity_rate_per_kwh ?? 7.5);
    const currency = snapshot.profile?.currency_symbol || '₹';

    const daysBack = period === 'daily' ? 1 : period === 'weekly' ? 7 : 30;
    const since = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000).toISOString();
    const logs = await getEnergyLogs(req.user.id, since);

    const report = buildPeriodReport(logs, period, rate);
    const liveTotalWatts = snapshot.devices.reduce((acc, d) => acc + Number(d.live_watts || 0), 0);

    const [aiEval, kotlinInsights] = await Promise.all([
      evaluateWithAiEngine({
        profile: snapshot.profile,
        rooms: snapshot.rooms,
        devices: snapshot.devices,
        rules: snapshot.rules,
      }),
      analyzeWithKotlinService({
        profile: snapshot.profile,
        rooms: snapshot.rooms,
        devices: snapshot.devices,
      }),
    ]);

    res.json({
      ...report,
      currencySymbol: currency,
      ratePerKwh: rate,
      liveTotalWatts: Number(liveTotalWatts.toFixed(1)),
      projectedMonthlyKwh:
        period === 'daily'
          ? Number((report.totalKwh * 30).toFixed(1))
          : period === 'weekly'
            ? Number(((report.totalKwh / 7) * 30).toFixed(1))
            : report.totalKwh,
      suggestions: (aiEval.suggestions || []).map((s) => ({
        ...s,
        detail: String(s.detail || '').replace(/\$(\d+(?:\.\d+)?)/g, `${currency}$1`),
      })),
      aiEngine: aiEval.engine,
      kotlinInsights,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/send-report', async (req, res) => {
  try {
    const period = req.body?.period || 'weekly';
    const snapshot = await getHomeSnapshot(req.user.id);
    const rate = Number(snapshot.profile?.electricity_rate_per_kwh ?? 7.5);
    const daysBack = period === 'daily' ? 1 : period === 'weekly' ? 7 : 30;
    const logs = await getEnergyLogs(req.user.id, new Date(Date.now() - daysBack * 86400000).toISOString());
    const report = buildPeriodReport(logs, period, rate);
    const aiEval = await evaluateWithAiEngine({
      profile: snapshot.profile,
      rooms: snapshot.rooms,
      devices: snapshot.devices,
      rules: snapshot.rules,
    });

    const delivery = await sendEnergyReportEmail({
      email: req.user.email,
      fullName: snapshot.profile?.full_name || req.user.full_name,
      summary: {
        period,
        totalKwh: report.totalKwh,
        estimatedCost: report.estimatedCost,
        currencySymbol: snapshot.profile?.currency_symbol || '₹',
        topSuggestion: aiEval.suggestions?.[0]?.detail || 'Keep Eco Mode enabled during peak hours.',
      },
    });

    res.json({ delivery, report });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
