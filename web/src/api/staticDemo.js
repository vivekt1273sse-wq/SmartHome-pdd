const STORAGE_KEY = 'smarthome_static_demo_state_v1';
const DEMO_USER_ID = '00000000-0000-4000-8000-000000000001';

const DEFAULT_WATTS = { light: 12, fan: 65, ac: 1450, tv: 120, door: 5 };

function calcWatts(dev) {
  const rating = Number(dev.wattage_rating || DEFAULT_WATTS[dev.type] || 15);
  const p = dev.properties || {};
  if (dev.type === 'door') return dev.is_on || !p.locked ? 4.5 : 1.5;
  if (!dev.is_on) return dev.type === 'ac' || dev.type === 'tv' ? 1.5 : 0;
  if (dev.type === 'light') return Number((rating * (Math.max(10, Math.min(100, Number(p.brightness ?? 80))) / 100)).toFixed(2));
  if (dev.type === 'fan') return Number((rating * (0.3 + 0.14 * Math.max(1, Math.min(5, Number(p.speed ?? 3))))).toFixed(2));
  if (dev.type === 'ac') {
    const modeFactor = p.mode === 'eco' ? 0.65 : p.mode === 'fan' ? 0.15 : 1.0;
    const tempFactor = Math.max(0.55, Math.min(1.2, 1 + (24 - Number(p.targetTemp ?? 23)) * 0.06));
    return Number((rating * modeFactor * tempFactor).toFixed(2));
  }
  if (dev.type === 'tv') return Number((rating * (0.75 + (Number(p.volume ?? 28) / 100) * 0.25)).toFixed(2));
  return rating;
}

function deriveStatus(dev) {
  const p = dev.properties || {};
  if (dev.type === 'door') return p.isOpen ? 'open' : p.locked ? 'locked' : 'unlocked';
  if (!dev.is_on) return 'off';
  if (dev.type === 'light') return `${p.brightness ?? 80}% brightness`;
  if (dev.type === 'fan') return `speed ${p.speed ?? 3}/5`;
  if (dev.type === 'ac') return `${p.mode ?? 'cool'} • ${p.targetTemp ?? 23}°C`;
  if (dev.type === 'tv') return `${p.input ?? 'Stream'} • Vol ${p.volume ?? 28}`;
  return 'active';
}

function enrich(dev) {
  return { ...dev, live_watts: calcWatts(dev), status: deriveStatus(dev) };
}

