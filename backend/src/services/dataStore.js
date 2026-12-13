import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { isSupabaseConfigured, supabaseAdmin } from '../config/clients.js';
import {
  calculateLiveWatts,
  deriveDeviceStatus,
  DEVICE_CATALOG,
  generateHistoricalEnergyLogs,
  normalizeBluetoothState,
  normalizeDeviceProperties,
} from './simulationEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../../data');
const DEMO_FILE = path.join(DATA_DIR, 'smarthome-demo.json');

export const DEMO_USER_ID = '00000000-0000-4000-8000-000000000001';

function createInitialStore() {
  return {
    users: {},
    profiles: {},
    rooms: [],
    devices: [],
    automation_rules: [],
    activity_logs: [],
    energy_logs: [],
    pending_otps: {},
  };
}

function readLocalStore() {
  try {
    if (!fs.existsSync(DEMO_FILE)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const initial = createInitialStore();
      fs.writeFileSync(DEMO_FILE, JSON.stringify(initial, null, 2));
      return initial;
    }
    return JSON.parse(fs.readFileSync(DEMO_FILE, 'utf-8'));
  } catch {
    return createInitialStore();
  }
}

function writeLocalStore(store) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DEMO_FILE, JSON.stringify(store, null, 2));
}

function enrichDevice(device) {
  const bluetooth = normalizeBluetoothState(device);
  return {
    ...device,
    properties: {
      ...(device.properties || {}),
      bluetooth,
    },
    bluetooth,
    live_watts: calculateLiveWatts(device),
    status: deriveDeviceStatus(device),
  };
}

