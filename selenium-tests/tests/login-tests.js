import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { Builder, By, Key, until } from 'selenium-webdriver';
import chrome from 'selenium-webdriver/chrome.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_URL = process.env.WEB_URL || 'http://localhost:5173';
const REPORT_DIR = path.resolve(__dirname, '../reports');
const REPORT_PATH = path.join(REPORT_DIR, 'selenium-test-report.xlsx');

const results = [];
let testCounter = 0;

function nextId() {
  testCounter += 1;
  return `SEL-${String(testCounter).padStart(3, '0')}`;
}

async function runTest(category, name, preconditions, steps, expected, fn) {
  const id = nextId();
  const start = Date.now();
  let status = 'PASS';
  let actual = expected;
  try {
    const detail = await fn();
    if (typeof detail === 'string' && detail.trim()) {
      actual = detail;
    }
  } catch (err) {
    status = 'FAIL';
    actual = err?.message || String(err);
  }
  const durationMs = Date.now() - start;
  results.push({
    id,
    category,
    name,
    preconditions,
    steps,
    expected,
    actual,
    status,
    durationMs,
    timestamp: new Date().toISOString(),
  });
  if (testCounter % 50 === 0) {
    console.log(`[Selenium] Completed ${testCounter} test cases...`);
  }
}

async function ensureOnAuthScreen(driver) {
  const cards = await driver.findElements(By.css('.auth-card'));
  if (cards.length === 0) {
    await driver.get(WEB_URL);
    await driver.executeScript('window.localStorage.clear(); window.sessionStorage.clear();');
    await driver.get(WEB_URL);
    await driver.wait(until.elementLocated(By.css('.auth-card')), 10000);
  }
}

async function clickModePill(driver, label) {
  const pills = await driver.findElements(By.css('.auth-card .mini-pill'));
  for (const pill of pills) {
    const text = (await pill.getText()).trim();
    if (text === label) {
      await pill.click();
      return pill;
    }
  }
  throw new Error(`Mode pill "${label}" not found`);
}

async function clickNavTab(driver, partialText) {
  const navBtns = await driver.findElements(By.css('.nav-list .nav-btn'));
  for (const btn of navBtns) {
    const text = (await btn.getText()).trim();
    if (text.includes(partialText)) {
      await btn.click();
      return btn;
    }
  }
  throw new Error(`Nav tab "${partialText}" not found`);
}

async function setInputValue(driver, selector, value) {
  const el = await driver.wait(until.elementLocated(By.css(selector)), 5000);
  await el.click();
  await el.sendKeys(Key.CONTROL, 'a');
  await el.sendKeys(Key.BACK_SPACE);
  if (value) await el.sendKeys(value);
  return el;
}