function createInitialState() {
  const now = new Date().toISOString();
  const rooms = [
    { id: 'room-hall', name: 'Hall', icon: 'sofa', occupancy: true, ambient_temp_c: 24.2 },
    { id: 'room-bedroom', name: 'Bedroom', icon: 'bed', occupancy: true, ambient_temp_c: 23.4 },
    { id: 'room-kitchen', name: 'Kitchen', icon: 'utensils', occupancy: false, ambient_temp_c: 25.8 },
    { id: 'room-bathroom', name: 'Bathroom', icon: 'bath', occupancy: false, ambient_temp_c: 24.9 },
  ];
  const devices = [
    { id: 'dev-1', room_id: 'room-hall', name: 'Hall Ceiling Light', type: 'light', is_on: true, wattage_rating: 14, properties: { brightness: 85, colorTemp: 4000 }, last_active_at: now },
    { id: 'dev-2', room_id: 'room-hall', name: 'Hall Split AC', type: 'ac', is_on: true, wattage_rating: 1450, properties: { targetTemp: 23, mode: 'cool', fanSpeed: 'auto' }, last_active_at: now },
    { id: 'dev-3', room_id: 'room-hall', name: 'Living Room 4K TV', type: 'tv', is_on: true, wattage_rating: 135, properties: { volume: 32, channel: 'Smart Cast', input: 'Stream' }, last_active_at: now },
    { id: 'dev-4', room_id: 'room-hall', name: 'Main Front Door', type: 'door', is_on: true, wattage_rating: 5, properties: { locked: true, isOpen: false, autoLock: true }, last_active_at: now },
    { id: 'dev-5', room_id: 'room-bedroom', name: 'Bedroom Ambient Lamp', type: 'light', is_on: true, wattage_rating: 10, properties: { brightness: 50, colorTemp: 2900 }, last_active_at: now },
    { id: 'dev-6', room_id: 'room-bedroom', name: 'Bedroom Ceiling Fan', type: 'fan', is_on: true, wattage_rating: 65, properties: { speed: 3, oscillate: true }, last_active_at: now },
    { id: 'dev-7', room_id: 'room-bedroom', name: 'Bedroom Inverter AC', type: 'ac', is_on: false, wattage_rating: 1300, properties: { targetTemp: 22, mode: 'eco', fanSpeed: 'low' }, last_active_at: now },
    { id: 'dev-8', room_id: 'room-kitchen', name: 'Kitchen Task Light', type: 'light', is_on: true, wattage_rating: 18, properties: { brightness: 95, colorTemp: 5000 }, last_active_at: new Date(Date.now() - 34 * 60000).toISOString() },
    { id: 'dev-9', room_id: 'room-kitchen', name: 'Patio Back Door', type: 'door', is_on: true, wattage_rating: 5, properties: { locked: true, isOpen: false, autoLock: true }, last_active_at: now },
    { id: 'dev-10', room_id: 'room-bathroom', name: 'Bathroom Mirror Light', type: 'light', is_on: true, wattage_rating: 12, properties: { brightness: 75, colorTemp: 4500 }, last_active_at: new Date(Date.now() - 26 * 60000).toISOString() },
  ].map(enrich);

  const rules = [
    { id: 'rule-1', name: 'Auto-Off Lights in Empty Rooms', description: 'AI turns off lights when a room is unoccupied beyond the inactivity threshold.', enabled: true, trigger_type: 'inactivity', schedule_time: null },
    { id: 'rule-2', name: 'Nighttime Security & Lights Off', description: 'At 23:00, lock all smart doors and switch off common area lights & TVs.', enabled: true, trigger_type: 'schedule', schedule_time: '23:00' },
    { id: 'rule-3', name: 'Comfort AC Eco Optimization', description: 'Align active AC temperatures to user preference and switch to Eco mode above 24°C.', enabled: true, trigger_type: 'preference', schedule_time: null },
  ];

  const profile = {
    id: DEMO_USER_ID,
    email: 'demo@smarthome.app',
    full_name: 'Alex Rivera',
    electricity_rate_per_kwh: 7.5,
    currency_symbol: '₹',
    ai_autopilot_enabled: true,
    eco_mode: false,
    away_mode: false,
    preferred_temp_c: 23,
    quiet_hours_start: '23:00',
    quiet_hours_end: '06:30',
    inactivity_light_off_mins: 20,
    email_alerts_enabled: true,
  };

  const activityLogs = [
    { id: 'log-1', room_name: 'Hall', actor: 'system', action: 'Simulation Initialized', details: 'Interactive SmartHome static web demo active across 4 rooms.', created_at: now },
  ];

  return { profile, rooms, devices, rules, activityLogs };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  const init = createInitialState();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(init));
  return init;
}