function buildStarterHome(userId, email, fullName = 'Alex Rivera') {
  const now = new Date().toISOString();
  const profile = {
    id: userId,
    email,
    full_name: fullName,
    electricity_rate_per_kwh: 7.5,
    currency_symbol: '₹',
    ai_autopilot_enabled: true,
    eco_mode: false,
    away_mode: false,
    preferred_temp_c: 23.0,
    quiet_hours_start: '23:00',
    quiet_hours_end: '06:30',
    inactivity_light_off_mins: 20,
    email_alerts_enabled: true,
    created_at: now,
    updated_at: now,
  };

  const rooms = [
    { id: crypto.randomUUID(), user_id: userId, name: 'Hall', icon: 'sofa', occupancy: true, ambient_temp_c: 24.2, created_at: now },
    { id: crypto.randomUUID(), user_id: userId, name: 'Bedroom', icon: 'bed', occupancy: true, ambient_temp_c: 23.4, created_at: now },
    { id: crypto.randomUUID(), user_id: userId, name: 'Kitchen', icon: 'utensils', occupancy: false, ambient_temp_c: 25.8, created_at: now },
    { id: crypto.randomUUID(), user_id: userId, name: 'Bathroom', icon: 'bath', occupancy: false, ambient_temp_c: 24.9, created_at: now },
  ];

  const byName = Object.fromEntries(rooms.map((r) => [r.name, r]));
  const roomsById = Object.fromEntries(rooms.map((r) => [r.id, r]));

  const makeDevice = (roomName, name, type, isOn, props = {}, wattage = null, minsAgo = 5) => {
    const lastActive = new Date(Date.now() - minsAgo * 60 * 1000).toISOString();
    const raw = {
      id: crypto.randomUUID(),
      user_id: userId,
      room_id: byName[roomName].id,
      name,
      type,
      is_on: isOn,
      wattage_rating: wattage ?? DEVICE_CATALOG[type].defaultWattage,
      properties: normalizeDeviceProperties(type, props),
      last_active_at: lastActive,
      updated_at: now,
      created_at: now,
    };
    return { ...raw, status: deriveDeviceStatus(raw) };
  };

  const devices = [
    // Hall
    makeDevice('Hall', 'Hall Ceiling Light', 'light', true, { brightness: 85, colorTemp: 4000 }, 14, 3),
    makeDevice('Hall', 'Hall Split AC', 'ac', true, { targetTemp: 23, mode: 'cool', fanSpeed: 'auto' }, 1450, 8),
    makeDevice('Hall', 'Living Room 4K TV', 'tv', true, { volume: 32, channel: 'Smart Cast', input: 'Stream' }, 135, 2),
    makeDevice('Hall', 'Main Front Door', 'door', true, { locked: true, isOpen: false, autoLock: true }, 5, 1),
    // Bedroom
    makeDevice('Bedroom', 'Bedroom Ambient Lamp', 'light', true, { brightness: 50, colorTemp: 2900 }, 10, 4),
    makeDevice('Bedroom', 'Bedroom Ceiling Fan', 'fan', true, { speed: 3, oscillate: true }, 65, 5),
    makeDevice('Bedroom', 'Bedroom Inverter AC', 'ac', false, { targetTemp: 22, mode: 'eco', fanSpeed: 'low' }, 1300, 40),
    makeDevice('Bedroom', 'Bedroom Smart TV', 'tv', false, { volume: 20, channel: 'HDMI 1', input: 'HDMI1' }, 110, 90),
    // Kitchen (unoccupied -> demonstrates AI inactivity detection!)
    makeDevice('Kitchen', 'Kitchen Task Light', 'light', true, { brightness: 95, colorTemp: 5000 }, 18, 34),
    makeDevice('Kitchen', 'Kitchen Exhaust Fan', 'fan', false, { speed: 2, oscillate: false }, 55, 65),
    makeDevice('Kitchen', 'Patio Back Door', 'door', true, { locked: true, isOpen: false, autoLock: true }, 5, 15),
    // Bathroom (unoccupied -> demonstrates AI light-off suggestion)
    makeDevice('Bathroom', 'Bathroom Mirror Light', 'light', true, { brightness: 75, colorTemp: 4500 }, 12, 26),
    makeDevice('Bathroom', 'Bathroom Vent Fan', 'fan', false, { speed: 2, oscillate: false }, 40, 50),
  ];

  const rules = [
    {
      id: crypto.randomUUID(),
      user_id: userId,
      name: 'Auto-Off Lights in Empty Rooms',
      description: 'AI turns off lights when a room is unoccupied beyond the inactivity threshold.',
      enabled: true,
      trigger_type: 'inactivity',
      schedule_time: null,
      days_of_week: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      condition_json: { deviceType: 'light', requireUnoccupied: true, inactiveMinutes: 20 },
      action_json: { is_on: false },
      last_triggered_at: null,
      created_at: now,
    },
    {
      id: crypto.randomUUID(),
      user_id: userId,
      name: 'Nighttime Security & Lights Off',
      description: 'At 23:00, lock all smart doors and switch off common area lights & TVs.',
      enabled: true,
      trigger_type: 'schedule',
      schedule_time: '23:00',
      days_of_week: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      condition_json: { rooms: ['Hall', 'Kitchen', 'Bathroom'] },
      action_json: { lockDoors: true, turnOffTypes: ['light', 'tv'] },
      last_triggered_at: null,
      created_at: now,
    },
    {
      id: crypto.randomUUID(),
      user_id: userId,
      name: 'Comfort AC Eco Optimization',
      description: 'Align active AC temperatures to user preference and switch to Eco mode above 24°C.',
      enabled: true,
      trigger_type: 'preference',
      schedule_time: null,
      days_of_week: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      condition_json: { deviceType: 'ac' },
      action_json: { alignToPreferredTemp: true },
      last_triggered_at: null,
      created_at: now,
    },
    {
      id: crypto.randomUUID(),
      user_id: userId,
      name: 'Morning Wake-Up Routine',
      description: 'At 07:00 on weekdays, turn on Bedroom Ambient Lamp at 60% warm light.',
      enabled: true,
      trigger_type: 'schedule',
      schedule_time: '07:00',
      days_of_week: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      condition_json: { room: 'Bedroom', deviceType: 'light' },
      action_json: { is_on: true, properties: { brightness: 60, colorTemp: 3200 } },
      last_triggered_at: null,
      created_at: now,
    },
  ];

  const activityLogs = [
    {
      id: crypto.randomUUID(),
      user_id: userId,
      device_id: devices[0].id,
      room_name: 'Hall',
      actor: 'system',
      action: 'Simulation Initialized',
      details: 'Virtual SmartHome devices online across Hall, Bedroom, Kitchen, and Bathroom.',
      created_at: now,
    },
  ];

  const energyLogs = generateHistoricalEnergyLogs({
    userId,
    devices,
    roomsById,
    ratePerKwh: profile.electricity_rate_per_kwh,
  });

  return { profile, rooms, devices, rules, activityLogs, energyLogs };
}