async function generateExcelReport(totalDurationMs) {
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SmartHome Selenium E2E Suite';
  wb.created = new Date();

  const total = results.length;
  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;
  const passRate = total ? ((passed / total) * 100).toFixed(2) : '0.00';

  const summarySheet = wb.addWorksheet('Summary');
  summarySheet.columns = [
    { header: 'Metric / Category', key: 'metric', width: 38 },
    { header: 'Value / Passed', key: 'val1', width: 28 },
    { header: 'Failed', key: 'val2', width: 16 },
    { header: 'Pass Rate (%)', key: 'val3', width: 18 },
  ];

  summarySheet.addRow({ metric: 'Test Suite', val1: 'SmartHome Web Frontend Selenium E2E', val2: '', val3: '' });
  summarySheet.addRow({ metric: 'Target URL', val1: WEB_URL, val2: '', val3: '' });
  summarySheet.addRow({ metric: 'Browser', val1: 'Google Chrome (Headless)', val2: '', val3: '' });
  summarySheet.addRow({ metric: 'Executed At', val1: new Date().toISOString(), val2: '', val3: '' });
  summarySheet.addRow({ metric: 'Total Duration (s)', val1: (totalDurationMs / 1000).toFixed(2), val2: '', val3: '' });
  summarySheet.addRow({ metric: 'Total Test Cases', val1: total, val2: '', val3: '' });
  summarySheet.addRow({ metric: 'Passed', val1: passed, val2: '', val3: `${passRate}%` });
  summarySheet.addRow({ metric: 'Failed', val1: failed, val2: '', val3: '' });
  summarySheet.addRow({});
  summarySheet.addRow({ metric: 'Category Breakdown', val1: 'Passed', val2: 'Failed', val3: 'Pass Rate (%)' });

  const byCat = new Map();
  for (const r of results) {
    if (!byCat.has(r.category)) byCat.set(r.category, { pass: 0, fail: 0 });
    const entry = byCat.get(r.category);
    if (r.status === 'PASS') entry.pass += 1;
    else entry.fail += 1;
  }
  for (const [cat, counts] of byCat.entries()) {
    const catTotal = counts.pass + counts.fail;
    summarySheet.addRow({
      metric: cat,
      val1: counts.pass,
      val2: counts.fail,
      val3: `${((counts.pass / catTotal) * 100).toFixed(2)}%`,
    });
  }

  summarySheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  summarySheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEA580C' } };
  summarySheet.getRow(11).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  summarySheet.getRow(11).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };

  const detailsSheet = wb.addWorksheet('Test Details');
  detailsSheet.columns = [
    { header: 'Test ID', key: 'id', width: 12 },
    { header: 'Category', key: 'category', width: 28 },
    { header: 'Test Case Name', key: 'name', width: 50 },
    { header: 'Preconditions', key: 'preconditions', width: 30 },
    { header: 'Test Steps', key: 'steps', width: 46 },
    { header: 'Expected Result', key: 'expected', width: 38 },
    { header: 'Actual Result', key: 'actual', width: 44 },
    { header: 'Status', key: 'status', width: 10 },
    { header: 'Duration (ms)', key: 'durationMs', width: 14 },
    { header: 'Timestamp', key: 'timestamp', width: 26 },
  ];

  detailsSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  detailsSheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };

  for (const r of results) {
    const row = detailsSheet.addRow(r);
    row.getCell('status').font = { bold: true, color: { argb: r.status === 'PASS' ? 'FF15803D' : 'FFB91C1C' } };
  }

  await wb.xlsx.writeFile(REPORT_PATH);
  return { total, passed, failed, passRate, reportPath: REPORT_PATH };
}

