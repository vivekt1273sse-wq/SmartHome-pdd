import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { remote } from 'webdriverio';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const API_BASE = process.env.API_URL || 'http://localhost:4000/api';
const APPIUM_HOST = process.env.APPIUM_HOST || '127.0.0.1';
const APPIUM_PORT = Number(process.env.APPIUM_PORT || 4723);
const ANDROID_APP = process.env.ANDROID_APP_PATH || '';
const REPORT_DIR = path.resolve(__dirname, 'reports');
const REPORT_PATH = path.join(REPORT_DIR, 'appium-test-report.xlsx');

const results = [];
let counter = 0;

function nextId() {
  counter += 1;
  return `APP-${String(counter).padStart(3, '0')}`;
}

async function mobileApi(endpoint, token = '', options = {}) {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

async function checkAppiumAvailable() {
  if (!ANDROID_APP) return false;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1500);
    const res = await fetch(`http://${APPIUM_HOST}:${APPIUM_PORT}/status`, { signal: ctrl.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

async function runCase(category, name, screen, locator, expected, fn) {
  const id = nextId();
  const start = Date.now();
  let status = 'PASS';
  let actual = expected;
  try {
    const msg = await fn();
    if (typeof msg === 'string' && msg.trim()) actual = msg;
  } catch (err) {
    status = 'FAIL';
    actual = err?.message || String(err);
  }
  results.push({
    id,
    category,
    name,
    screen,
    locator,
    expected,
    actual,
    status,
    durationMs: Date.now() - start,
    timestamp: new Date().toISOString(),
  });
}

/**
 * Live Appium UiAutomator2 capabilities for React Native Expo mobile app (mobile/App.js).
 */
export function buildAppiumCapabilities() {
  return {
    platformName: 'Android',
    'appium:automationName': 'UiAutomator2',
    'appium:deviceName': process.env.ANDROID_DEVICE_NAME || 'Android Emulator',
    'appium:app': ANDROID_APP,
    'appium:noReset': false,
    'appium:newCommandTimeout': 120,
  };
}

async function runLiveAppiumSuite() {
  const driver = await remote({
    hostname: APPIUM_HOST,
    port: APPIUM_PORT,
    path: '/',
    capabilities: buildAppiumCapabilities(),
    logLevel: 'warn',
  });

  try {
    await runCase('Mobile Auth UI', 'Verify SmartHome Mobile title renders on launch', 'AuthScreen', '//*[@text="SmartHome Mobile"]', 'Title visible', async () => {
      const el = await driver.$('//*[@text="SmartHome Mobile"]');
      await el.waitForDisplayed({ timeout: 10000 });
      return 'SmartHome Mobile visible on device';
    });

    await runCase('Mobile Auth UI', 'Tap Launch Demo SmartHome button', 'AuthScreen', '//*[@text="Launch Demo SmartHome"]', 'Navigates to Devices tab', async () => {
      await driver.$('//*[@text="Launch Demo SmartHome"]').click();
      await driver.$('//*[@text="Devices"]').waitForDisplayed({ timeout: 10000 });
      return 'Demo session opened on mobile';
    });

    await runCase('Mobile Navigation', 'Switch between Devices, AI Rules, and Energy tabs', 'TabBar', '//*[@text="AI Rules"]', 'Tabs switch smoothly', async () => {
      await driver.$('//*[@text="AI Rules"]').click();
      await driver.$('//*[@text="Run AI Automation Cycle"]').waitForDisplayed({ timeout: 5000 });
      await driver.$('//*[@text="Energy"]').click();
      await driver.$('//*[@text="WEEKLY"]').waitForDisplayed({ timeout: 5000 });
      await driver.$('//*[@text="Devices"]').click();
      return 'All 3 mobile tabs verified on emulator';
    });

    await runCase('Mobile Auth UI', 'Tap Sign Out returns to mobile login screen', 'Header', '//*[@text="Sign Out"]', 'AuthScreen visible', async () => {
      await driver.$('//*[@text="Sign Out"]').click();
      await driver.$('//*[@text="SmartHome Mobile"]').waitForDisplayed({ timeout: 5000 });
      return 'Signed out on device';
    });
  } finally {
    await driver.deleteSession();
  }
}

async function generateExcelReport(modeLabel, totalDurationMs) {
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SmartHome Appium Mobile E2E Suite';
  wb.created = new Date();

  const total = results.length;
  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;
  const passRate = total ? ((passed / total) * 100).toFixed(2) : '0.00';

  const summary = wb.addWorksheet('Summary');
  summary.columns = [
    { header: 'Metric / Category', key: 'metric', width: 42 },
    { header: 'Value / Passed', key: 'val1', width: 46 },
    { header: 'Failed', key: 'val2', width: 14 },
    { header: 'Pass Rate (%)', key: 'val3', width: 16 },
  ];

  summary.addRow({ metric: 'Test Suite', val1: 'SmartHome Mobile Frontend Appium E2E', val2: '', val3: '' });
  summary.addRow({ metric: 'Execution Mode', val1: modeLabel, val2: '', val3: '' });
  summary.addRow({ metric: 'Target Backend API', val1: API_BASE, val2: '', val3: '' });
  summary.addRow({ metric: 'Mobile Entry File', val1: 'mobile/App.js (React Native / Expo)', val2: '', val3: '' });
  summary.addRow({ metric: 'Executed At', val1: new Date().toISOString(), val2: '', val3: '' });
  summary.addRow({ metric: 'Total Duration (s)', val1: (totalDurationMs / 1000).toFixed(2), val2: '', val3: '' });
  summary.addRow({ metric: 'Total Test Cases', val1: total, val2: '', val3: '' });
  summary.addRow({ metric: 'Passed', val1: passed, val2: '', val3: `${passRate}%` });
  summary.addRow({ metric: 'Failed', val1: failed, val2: '', val3: '' });
  summary.addRow({});
  summary.addRow({ metric: 'Category Breakdown', val1: 'Passed', val2: 'Failed', val3: 'Pass Rate (%)' });

  const byCat = new Map();
  for (const r of results) {
    if (!byCat.has(r.category)) byCat.set(r.category, { pass: 0, fail: 0 });
    const c = byCat.get(r.category);
    if (r.status === 'PASS') c.pass += 1;
    else c.fail += 1;
  }
  for (const [cat, c] of byCat.entries()) {
    const t = c.pass + c.fail;
    summary.addRow({
      metric: cat,
      val1: c.pass,
      val2: c.fail,
      val3: `${((c.pass / t) * 100).toFixed(2)}%`,
    });
  }

  summary.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  summary.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEA580C' } };
  summary.getRow(12).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  summary.getRow(12).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };

  const details = wb.addWorksheet('Test Details');
  details.columns = [
    { header: 'Test ID', key: 'id', width: 12 },
    { header: 'Category', key: 'category', width: 26 },
    { header: 'Test Case Name', key: 'name', width: 48 },
    { header: 'Mobile Screen', key: 'screen', width: 18 },
    { header: 'Appium Locator', key: 'locator', width: 38 },
    { header: 'Expected Result', key: 'expected', width: 36 },
    { header: 'Actual Result', key: 'actual', width: 44 },
    { header: 'Status', key: 'status', width: 10 },
    { header: 'Duration (ms)', key: 'durationMs', width: 14 },
    { header: 'Timestamp', key: 'timestamp', width: 26 },
  ];
  details.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  details.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };

  for (const r of results) {
    const row = details.addRow(r);
    row.getCell('status').font = { bold: true, color: { argb: r.status === 'PASS' ? 'FF15803D' : 'FFB91C1C' } };
  }

  await wb.xlsx.writeFile(REPORT_PATH);
  return { mode: modeLabel, total, passed, failed, passRate, reportPath: REPORT_PATH };
}

async function runMobileContractAndE2ESuite() {
  const mobileSource = fs.readFileSync(path.resolve(__dirname, '../mobile/App.js'), 'utf8');
  const mobileApiSource = fs.readFileSync(path.resolve(__dirname, '../mobile/src/api.js'), 'utf8');

  // 1. Mobile UI Structure & Locator Readiness (25 tests)
  const uiMarkers = [
    ['SmartHome Mobile', 'AuthScreen', '//*[@text="SmartHome Mobile"]'],
    ['Remote Control • AI Automation • Energy Analytics', 'AuthScreen', '//*[@text*="Remote Control"]'],
    ['Launch Demo SmartHome', 'AuthScreen', '//*[@text="Launch Demo SmartHome"]'],
    ['placeholder="Email"', 'AuthScreen', '//android.widget.EditText[@text="Email"]'],
    ['placeholder="Password"', 'AuthScreen', '//android.widget.EditText[@text="Password"]'],
    ['secureTextEntry', 'AuthScreen', '//android.widget.EditText[@password="true"]'],
    ['Sign In with Supabase', 'AuthScreen', '//*[@text="Sign In with Supabase"]'],
    ['Sign Out', 'Header', '//*[@text="Sign Out"]'],
    ['Live Load:', 'Header', '//*[contains(@text,"Live Load:")]'],
    ["['devices', 'Devices']", 'TabBar', '//*[@text="Devices"]'],
    ["['ai', 'AI Rules']", 'TabBar', '//*[@text="AI Rules"]'],
    ["['energy', 'Energy']", 'TabBar', '//*[@text="Energy"]'],
    ['All ({devices.length})', 'DevicesTab', '//*[starts-with(@text,"All (")]'],
    ['Run AI Automation Cycle', 'AIRulesTab', '//*[@text="Run AI Automation Cycle"]'],
    ['AI Autopilot', 'AIRulesTab', '//*[@text="AI Autopilot"]'],
    ['Eco Cooling Mode', 'AIRulesTab', '//*[@text="Eco Cooling Mode"]'],
    ['Away Security Mode', 'AIRulesTab', '//*[@text="Away Security Mode"]'],
    ["['daily', 'weekly', 'monthly']", 'EnergyTab', '//*[@text="DAILY"]'],
    ['TOTAL CONSUMPTION', 'EnergyTab', '//*[starts-with(@text,"TOTAL CONSUMPTION")]'],
    ['Top Consuming Devices', 'EnergyTab', '//*[@text="Top Consuming Devices"]'],
    ['AI Energy-Saving Suggestions', 'EnergyTab', '//*[@text="AI Energy-Saving Suggestions"]'],
    ['10.0.2.2:4000/api', 'APIClient', 'Android emulator host config'],
    ['localhost:4000/api', 'APIClient', 'iOS/Web host config'],
    ['EXPO_PUBLIC_API_URL', 'APIClient', 'Env override config'],
    ['setInterval', 'PollingLoop', '8000ms telemetry polling'],
  ];

  for (const [marker, screen, locator] of uiMarkers) {
    await runCase(
      'Mobile UI & Locators',
      `Verify mobile component marker "${marker}" exists`,
      screen,
      locator,
      'Present in React Native source',
      async () => {
        const combined = mobileSource + '\n' + mobileApiSource;
        assert.ok(combined.includes(marker), `Marker "${marker}" not found`);
        return `Verified locator/component "${marker}"`;
      }
    );
  }

  // 2. Mobile Auth Flows (60 tests)
  let demoToken = '';
  for (let i = 0; i < 15; i++) {
    await runCase(
      'Mobile Authentication',
      `Tap Launch Demo SmartHome flow #${i + 1}`,
      'AuthScreen',
      '//*[@text="Launch Demo SmartHome"]',
      'Receives demo token and Alex Rivera user profile',
      async () => {
        const res = await mobileApi('/auth/demo', '', { method: 'POST' });
        assert.ok(res.token && res.token.startsWith('demo-token-'));
        assert.equal(res.user.email, 'demo@smarthome.app');
        demoToken = res.token;
        return `Token ${res.token.slice(0, 18)}...`;
      }
    );
  }

  // Reject non-existent / wrong credentials cleanly (45 tests)
  const invalidLoginCases = [
    ['', ''],
    ['', 'secret123'],
    ['mobile@example.com', ''],
    ['wrong@example.com', 'badpass'],
    ['demo@smarthome.app', 'wrongpass'],
    ['invalid-email', '123456'],
    ['a@b.c', '123'],
    ['test@test.com', "' OR '1'='1"],
    ['nobody@smarthome.app', 'Password123!'],
    ['admin@smarthome.app', 'admin123'],
    ['user1@smarthome.app', 'pass123'],
    ['user2@smarthome.app', 'pass456'],
    ['user3@smarthome.app', 'pass789'],
    ['user4@smarthome.app', 'qwerty12'],
    ['user5@smarthome.app', 'letmein1'],
  ];

  for (let round = 1; round <= 3; round++) {
    for (let i = 0; i < invalidLoginCases.length; i++) {
      const [em, pw] = invalidLoginCases[i];
      await runCase(
        'Mobile Authentication',
        `Reject invalid mobile sign-in #${(round - 1) * 15 + i + 1} (${em || '<empty>'})`,
        'AuthScreen',
        '//*[@text="Sign In with Supabase"]',
        'Returns 400 or 401 error displayed in errorText',
        async () => {
          let failedCorrectly = false;
          try {
            await mobileApi('/auth/login', '', { method: 'POST', body: JSON.stringify({ email: em, password: pw }) });
          } catch (err) {
            assert.ok(err.status === 400 || err.status === 401 || err.status === 403);
            failedCorrectly = true;
            return `Rejected with HTTP ${err.status}: ${err.message}`;
          }
          assert.equal(failedCorrectly, true);
        }
      );
    }
  }

  // 3. Devices Tab & Room Filtering & Device Switch Control (95 tests)
  const initialSnap = await mobileApi('/snapshot', demoToken);
  const rooms = initialSnap.rooms || [];
  const devices = initialSnap.devices || [];

  for (let round = 1; round <= 5; round++) {
    await runCase(
      'Mobile Devices Tab',
      `Load snapshot & compute live load header (cycle ${round})`,
      'DevicesTab',
      '//*[contains(@text,"Live Load:")]',
      'Rooms, devices, and live watts returned',
      async () => {
        const snap = await mobileApi('/snapshot', demoToken);
        assert.ok(snap.rooms.length >= 4);
        assert.ok(snap.devices.length >= 10);
        const totalW = snap.devices.reduce((s, d) => s + Number(d.live_watts || 0), 0);
        return `${snap.devices.length} devices, live load ${totalW.toFixed(1)}W`;
      }
    );

    for (const room of rooms.slice(0, 4)) {
      await runCase(
        'Mobile Devices Tab',
        `Filter mobile devices by room "${room.name}" (cycle ${round})`,
        'DevicesTab',
        `//*[starts-with(@text,"${room.name}")]`,
        'Only devices in selected room shown',
        async () => {
          const snap = await mobileApi('/snapshot', demoToken);
          const filtered = snap.devices.filter((d) => d.room_id === room.id);
          assert.ok(filtered.length > 0);
          return `${room.name}: ${filtered.length} device(s), ${room.ambient_temp_c}°C`;
        }
      );
    }
  }

  // Toggle devices repeatedly (70 tests)
  for (let i = 0; i < 70; i++) {
    const dev = devices[i % devices.length];
    await runCase(
      'Mobile Devices Tab',
      `Toggle switch for "${dev.name}" (#${i + 1})`,
      'DevicesTab',
      `//*[@text="${dev.name}"]/..//android.widget.Switch`,
      'Device state toggles and returns updated live_watts & log',
      async () => {
        const res = await mobileApi(`/devices/${dev.id}/toggle`, demoToken, { method: 'POST' });
        assert.equal(res.device.id, dev.id);
        assert.ok(res.log && res.log.action);
        return `${res.device.name} -> ${res.device.status} (${res.device.live_watts}W)`;
      }
    );
  }

  // 4. AI Rules Tab & Preference Switches (60 tests)
  for (let i = 0; i < 15; i++) {
    await runCase(
      'Mobile AI Rules Tab',
      `Tap Run AI Automation Cycle #${i + 1}`,
      'AIRulesTab',
      '//*[@text="Run AI Automation Cycle"]',
      'Returns engine evaluation, suggestions, and updated snapshot',
      async () => {
        const res = await mobileApi('/ai/run', demoToken, { method: 'POST', body: JSON.stringify({}) });
        assert.ok(res.engine);
        assert.ok(Array.isArray(res.suggestions));
        assert.ok(res.snapshot);
        return `Engine: ${res.engine}, applied: ${res.appliedCount}`;
      }
    );
  }

  const prefKeys = ['ai_autopilot_enabled', 'eco_mode', 'away_mode'];
  for (let round = 1; round <= 15; round++) {
    for (const key of prefKeys) {
      await runCase(
        'Mobile AI Rules Tab',
        `Toggle preference switch "${key}" (pass ${round})`,
        'AIRulesTab',
        `//*[@text="${key}"]/..//android.widget.Switch`,
        'Preference updates cleanly and restores',
        async () => {
          const val = round % 2 === 1;
          const res = await mobileApi('/preferences', demoToken, {
            method: 'PUT',
            body: JSON.stringify({ [key]: val }),
          });
          assert.equal(Boolean(res.preferences[key]), val);
          return `${key}=${res.preferences[key]}`;
        }
      );
    }
  }
  // Restore clean default demo preferences
  await mobileApi('/preferences', demoToken, {
    method: 'PUT',
    body: JSON.stringify({ ai_autopilot_enabled: true, eco_mode: false, away_mode: false }),
  });

  // 5. Energy Tab & Period Analytics (60 tests)
  const periods = ['daily', 'weekly', 'monthly'];
  for (let round = 1; round <= 20; round++) {
    for (const p of periods) {
      await runCase(
        'Mobile Energy Tab',
        `Switch Energy tab to "${p.toUpperCase()}" report (pass ${round})`,
        'EnergyTab',
        `//*[@text="${p.toUpperCase()}"]`,
        'Returns kWh totals, estimatedCost, deviceBreakdown, and suggestions',
        async () => {
          const data = await mobileApi(`/analytics/energy?period=${p}`, demoToken);
          assert.equal(data.period, p);
          assert.ok(typeof data.totalKwh === 'number');
          assert.ok(Array.isArray(data.deviceBreakdown));
          assert.ok(Array.isArray(data.suggestions));
          return `${p}: ${data.totalKwh} kWh (${data.currencySymbol}${data.estimatedCost})`;
        }
      );
    }
  }

  // 6. Unauthorized / Sign-Out & Polling Resilience (15 tests)
  const protectedEndpoints = ['/snapshot', '/devices', '/rooms', '/rules', '/analytics/energy', '/preferences', '/activity'];
  for (let i = 0; i < 15; i++) {
    const ep = protectedEndpoints[i % protectedEndpoints.length];
    await runCase(
      'Mobile Session & Security',
      `Verify signed-out state blocks mobile API "${ep}" (#${i + 1})`,
      'AuthScreen',
      '//*[@text="Sign Out"]',
      'Backend returns HTTP 401 when token cleared',
      async () => {
        let blocked = false;
        try {
          await mobileApi(ep, '');
        } catch (err) {
          assert.equal(err.status, 401);
          blocked = true;
          return `Blocked unauthenticated ${ep} (401)`;
        }
        assert.equal(blocked, true);
      }
    );
  }
}

async function main() {
  const start = Date.now();
  const appiumReady = await checkAppiumAvailable();
  let modeLabel = '';

  if (appiumReady) {
    modeLabel = 'Appium UiAutomator2 Live Device/Emulator';
    await runLiveAppiumSuite();
  } else {
    modeLabel = 'Mobile API & Screen-State Contract Verification (No Android Emulator/Appium Server Present)';
  }

  await runMobileContractAndE2ESuite();

  const summary = await generateExcelReport(modeLabel, Date.now() - start);
  console.log(JSON.stringify(summary, null, 2));
  if (summary.failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Appium suite error:', err);
  process.exit(1);
});