let supabaseTablesBlockedUntil = 0;

function isSupabaseAccessError(error) {
  if (!error) return false;
  const msg = String(error.message || '').toLowerCase();
  return (
    error.code === '42501' ||
    error.code === 'PGRST205' ||
    msg.includes('permission denied') ||
    msg.includes('schema cache')
  );
}

function markSupabaseTablesBlocked(error) {
  if (isSupabaseAccessError(error)) {
    if (Date.now() > supabaseTablesBlockedUntil) {
      console.warn(
        `[SmartHome DataStore] Supabase table access blocked (${error.message}). Falling back to local store for user homes until GRANT SQL is applied.`
      );
    }
    supabaseTablesBlockedUntil = Date.now() + 60 * 1000;
    return true;
  }
  return false;
}

function useSupabaseForUser(userId) {
  return (
    isSupabaseConfigured &&
    Boolean(supabaseAdmin) &&
    userId !== DEMO_USER_ID &&
    Date.now() >= supabaseTablesBlockedUntil
  );
}

function ensureLocalHomeForUser(userId, email = 'user@smarthome.app', fullName = 'Home Owner') {
  const store = readLocalStore();
  if (!store.profiles[userId]) {
    const starter = buildStarterHome(userId, email, fullName);
    store.profiles[userId] = starter.profile;
    store.rooms.push(...starter.rooms);
    store.devices.push(...starter.devices);
    store.automation_rules.push(...starter.rules);
    store.activity_logs.push(...starter.activityLogs);
    store.energy_logs.push(...starter.energyLogs);
    writeLocalStore(store);
  }
  return store;
}

export async function ensureDemoHomeSeeded() {
  const store = readLocalStore();
  if (!store.profiles[DEMO_USER_ID]) {
    const starter = buildStarterHome(DEMO_USER_ID, 'demo@smarthome.app', 'Alex Rivera');
    store.users[DEMO_USER_ID] = {
      id: DEMO_USER_ID,
      email: 'demo@smarthome.app',
      full_name: 'Alex Rivera',
      verified: true,
    };
    store.profiles[DEMO_USER_ID] = starter.profile;
    store.rooms.push(...starter.rooms);
    store.devices.push(...starter.devices);
    store.automation_rules.push(...starter.rules);
    store.activity_logs.push(...starter.activityLogs);
    store.energy_logs.push(...starter.energyLogs);
    writeLocalStore(store);
  } else if (store.profiles[DEMO_USER_ID].currency_symbol === '$') {
    store.profiles[DEMO_USER_ID].currency_symbol = '₹';
    if (Number(store.profiles[DEMO_USER_ID].electricity_rate_per_kwh) === 0.16) {
      store.profiles[DEMO_USER_ID].electricity_rate_per_kwh = 7.5;
    }
    writeLocalStore(store);
  }
}

export async function seedSupabaseHomeIfEmpty(userId, email, fullName) {
  ensureLocalHomeForUser(userId, email, fullName);
  if (!useSupabaseForUser(userId)) return;
  const { data: existingRooms, error: checkErr } = await supabaseAdmin
    .from('rooms')
    .select('id')
    .eq('user_id', userId)
    .limit(1);

  if (checkErr && markSupabaseTablesBlocked(checkErr)) return;
  if (existingRooms && existingRooms.length > 0) return;

  const starter = buildStarterHome(userId, email, fullName);
  const pRes = await supabaseAdmin.from('profiles').upsert(starter.profile);
  if (pRes.error && markSupabaseTablesBlocked(pRes.error)) return;
  await supabaseAdmin.from('rooms').insert(starter.rooms);
  await supabaseAdmin.from('devices').insert(starter.devices);
  await supabaseAdmin.from('automation_rules').insert(starter.rules);
  await supabaseAdmin.from('activity_logs').insert(starter.activityLogs);
  // Insert energy logs in batches to avoid payload limits
  for (let i = 0; i < starter.energyLogs.length; i += 250) {
    const chunk = starter.energyLogs.slice(i, i + 250).map(({ id: _ignored, ...rest }) => rest);
    await supabaseAdmin.from('energy_logs').insert(chunk);
  }
}