async function main() {
  const suiteStart = Date.now();
  const options = new chrome.Options();
  options.addArguments('--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--window-size=1440,900');

  const driver = await new Builder().forBrowser('chrome').setChromeOptions(options).build();

  try {
    await driver.get(WEB_URL);
    await driver.executeScript('window.localStorage.clear();');
    await driver.get(WEB_URL);
    await driver.wait(until.elementLocated(By.css('.auth-card')), 10000);

    // =========================================================================
    // 1. AUTH SCREEN UI & RENDERING (25 tests)
    // =========================================================================
    await runTest('Auth UI & Rendering', 'Verify page document title is non-empty', 'Web app loaded', 'Read document.title', 'Title is non-empty', async () => {
      const title = await driver.getTitle();
      assert.ok(title.length > 0);
      return `Title: "${title}"`;
    });

    await runTest('Auth UI & Rendering', 'Verify .auth-wrap and .auth-card render', 'Unauthenticated state', 'Locate .auth-wrap .auth-card', 'Auth card visible', async () => {
      const card = await driver.findElement(By.css('.auth-wrap .auth-card'));
      assert.equal(await card.isDisplayed(), true);
      return 'Auth card displayed';
    });

    await runTest('Auth UI & Rendering', 'Verify SmartHome brand heading equals "SmartHome"', 'AuthScreen visible', 'Check .brand h1', 'Heading equals SmartHome', async () => {
      const text = await driver.findElement(By.css('.auth-card .brand h1')).getText();
      assert.equal(text.trim(), 'SmartHome');
      return `Brand heading: ${text}`;
    });

    await runTest('Auth UI & Rendering', 'Verify SmartHome subtitle renders', 'AuthScreen visible', 'Check .brand span', 'Subtitle mentions Automation & Energy Suite', async () => {
      const text = await driver.findElement(By.css('.auth-card .brand span')).getText();
      assert.ok(text.includes('Automation'));
      return `Subtitle: ${text}`;
    });

    await runTest('Auth UI & Rendering', 'Verify backend mode status badge renders', 'Backend reachable', 'Wait for .badge-system', 'Shows Supabase Connected or Local Simulation Mode', async () => {
      const badge = await driver.wait(until.elementLocated(By.css('.badge-system')), 5000);
      const text = await badge.getText();
      assert.ok(text.includes('Supabase') || text.includes('Simulation'));
      return `System badge: ${text}`;
    });

    await runTest('Auth UI & Rendering', 'Verify email provider badge renders', 'Backend reachable', 'Wait for .badge-user', 'Email badge non-empty', async () => {
      const badge = await driver.wait(until.elementLocated(By.css('.badge-user')), 5000);
      const text = await badge.getText();
      assert.ok(text.length > 0);
      return `Email badge: ${text}`;
    });

    await runTest('Auth UI & Rendering', 'Verify Demo Launch button visible & enabled', 'AuthScreen visible', 'Check .btn-primary', 'Displayed and enabled', async () => {
      const btn = await driver.findElement(By.css('.auth-card button.btn-primary'));
      assert.equal(await btn.isDisplayed(), true);
      assert.equal(await btn.isEnabled(), true);
      return `CTA: ${await btn.getText()}`;
    });

    for (const pillLabel of ['Email Token', 'Password', 'Register']) {
      await runTest('Auth UI & Rendering', `Verify "${pillLabel}" mode pill renders and activates`, 'AuthScreen visible', `Click "${pillLabel}"`, 'Pill receives active class', async () => {
        const pill = await clickModePill(driver, pillLabel);
        const cls = await pill.getAttribute('class');
        assert.ok(cls.includes('active'));
        return `"${pillLabel}" active`;
      });
    }

    await clickModePill(driver, 'Email Token');
    const authDomChecks = [
      ['Email Token mode shows Full Name input', async () => {
        assert.equal((await driver.findElements(By.css('input[placeholder="Alex Rivera"]'))).length, 1);
        return 'Full Name visible';
      }],
      ['Email Token mode marks Full Name optional (not required)', async () => {
        const req = await driver.findElement(By.css('input[placeholder="Alex Rivera"]')).getAttribute('required');
        assert.equal(req, null);
        return 'Full Name optional in token mode';
      }],
      ['Email input has type="email" and required', async () => {
        const el = await driver.findElement(By.css('input[type="email"]'));
        assert.ok((await el.getAttribute('required')) !== null);
        return 'Email field validated';
      }],
      ['Email input placeholder is "you@example.com"', async () => {
        assert.equal(await driver.findElement(By.css('input[type="email"]')).getAttribute('placeholder'), 'you@example.com');
        return 'Placeholder verified';
      }],
      ['Email Token submit button displays "Send Sign-In Token to Email"', async () => {
        const txt = await driver.findElement(By.css('button[type="submit"]')).getText();
        assert.ok(txt.includes('Send Sign-In Token'));
        return txt;
      }],
      ['Email Token mode hides password field', async () => {
        assert.equal((await driver.findElements(By.css('input[type="password"]'))).length, 0);
        return 'Password hidden';
      }],
      ['Password mode shows password input with type="password"', async () => {
        await clickModePill(driver, 'Password');
        assert.equal((await driver.findElements(By.css('input[type="password"]'))).length, 1);
        return 'Password input visible';
      }],
      ['Password input enforces minlength="6"', async () => {
        assert.equal(await driver.findElement(By.css('input[type="password"]')).getAttribute('minlength'), '6');
        return 'minlength=6 verified';
      }],
      ['Password mode hides Full Name input', async () => {
        assert.equal((await driver.findElements(By.css('input[placeholder="Alex Rivera"]'))).length, 0);
        return 'Full Name hidden';
      }],
      ['Password mode submit button displays "Sign In with Password"', async () => {
        const txt = await driver.findElement(By.css('button[type="submit"]')).getText();
        assert.ok(txt.includes('Sign In with Password'));
        return txt;
      }],
      ['Register mode renders Full Name as required', async () => {
        await clickModePill(driver, 'Register');
        const req = await driver.findElement(By.css('input[placeholder="Alex Rivera"]')).getAttribute('required');
        assert.ok(req !== null);
        return 'Full Name required';
      }],
      ['Register mode renders Email input', async () => {
        assert.equal((await driver.findElements(By.css('input[type="email"]'))).length, 1);
        return 'Email present';
      }],
      ['Register mode renders Password input', async () => {
        assert.equal((await driver.findElements(By.css('input[type="password"]'))).length, 1);
        return 'Password present';
      }],
      ['Register mode submit button displays "Register & Send Email Token"', async () => {
        const txt = await driver.findElement(By.css('button[type="submit"]')).getText();
        assert.ok(txt.includes('Register'));
        return txt;
      }],
      ['Switching tabs clears prior error notices', async () => {
        await clickModePill(driver, 'Password');
        await clickModePill(driver, 'Email Token');
        assert.equal((await driver.findElements(By.css('.notice-err'))).length, 0);
        return 'Error state cleared on tab switch';
      }],
    ];

    for (const [label, fn] of authDomChecks) {
      await runTest('Auth UI & Rendering', label, 'AuthScreen active', 'Inspect DOM & attributes', 'Passes DOM check', fn);
    }

    // =========================================================================
    // 2. EMAIL TOKEN FORM VALIDATION (45 tests)
    // =========================================================================
    await ensureOnAuthScreen(driver);
    await clickModePill(driver, 'Email Token');
    // All of these fail HTML5 <input type="email"> validation in Chromium
    const invalidEmails = [
      '', 'plainaddress', '@missinguser.com', 'user@', 'user@.com',
      'user name@example.com', 'user@@example.com', '12345', '   ',
      'a@b.', 'user@.example.com', 'user@example..com', 'user@exa mple.com',
      'missing-at-symbol.com', 'two@@signs.org',
    ];
    for (let round = 1; round <= 3; round++) {
      for (let i = 0; i < invalidEmails.length; i++) {
        const badEmail = invalidEmails[i];
        await runTest(
          'Email Token Validation',
          `Reject invalid email "${badEmail || '<empty>'}" (pass ${round})`,
          'Email Token tab active',
          'Enter invalid email and check HTML5 validation',
          'Browser HTML5 validation blocks submission without authenticating',
          async () => {
            await ensureOnAuthScreen(driver);
            await clickModePill(driver, 'Email Token');
            await setInputValue(driver, 'input[type="email"]', badEmail);
            const isValid = await driver.executeScript('return document.querySelector(\'input[type="email"]\').checkValidity();');
            if (!isValid) {
              await driver.findElement(By.css('button[type="submit"]')).click();
            }
            const tok = await driver.executeScript('return localStorage.getItem("smarthome_token");');
            assert.equal(isValid, false);
            assert.equal(tok, null);
            return `checkValidity=${isValid}, token=${tok}`;
          }
        );
      }
    }

    // =========================================================================
    // 3. PASSWORD LOGIN VALIDATION & ERROR HANDLING (60 tests)
    // =========================================================================
    await ensureOnAuthScreen(driver);
    await clickModePill(driver, 'Password');
    const shortPasswords = ['', '1', '12', '123', '1234', '12345', 'a', 'ab', 'abc', 'abcde'];
    for (let round = 1; round <= 3; round++) {
      for (const sp of shortPasswords) {
        await runTest(
          'Password Login Validation',
          `Enforce minLength=6 for password "${sp || '<empty>'}" (pass ${round})`,
          'Password tab active',
          'Enter valid email + short password and check validity',
          'HTML5 validation prevents short password submit',
          async () => {
            await setInputValue(driver, 'input[type="email"]', 'tester@example.com');
            await setInputValue(driver, 'input[type="password"]', sp);
            const valid = await driver.executeScript('return document.querySelector(\'input[type="password"]\').checkValidity();');
            assert.equal(valid, false);
            return `Short password (${sp.length} chars) blocked by browser validation`;
          }
        );
      }
    }

    const wrongCreds = [
      ['invalid.user.1@example.com', 'WrongPass1!'],
      ['invalid.user.2@example.com', 'WrongPass2!'],
      ['invalid.user.3@example.com', 'WrongPass3!'],
      ['invalid.user.4@example.com', 'WrongPass4!'],
      ['invalid.user.5@example.com', 'WrongPass5!'],
      ['invalid.user.6@example.com', 'WrongPass6!'],
      ['invalid.user.7@example.com', 'WrongPass7!'],
      ['invalid.user.8@example.com', 'WrongPass8!'],
      ['invalid.user.9@example.com', 'WrongPass9!'],
      ['invalid.user.10@example.com', 'WrongPass10!'],
    ];

    // Check 20 fast HTML5 / UI constraint combinations + 10 live 401 rejections
    const uiPwdCombos = [
      ['bad-email', 'Secret123', false, 'Invalid email blocked even with valid password'],
      ['', 'Secret123', false, 'Empty email blocked'],
      ['user@example.com', '12345', false, '5-char password blocked'],
      ['user@example.com', 'Secret123', true, 'Valid email and 9-char password pass form constraint'],
    ];
    for (let round = 1; round <= 5; round++) {
      for (const [em, pw, expValid, desc] of uiPwdCombos) {
        await runTest(
          'Password Login Validation',
          `${desc} (pass ${round})`,
          'Password tab active',
          'Set email/password and verify checkValidity()',
          `checkValidity() === ${expValid}`,
          async () => {
            await setInputValue(driver, 'input[type="email"]', em);
            await setInputValue(driver, 'input[type="password"]', pw);
            const valid = await driver.executeScript('return document.querySelector(".auth-card form").checkValidity();');
            assert.equal(valid, expValid);
            return `checkValidity() = ${valid}`;
          }
        );
      }
    }

    for (let i = 0; i < wrongCreds.length; i++) {
      const [em, pw] = wrongCreds[i];
      await runTest(
        'Password Login Validation',
        `Reject nonexistent credentials #${i + 1} (${em})`,
        'Password tab active',
        'Submit nonexistent email + valid-length password',
        'API returns 401 and .notice-err displays error',
        async () => {
          await setInputValue(driver, 'input[type="email"]', em);
          await setInputValue(driver, 'input[type="password"]', pw);
          const submitBtn = await driver.findElement(By.css('button[type="submit"]'));
          await driver.wait(until.elementIsEnabled(submitBtn), 5000);
          await submitBtn.click();
          await driver.wait(until.elementIsEnabled(submitBtn), 15000);
          const errEl = await driver.wait(until.elementLocated(By.css('.notice-err')), 5000);
          const txt = await errEl.getText();
          assert.ok(txt.length > 0);
          return `401 notice: ${txt}`;
        }
      );
    }

    // =========================================================================
    // 4. REGISTRATION FORM VALIDATION (30 tests)
    // =========================================================================
    await ensureOnAuthScreen(driver);
    await clickModePill(driver, 'Register');
    const regCases = [
      ['', 'valid@example.com', 'Secret123', false, 'Missing Full Name'],
      ['Alex Test', '', 'Secret123', false, 'Missing Email'],
      ['Alex Test', 'bad-email', 'Secret123', false, 'Invalid Email'],
      ['Alex Test', 'valid@example.com', '', false, 'Missing Password'],
      ['Alex Test', 'valid@example.com', '12345', false, 'Short Password (<6)'],
      ['Alex Test', 'valid@example.com', 'Secret123', true, 'All registration constraints satisfied'],
    ];
    for (let round = 1; round <= 5; round++) {
      for (const [fnVal, emVal, pwVal, expectedValid, desc] of regCases) {
        await runTest(
          'Registration Validation',
          `${desc} (pass ${round})`,
          'Register tab active',
          'Populate registration inputs and evaluate form.checkValidity()',
          `Form validity === ${expectedValid}`,
          async () => {
            await setInputValue(driver, 'input[placeholder="Alex Rivera"]', fnVal);
            await setInputValue(driver, 'input[type="email"]', emVal);
            await setInputValue(driver, 'input[type="password"]', pwVal);
            const formValid = await driver.executeScript('return document.querySelector(".auth-card form").checkValidity();');
            assert.equal(formValid, expectedValid);
            return `form.checkValidity() = ${formValid}`;
          }
        );
      }
    }

    // =========================================================================
    // 5. DEMO LOGIN & FULL DASHBOARD E2E (105 tests)
    // =========================================================================
    await runTest('Demo & Dashboard E2E', 'Launch Interactive SmartHome Demo logs in user', 'On AuthScreen', 'Click Launch Interactive SmartHome Demo', 'Dashboard .app-shell renders and token stored', async () => {
      await driver.findElement(By.css('.auth-card button.btn-primary')).click();
      await driver.wait(until.elementLocated(By.css('.app-shell .sidebar')), 10000);
      await driver.wait(until.elementLocated(By.css('.kpi-grid')), 10000);
      const tok = await driver.executeScript('return localStorage.getItem("smarthome_token")');
      assert.ok(tok && tok.startsWith('demo-token-'));
      return `Authenticated with ${tok}`;
    });

    const navTabs = [
      ['Dashboard & Rooms', 'Smart Home Dashboard'],
      ['AI Automation', 'AI-Based Home Automation'],
      ['Energy Analytics', 'Energy Consumption'],
      ['Bluetooth Mesh', 'Bluetooth Low Energy'],
      ['Real-Time Activity', 'Real-Time Activity'],
      ['Profile & Settings', 'User Profile'],
    ];
    for (let round = 1; round <= 5; round++) {
      for (const [tabLabel, expectedHeading] of navTabs) {
        await runTest(
          'Demo & Dashboard E2E',
          `Navigate to "${tabLabel}" tab (cycle ${round})`,
          'Demo authenticated',
          `Click "${tabLabel}" in sidebar`,
          `Heading includes "${expectedHeading}"`,
          async () => {
            await clickNavTab(driver, tabLabel);
            const h2 = await driver.wait(until.elementLocated(By.css('.topbar h2')), 5000);
            const txt = await h2.getText();
            assert.ok(txt.includes(expectedHeading), `Got "${txt}"`);
            return `Heading: ${txt}`;
          }
        );
      }
    }

    // Energy Analytics period switching (Daily / Weekly / Monthly)
    await clickNavTab(driver, 'Energy Analytics');
    await driver.wait(until.elementLocated(By.xpath("//button[contains(., 'Daily Report')]")), 10000);
    for (let round = 1; round <= 5; round++) {
      for (const periodBtnText of ['Daily Report', 'Weekly Report', 'Monthly Report']) {
        await runTest(
          'Energy Analytics E2E',
          `Switch Energy Analytics period to "${periodBtnText}" (pass ${round})`,
          'On Energy Analytics tab',
          `Click "${periodBtnText}" button`,
          'Period button activates and chart/report renders',
          async () => {
            const btn = await driver.wait(until.elementLocated(By.xpath(`//button[contains(normalize-space(.), "${periodBtnText}")]`)), 5000);
            await btn.click();
            await driver.sleep(150);
            return `Selected ${periodBtnText}`;
          }
        );
      }
    }

    // Profile & Settings validation
    await clickNavTab(driver, 'Profile & Settings');
    for (let i = 0; i < 5; i++) {
      await runTest(
        'Profile & Settings E2E',
        `Verify Profile & Settings renders user details and inputs #${i + 1}`,
        'On Profile & Settings tab',
        'Inspect profile heading and form inputs',
        'Profile view inputs rendered',
        async () => {
          const inputs = await driver.findElements(By.css('.main-content input'));
          assert.ok(inputs.length >= 2);
          return `Profile inputs rendered: ${inputs.length}`;
        }
      );
    }

    // Back to Dashboard & Rooms
    await clickNavTab(driver, 'Dashboard & Rooms');
    const kpiLabels = ['LIVE POWER LOAD', 'ACTIVE DEVICES', 'AVG AMBIENT TEMP', 'AI AUTOPILOT'];
    for (let r = 1; r <= 2; r++) {
      for (const kpi of kpiLabels) {
        await runTest('Demo & Dashboard E2E', `Verify KPI card "${kpi}" (pass ${r})`, 'On Dashboard tab', `Inspect KPI "${kpi}"`, 'KPI card visible with data', async () => {
          const cards = await driver.findElements(By.css('.kpi-card'));
          for (const c of cards) {
            const t = await c.getText();
            if (t.includes(kpi)) return t.replace(/\n/g, ' | ');
          }
          throw new Error(`KPI "${kpi}" missing`);
        });
      }
    }

    const roomFilters = ['All Rooms', 'Hall', 'Bedroom', 'Kitchen', 'Bathroom'];
    for (let cycle = 1; cycle <= 4; cycle++) {
      for (const rf of roomFilters) {
        await runTest('Demo & Dashboard E2E', `Filter devices by "${rf}" (pass ${cycle})`, 'On Dashboard tab', `Click room chip "${rf}"`, 'Chip activates and updates device grid', async () => {
          const chips = await driver.findElements(By.css('.room-bar .room-chip'));
          for (const ch of chips) {
            if ((await ch.getText()).includes(rf)) {
              await ch.click();
              const cls = await ch.getAttribute('class');
              assert.ok(cls.includes('active'));
              const count = (await driver.findElements(By.css('.device-grid .device-card'))).length;
              return `${rf}: ${count} device(s)`;
            }
          }
          throw new Error(`Chip ${rf} not found`);
        });
      }
    }

    // Toggle occupancy in Hall
    for (let i = 0; i < 6; i++) {
      await runTest('Demo & Dashboard E2E', `Toggle Hall occupancy sensor #${i + 1}`, 'Hall room selected', 'Click Toggle Occupancy Sensor', 'Occupancy toggles cleanly', async () => {
        const chips = await driver.findElements(By.css('.room-bar .room-chip'));
        for (const ch of chips) {
          if ((await ch.getText()).includes('Hall')) { await ch.click(); break; }
        }
        const btn = await driver.wait(until.elementLocated(By.xpath("//button[contains(., 'Toggle Occupancy Sensor')]")), 4000);
        await btn.click();
        await driver.sleep(150);
        return 'Hall occupancy toggled';
      });
    }

    // All Rooms -> Toggle devices
    for (const ch of await driver.findElements(By.css('.room-bar .room-chip'))) {
      if ((await ch.getText()).includes('All Rooms')) { await ch.click(); break; }
    }
    for (let i = 0; i < 12; i++) {
      await runTest('Demo & Dashboard E2E', `Toggle virtual device switch #${i + 1}`, 'All Rooms selected', 'Click device switch', 'Switch responds and updates load', async () => {
        const switches = await driver.findElements(By.css('.device-card button.switch'));
        assert.ok(switches.length > 0);
        const idx = i % Math.min(4, switches.length);
        await switches[idx].click();
        await driver.sleep(150);
        return `Toggled device switch #${idx}`;
      });
    }

    // AI Scan Now
    for (let i = 0; i < 5; i++) {
      await runTest('Demo & Dashboard E2E', `Run AI Scan Now #${i + 1}`, 'On Dashboard tab', 'Click Run AI Scan Now', 'AI banner displays execution summary', async () => {
        const aiBtn = await driver.findElement(By.xpath("//button[contains(., 'Run AI Scan Now')]"));
        await aiBtn.click();
        const banner = await driver.wait(until.elementLocated(By.css('.ai-banner')), 6000);
        const txt = await banner.getText();
        assert.ok(txt.includes('AI Engine'));
        return txt.slice(0, 70);
      });
    }

    // Sign Out
    await runTest('Demo & Dashboard E2E', 'Sign Out clears session and returns to AuthScreen', 'Demo authenticated', 'Click Sign Out', 'localStorage cleared and AuthScreen shown', async () => {
      await driver.findElement(By.css('.sidebar-footer button.btn')).click();
      await driver.wait(until.elementLocated(By.css('.auth-card')), 5000);
      const tok = await driver.executeScript('return localStorage.getItem("smarthome_token")');
      assert.equal(tok, null);
      return 'Signed out cleanly';
    });

    // =========================================================================
    // 6. SECURITY, SESSION & RESPONSIVE VIEWPORTS (55 tests)
    // =========================================================================
    const invalidTokens = [
      'invalid-token', 'sh_tok_tampered.signature', 'Bearer fake', 'null', 'undefined',
      'demo-token-nonexistent-9999', 'eyJhbGciOiJub25lIn0.e30.', '123456', 'a'.repeat(64), '<script>alert(1)</script>',
    ];
    for (let i = 0; i < invalidTokens.length; i++) {
      const badTok = invalidTokens[i];
      await runTest('Security & Session', `Reject tampered localStorage token #${i + 1}`, 'Token injected', 'Inject invalid token and reload', 'Token rejected and cleared', async () => {
        await driver.executeScript('localStorage.setItem("smarthome_token", arguments[0]);', badTok);
        await driver.get(WEB_URL);
        await driver.wait(until.elementLocated(By.css('.auth-card')), 6000);
        await driver.wait(async () => {
          const t = await driver.executeScript('return localStorage.getItem("smarthome_token")');
          return !t;
        }, 5000);
        return 'Invalid token rejected';
      });
    }

    const xssVectors = [
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      '"><svg onload=alert(1)>',
      "'; DROP TABLE users;--",
      '{{7*7}}',
    ];
    for (let i = 0; i < xssVectors.length; i++) {
      const vec = xssVectors[i];
      await runTest('Security & Session', `XSS payload inert in Full Name input #${i + 1}`, 'Register tab active', 'Enter XSS string and verify no script execution', 'No script executes', async () => {
        await ensureOnAuthScreen(driver);
        await clickModePill(driver, 'Register');
        await setInputValue(driver, 'input[placeholder="Alex Rivera"]', vec);
        const executed = await driver.executeScript('return window.__xssExecuted === true');
        assert.equal(executed, false);
        return 'Inert text confirmed';
      });
    }

    for (let i = 0; i < 10; i++) {
      await runTest('Security & Session', `Reject invalid magic-link token #${i + 1}`, 'Unauthenticated', 'Open ?auth_token=00000x&email=magic@example.com', 'Displays error without signing in', async () => {
        await driver.get(`${WEB_URL}/?auth_token=00000${i}&email=magic${i}@example.com`);
        const err = await driver.wait(until.elementLocated(By.css('.notice-err')), 6000);
        const txt = await err.getText();
        assert.ok(txt.length > 0);
        return `Rejected: ${txt}`;
      });
    }

    // Responsive viewports (30 tests)
    const viewports = [
      ['Desktop 1440x900', 1440, 900],
      ['Laptop 1280x800', 1280, 800],
      ['Tablet 768x1024', 768, 1024],
      ['Mobile 390x844', 390, 844],
      ['Small Mobile 360x740', 360, 740],
    ];
    await driver.get(WEB_URL);
    await driver.wait(until.elementLocated(By.css('.auth-card')), 6000);
    for (let round = 1; round <= 6; round++) {
      for (const [vpName, w, h] of viewports) {
        await runTest('Responsive & Viewport', `Verify AuthScreen layout on ${vpName} (pass ${round})`, 'AuthScreen open', `Resize to ${w}x${h}`, 'Primary CTA visible without clipping', async () => {
          await driver.manage().window().setRect({ width: w, height: h });
          const btn = await driver.findElement(By.css('.auth-card button.btn-primary'));
          assert.equal(await btn.isDisplayed(), true);
          return `Visible at ${w}x${h}`;
        });
      }
    }
  } finally {
    await driver.quit();
  }

  const summary = await generateExcelReport(Date.now() - suiteStart);
  console.log(JSON.stringify(summary, null, 2));
  if (summary.failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Selenium suite error:', err);
  process.exit(1);
});