function saveState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function buildEnergyReport(state, period) {
  const rate = Number(state.profile.electricity_rate_per_kwh ?? 7.5);
  const currency = state.profile.currency_symbol || '₹';
  const liveTotalWatts = state.devices.reduce((s, d) => s + Number(d.live_watts || 0), 0);
  const labels =
    period === 'daily'
      ? Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`)
      : period === 'weekly'
        ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
        : Array.from({ length: 30 }, (_, i) => `Day ${i + 1}`);
  const kwhSeries = labels.map((_, idx) => Number((((liveTotalWatts || 400) / 1000) * (0.4 + ((idx % 5) * 0.12))).toFixed(2)));
  const costSeries = kwhSeries.map((k) => Number((k * rate).toFixed(2)));
  const totalKwh = Number(kwhSeries.reduce((a, b) => a + b, 0).toFixed(2));
  const estimatedCost = Number((totalKwh * rate).toFixed(2));
  const roomsById = Object.fromEntries(state.rooms.map((r) => [r.id, r]));

  const deviceBreakdown = state.devices
    .map((d) => {
      const kwh = Number(((Number(d.wattage_rating || 15) / 1000) * (period === 'daily' ? 4 : period === 'weekly' ? 28 : 120) * (d.is_on ? 0.65 : 0.15)).toFixed(2));
      return { name: d.name, kwh, cost: Number((kwh * rate).toFixed(2)) };
    })
    .sort((a, b) => b.kwh - a.kwh);

  const roomMap = new Map();
  for (const d of state.devices) {
    const rName = roomsById[d.room_id]?.name || 'General';
    const kwh = Number(((Number(d.wattage_rating || 15) / 1000) * (period === 'daily' ? 4 : period === 'weekly' ? 28 : 120) * 0.45).toFixed(2));
    roomMap.set(rName, (roomMap.get(rName) || 0) + kwh);
  }
  const roomBreakdown = Array.from(roomMap.entries()).map(([room, kwh]) => ({
    room,
    kwh: Number(kwh.toFixed(2)),
    cost: Number((kwh * rate).toFixed(2)),
  }));

  return {
    period,
    labels,
    kwhSeries,
    costSeries,
    totalKwh,
    estimatedCost,
    deviceBreakdown,
    roomBreakdown,
    currencySymbol: currency,
    ratePerKwh: rate,
    liveTotalWatts: Number(liveTotalWatts.toFixed(1)),
    projectedMonthlyKwh: period === 'daily' ? Number((totalKwh * 30).toFixed(1)) : period === 'weekly' ? Number(((totalKwh / 7) * 30).toFixed(1)) : totalKwh,
    aiEngine: 'browser-demo',
    suggestions: [
      { id: 'sug-1', title: 'Enable Eco Cooling Schedule', detail: 'Shifting Hall AC from 23°C to 25°C Eco during peak afternoon saves ~15% kWh.', estimated_monthly_savings_kwh: 24.5 },
    ],
  };
}

export async function handleStaticDemoRequest(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const body = options.body ? JSON.parse(options.body) : {};
  const url = new URL(path, 'http://demo.local');
  const pathname = url.pathname;
  const state = loadState();

  if (pathname === '/auth/status') {
    return { supabaseConfigured: false, resendConfigured: false, smtpConfigured: false, anyEmailSupported: false, tokenAuthEnabled: true, mode: 'simulation' };
  }
  if (pathname === '/auth/demo' && method === 'POST') {
    return {
      token: `demo-token-${DEMO_USER_ID}`,
      user: { id: DEMO_USER_ID, email: state.profile.email, full_name: state.profile.full_name, mode: 'demo' },
    };
  }
  if (pathname === '/auth/request-login-token' && method === 'POST') {
    if (!body.email || !String(body.email).includes('@')) throw new Error('A valid email address is required.');
    return { sent: true, email: body.email, simulatedToken: '123456', message: 'Simulated token generated: 123456' };
  }
  if ((pathname === '/auth/verify-login-token' || pathname === '/auth/verify-otp') && method === 'POST') {
    const code = body.token || body.otp;
    if (code !== '123456') throw new Error('Invalid or expired sign-in token.');
    return { token: `demo-token-${DEMO_USER_ID}`, user: { id: DEMO_USER_ID, email: body.email, full_name: 'Home Owner', mode: 'demo' } };
  }
  if (pathname === '/auth/login' && method === 'POST') {
    throw new Error('Static GitHub Pages demo supports "Launch Interactive SmartHome Demo" or simulated token 123456.');
  }
  if (pathname === '/auth/register' && method === 'POST') {
    return { user: { id: DEMO_USER_ID, email: body.email, full_name: body.fullName || 'Home Owner' }, requiresVerification: true, simulatedOtp: '123456', message: 'Account created! Enter simulated token (123456) to verify.' };
  }
  if (pathname === '/auth/me') {
    const token = localStorage.getItem('smarthome_token') || '';
    if (!token.startsWith('demo-token-')) throw new Error('Authentication token required');
    return { user: { id: DEMO_USER_ID, email: state.profile.email, full_name: state.profile.full_name, mode: 'demo' } };
  }
  if (pathname === '/bluetooth/sync' && method === 'POST') return { devices: state.devices };
  if (pathname === '/snapshot') return state;
  if (pathname === '/rooms' && method === 'POST') {
    const room = { id: `room-${Date.now()}`, name: body.name.trim(), icon: body.icon || 'home', occupancy: false, ambient_temp_c: 24.5 };
    state.rooms.push(room);
    saveState(state);
    return { room };
  }
  if (pathname.startsWith('/rooms/') && method === 'PATCH') {
    const id = pathname.split('/')[2];
    const r = state.rooms.find((x) => x.id === id);
    if (r) Object.assign(r, body);
    saveState(state);
    return { room: r };
  }
  if (pathname === '/devices' && method === 'POST') {
    const dev = enrich({ id: `dev-${Date.now()}`, room_id: body.room_id, name: body.name.trim(), type: body.type, is_on: Boolean(body.is_on), wattage_rating: body.wattage_rating || DEFAULT_WATTS[body.type] || 15, properties: {} });
    state.devices.push(dev);
    saveState(state);
    return { device: dev };
  }
  if (pathname.endsWith('/toggle') && method === 'POST') {
    const id = pathname.split('/')[2];
    const idx = state.devices.findIndex((d) => d.id === id);
    if (idx === -1) throw new Error('Device not found');
    const d = state.devices[idx];
    const updated = enrich(
      d.type === 'door'
        ? { ...d, is_on: true, properties: { ...d.properties, locked: !d.properties?.locked, isOpen: false } }
        : { ...d, is_on: !d.is_on }
    );
    state.devices[idx] = updated;
    const log = { id: `log-${Date.now()}`, room_name: state.rooms.find((r) => r.id === updated.room_id)?.name || 'Home', actor: 'user', action: `${updated.name} Toggled`, details: `${updated.status} (${updated.live_watts}W)`, created_at: new Date().toISOString() };
    state.activityLogs = [log, ...state.activityLogs].slice(0, 30);
    saveState(state);
    return { device: updated, log };
  }
  if (pathname.startsWith('/devices/') && method === 'PATCH') {
    const id = pathname.split('/')[2];
    const idx = state.devices.findIndex((d) => d.id === id);
    if (idx === -1) throw new Error('Device not found');
    const updated = enrich({ ...state.devices[idx], ...body, properties: { ...(state.devices[idx].properties || {}), ...(body.properties || {}) } });
    state.devices[idx] = updated;
    saveState(state);
    return { device: updated };
  }
  if (pathname.startsWith('/devices/') && method === 'DELETE') {
    const id = pathname.split('/')[2];
    state.devices = state.devices.filter((d) => d.id !== id);
    saveState(state);
    return { deleted: true };
  }
  if (pathname === '/preferences' && method === 'PUT') {
    state.profile = { ...state.profile, ...body };
    saveState(state);
    return { preferences: state.profile };
  }
  if (pathname === '/rules' && method === 'POST') {
    const rule = { id: `rule-${Date.now()}`, enabled: true, ...body };
    state.rules.push(rule);
    saveState(state);
    return { rule };
  }
  if (pathname.startsWith('/rules/') && method === 'PATCH') {
    const id = pathname.split('/')[2];
    const r = state.rules.find((x) => x.id === id);
    if (r) Object.assign(r, body);
    saveState(state);
    return { rule: r };
  }
  if (pathname.startsWith('/rules/') && method === 'DELETE') {
    const id = pathname.split('/')[2];
    state.rules = state.rules.filter((x) => x.id !== id);
    saveState(state);
    return { deleted: true };
  }
  if (pathname === '/ai/run' && method === 'POST') {
    const roomsById = Object.fromEntries(state.rooms.map((r) => [r.id, r]));
    const actions = [];
    state.devices = state.devices.map((d) => {
      const room = roomsById[d.room_id];
      if (d.type === 'light' && d.is_on && room && !room.occupancy) {
        actions.push({ device_id: d.id, device_name: d.name, reason: `AI detected ${room.name} unoccupied — switching off light` });
        return enrich({ ...d, is_on: false });
      }
      return d;
    });
    saveState(state);
    return { engine: 'browser-demo', appliedCount: actions.length, actions, suggestions: [], snapshot: state };
  }
  if (pathname === '/analytics/energy') {
    return buildEnergyReport(state, url.searchParams.get('period') || 'weekly');
  }
  if (pathname === '/analytics/send-report' && method === 'POST') {
    return { delivery: { simulated: true, sent: true }, report: buildEnergyReport(state, body.period || 'weekly') };
  }
  if (pathname === '/notifications/test' && method === 'POST') {
    return { delivery: { sent: true, simulated: true, provider: 'simulated' }, email: state.profile.email };
  }
  return state;
}