export async function registerLocalUser({ email, passwordHash, fullName, otp }) {
  const store = readLocalStore();
  const existing = Object.values(store.users).find((u) => u.email.toLowerCase() === email.toLowerCase());
  if (existing) {
    throw new Error('An account with this email already exists.');
  }
  const userId = crypto.randomUUID();
  store.users[userId] = {
    id: userId,
    email: email.toLowerCase(),
    passwordHash,
    full_name: fullName || 'Home Owner',
    verified: false,
  };
  store.pending_otps[email.toLowerCase()] = { otp, userId, expiresAt: Date.now() + 15 * 60 * 1000 };

  const starter = buildStarterHome(userId, email.toLowerCase(), fullName || 'Home Owner');
  store.profiles[userId] = starter.profile;
  store.rooms.push(...starter.rooms);
  store.devices.push(...starter.devices);
  store.automation_rules.push(...starter.rules);
  store.activity_logs.push(...starter.activityLogs);
  store.energy_logs.push(...starter.energyLogs);
  writeLocalStore(store);
  return store.users[userId];
}

export function findLocalUserByEmail(email) {
  const store = readLocalStore();
  return Object.values(store.users).find((u) => u.email.toLowerCase() === email.toLowerCase()) || null;
}

export function findLocalUserById(userId) {
  const store = readLocalStore();
  return store.users[userId] || null;
}

export function verifyLocalOtp(email, otp) {
  const store = readLocalStore();
  const record = store.pending_otps[email.toLowerCase()];
  if (!record || record.otp !== String(otp).trim() || record.expiresAt < Date.now()) {
    return null;
  }
  const user = store.users[record.userId];
  if (user) {
    user.verified = true;
    delete store.pending_otps[email.toLowerCase()];
    writeLocalStore(store);
  }
  return user;
}

export async function getHomeSnapshot(userId) {
  if (useSupabaseForUser(userId)) {
    const [profileRes, roomsRes, devicesRes, rulesRes, activityRes] = await Promise.all([
      supabaseAdmin.from('profiles').select('*').eq('id', userId).single(),
      supabaseAdmin.from('rooms').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
      supabaseAdmin.from('devices').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
      supabaseAdmin.from('automation_rules').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
      supabaseAdmin.from('activity_logs').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(30),
    ]);
    const err = roomsRes.error || devicesRes.error || rulesRes.error;
    if (!err) {
      return {
        profile: profileRes.data,
        rooms: roomsRes.data || [],
        devices: (devicesRes.data || []).map(enrichDevice),
        rules: rulesRes.data || [],
        activityLogs: activityRes.data || [],
      };
    }
    markSupabaseTablesBlocked(err);
  }

  const store = ensureLocalHomeForUser(userId);
  return {
    profile: store.profiles[userId] || null,
    rooms: store.rooms.filter((r) => r.user_id === userId),
    devices: store.devices.filter((d) => d.user_id === userId).map(enrichDevice),
    rules: store.automation_rules.filter((r) => r.user_id === userId),
    activityLogs: store.activity_logs
      .filter((a) => a.user_id === userId)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, 30),
  };
}

export async function updateProfile(userId, patch) {
  const allowed = [
    'full_name',
    'electricity_rate_per_kwh',
    'currency_symbol',
    'ai_autopilot_enabled',
    'eco_mode',
    'away_mode',
    'preferred_temp_c',
    'quiet_hours_start',
    'quiet_hours_end',
    'inactivity_light_off_mins',
    'email_alerts_enabled',
  ];
  const clean = { updated_at: new Date().toISOString() };
  for (const key of allowed) {
    if (patch[key] !== undefined) clean[key] = patch[key];
  }

  if (useSupabaseForUser(userId)) {
    const { data, error } = await supabaseAdmin.from('profiles').update(clean).eq('id', userId).select().single();
    if (!error) return data;
    if (!markSupabaseTablesBlocked(error)) throw new Error(error.message);
  }

  const store = ensureLocalHomeForUser(userId);
  store.profiles[userId] = { ...store.profiles[userId], ...clean };
  writeLocalStore(store);
  return store.profiles[userId];
}

export async function createRoom(userId, { name, icon = 'home', occupancy = false, ambient_temp_c = 24.5 }) {
  const room = {
    id: crypto.randomUUID(),
    user_id: userId,
    name: name.trim(),
    icon,
    occupancy: Boolean(occupancy),
    ambient_temp_c: Number(ambient_temp_c),
    created_at: new Date().toISOString(),
  };

  if (useSupabaseForUser(userId)) {
    const { data, error } = await supabaseAdmin.from('rooms').insert(room).select().single();
    if (!error) return data;
    if (!markSupabaseTablesBlocked(error)) throw new Error(error.message);
  }

  const store = ensureLocalHomeForUser(userId);
  store.rooms.push(room);
  writeLocalStore(store);
  return room;
}

export async function updateRoom(userId, roomId, patch) {
  const clean = {};
  if (patch.name !== undefined) clean.name = patch.name.trim();
  if (patch.icon !== undefined) clean.icon = patch.icon;
  if (patch.occupancy !== undefined) clean.occupancy = Boolean(patch.occupancy);
  if (patch.ambient_temp_c !== undefined) clean.ambient_temp_c = Number(patch.ambient_temp_c);

  if (useSupabaseForUser(userId)) {
    const { data, error } = await supabaseAdmin
      .from('rooms')
      .update(clean)
      .eq('id', roomId)
      .eq('user_id', userId)
      .select()
      .single();
    if (!error) return data;
    if (!markSupabaseTablesBlocked(error)) throw new Error(error.message);
  }

  const store = ensureLocalHomeForUser(userId);
  const idx = store.rooms.findIndex((r) => r.id === roomId && r.user_id === userId);
  if (idx === -1) throw new Error('Room not found');
  store.rooms[idx] = { ...store.rooms[idx], ...clean };
  writeLocalStore(store);
  return store.rooms[idx];
}

export async function deleteRoom(userId, roomId) {
  if (useSupabaseForUser(userId)) {
    const { error } = await supabaseAdmin.from('rooms').delete().eq('id', roomId).eq('user_id', userId);
    if (!error) return { deleted: true };
    if (!markSupabaseTablesBlocked(error)) throw new Error(error.message);
  }

  const store = ensureLocalHomeForUser(userId);
  store.rooms = store.rooms.filter((r) => !(r.id === roomId && r.user_id === userId));
  store.devices = store.devices.filter((d) => !(d.room_id === roomId && d.user_id === userId));
  writeLocalStore(store);
  return { deleted: true };
}

export async function createDevice(userId, { room_id, name, type, is_on = false, wattage_rating, properties = {} }) {
  if (!DEVICE_CATALOG[type]) {
    throw new Error(`Unsupported device type: ${type}`);
  }
  const now = new Date().toISOString();
  const base = {
    id: crypto.randomUUID(),
    user_id: userId,
    room_id,
    name: name.trim(),
    type,
    is_on: Boolean(is_on),
    wattage_rating: Number(wattage_rating || DEVICE_CATALOG[type].defaultWattage),
    properties: normalizeDeviceProperties(type, properties),
    last_active_at: now,
    updated_at: now,
    created_at: now,
  };
  base.status = deriveDeviceStatus(base);

  if (useSupabaseForUser(userId)) {
    const { data, error } = await supabaseAdmin.from('devices').insert(base).select().single();
    if (!error) return enrichDevice(data);
    if (!markSupabaseTablesBlocked(error)) throw new Error(error.message);
  }

  const store = ensureLocalHomeForUser(userId);
  const ownedRoom = store.rooms.find((r) => r.id === room_id && r.user_id === userId);
  if (!ownedRoom) {
    throw new Error('Room not found');
  }
  store.devices.push(base);
  writeLocalStore(store);
  return enrichDevice(base);
}

export async function updateDevice(userId, deviceId, patch) {
  const now = new Date().toISOString();

  if (useSupabaseForUser(userId)) {
    const { data: current, error: fetchErr } = await supabaseAdmin
      .from('devices')
      .select('*')
      .eq('id', deviceId)
      .eq('user_id', userId)
      .single();
    if (fetchErr && markSupabaseTablesBlocked(fetchErr)) {
      // fall through to local store
    } else if (fetchErr || !current) {
      throw new Error('Device not found');
    } else {
      const merged = {
        ...current,
        name: patch.name !== undefined ? patch.name.trim() : current.name,
        room_id: patch.room_id !== undefined ? patch.room_id : current.room_id,
        is_on: patch.is_on !== undefined ? Boolean(patch.is_on) : current.is_on,
        wattage_rating: patch.wattage_rating !== undefined ? Number(patch.wattage_rating) : current.wattage_rating,
        properties: patch.properties
          ? {
              ...current.properties,
              ...patch.properties,
              ...(patch.properties.bluetooth
                ? {
                    bluetooth: {
                      ...normalizeBluetoothState(current),
                      ...patch.properties.bluetooth,
                    },
                  }
                : {}),
            }
          : current.properties,
        last_active_at: patch.last_active_at || now,
        updated_at: now,
      };
      merged.status = deriveDeviceStatus(merged);

      const { data, error } = await supabaseAdmin
        .from('devices')
        .update({
          name: merged.name,
          room_id: merged.room_id,
          is_on: merged.is_on,
          wattage_rating: merged.wattage_rating,
          properties: merged.properties,
          status: merged.status,
          last_active_at: merged.last_active_at,
          updated_at: merged.updated_at,
        })
        .eq('id', deviceId)
        .eq('user_id', userId)
        .select()
        .single();
      if (!error) return enrichDevice(data);
      if (!markSupabaseTablesBlocked(error)) throw new Error(error.message);
    }
  }

  const store = ensureLocalHomeForUser(userId);
  const idx = store.devices.findIndex((d) => d.id === deviceId && d.user_id === userId);
  if (idx === -1) throw new Error('Device not found');
  const current = store.devices[idx];
  const merged = {
    ...current,
    name: patch.name !== undefined ? patch.name.trim() : current.name,
    room_id: patch.room_id !== undefined ? patch.room_id : current.room_id,
    is_on: patch.is_on !== undefined ? Boolean(patch.is_on) : current.is_on,
    wattage_rating: patch.wattage_rating !== undefined ? Number(patch.wattage_rating) : current.wattage_rating,
    properties: patch.properties
      ? {
          ...current.properties,
          ...patch.properties,
          ...(patch.properties.bluetooth
            ? {
                bluetooth: {
                  ...normalizeBluetoothState(current),
                  ...patch.properties.bluetooth,
                },
              }
            : {}),
        }
      : current.properties,
    last_active_at: patch.last_active_at || now,
    updated_at: now,
  };
  merged.status = deriveDeviceStatus(merged);
  store.devices[idx] = merged;
  writeLocalStore(store);
  return enrichDevice(merged);
}

export async function deleteDevice(userId, deviceId) {
  if (useSupabaseForUser(userId)) {
    const { error } = await supabaseAdmin.from('devices').delete().eq('id', deviceId).eq('user_id', userId);
    if (!error) return { deleted: true };
    if (!markSupabaseTablesBlocked(error)) throw new Error(error.message);
  }

  const store = ensureLocalHomeForUser(userId);
  store.devices = store.devices.filter((d) => !(d.id === deviceId && d.user_id === userId));
  writeLocalStore(store);
  return { deleted: true };
}

export async function createRule(userId, payload) {
  const rule = {
    id: crypto.randomUUID(),
    user_id: userId,
    name: payload.name.trim(),
    description: payload.description || '',
    enabled: payload.enabled !== undefined ? Boolean(payload.enabled) : true,
    trigger_type: payload.trigger_type || 'schedule',
    schedule_time: payload.schedule_time || null,
    days_of_week: payload.days_of_week || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    condition_json: payload.condition_json || {},
    action_json: payload.action_json || {},
    last_triggered_at: null,
    created_at: new Date().toISOString(),
  };

  if (useSupabaseForUser(userId)) {
    const { data, error } = await supabaseAdmin.from('automation_rules').insert(rule).select().single();
    if (!error) return data;
    if (!markSupabaseTablesBlocked(error)) throw new Error(error.message);
  }

  const store = ensureLocalHomeForUser(userId);
  store.automation_rules.push(rule);
  writeLocalStore(store);
  return rule;
}

export async function updateRule(userId, ruleId, patch) {
  if (useSupabaseForUser(userId)) {
    const { data, error } = await supabaseAdmin
      .from('automation_rules')
      .update(patch)
      .eq('id', ruleId)
      .eq('user_id', userId)
      .select()
      .single();
    if (!error) return data;
    if (!markSupabaseTablesBlocked(error)) throw new Error(error.message);
  }

  const store = ensureLocalHomeForUser(userId);
  const idx = store.automation_rules.findIndex((r) => r.id === ruleId && r.user_id === userId);
  if (idx === -1) throw new Error('Rule not found');
  store.automation_rules[idx] = { ...store.automation_rules[idx], ...patch };
  writeLocalStore(store);
  return store.automation_rules[idx];
}

export async function deleteRule(userId, ruleId) {
  if (useSupabaseForUser(userId)) {
    const { error } = await supabaseAdmin.from('automation_rules').delete().eq('id', ruleId).eq('user_id', userId);
    if (!error) return { deleted: true };
    if (!markSupabaseTablesBlocked(error)) throw new Error(error.message);
  }

  const store = ensureLocalHomeForUser(userId);
  store.automation_rules = store.automation_rules.filter((r) => !(r.id === ruleId && r.user_id === userId));
  writeLocalStore(store);
  return { deleted: true };
}

export async function appendActivityLog(userId, { device_id = null, room_name = null, actor = 'user', action, details = '' }) {
  const entry = {
    id: crypto.randomUUID(),
    user_id: userId,
    device_id,
    room_name,
    actor,
    action,
    details,
    created_at: new Date().toISOString(),
  };

  if (useSupabaseForUser(userId)) {
    const { data, error } = await supabaseAdmin.from('activity_logs').insert(entry).select().single();
    if (!error) return data;
    if (!markSupabaseTablesBlocked(error)) throw new Error(error.message);
  }

  const store = ensureLocalHomeForUser(userId);
  store.activity_logs.unshift(entry);
  store.activity_logs = store.activity_logs.slice(0, 300);
  writeLocalStore(store);
  return entry;
}

export async function appendEnergyLogs(entries) {
  if (!entries.length) return;
  const userId = entries[0]?.user_id;
  if (useSupabaseForUser(userId)) {
    const rows = entries.map(({ id: _ignored, ...rest }) => rest);
    const { error } = await supabaseAdmin.from('energy_logs').insert(rows);
    if (!error) return;
    if (!markSupabaseTablesBlocked(error)) return;
  }
  const store = readLocalStore();
  store.energy_logs.push(...entries);
  if (store.energy_logs.length > 8000) {
    store.energy_logs = store.energy_logs.slice(-6000);
  }
  writeLocalStore(store);
}

export async function getEnergyLogs(userId, sinceIso) {
  if (useSupabaseForUser(userId)) {
    const { data, error } = await supabaseAdmin
      .from('energy_logs')
      .select('*')
      .eq('user_id', userId)
      .gte('recorded_at', sinceIso)
      .order('recorded_at', { ascending: true });
    if (!error) return data || [];
    if (!markSupabaseTablesBlocked(error)) throw new Error(error.message);
  }

  const store = ensureLocalHomeForUser(userId);
  const cutoff = new Date(sinceIso).getTime();
  return store.energy_logs
    .filter((e) => e.user_id === userId && new Date(e.recorded_at).getTime() >= cutoff)
    .sort((a, b) => new Date(a.recorded_at) - new Date(b.recorded_at));
}

export function listLocalActiveUserIds() {
  const store = readLocalStore();
  return Object.keys(store.profiles);
}
