# SmartHome Security Assessment & Test Automation Setup

## Overview
This repository includes four automated verification suites and GitHub Actions CI workflows:

1. **Selenium Web E2E Suite** (`selenium-tests/tests/login-tests.js`) — 318 browser test cases covering authentication, validation, dashboard, rooms, devices, AI automation, energy analytics, session security, and responsive viewports, producing `selenium-tests/reports/selenium-test-report.xlsx`.
2. **Appium Mobile E2E Suite** (`appium-tests/appium-tests.js`) — 315 mobile functional test cases targeting `mobile/App.js` (supports live Appium UiAutomator2 device/emulator sessions and live backend contract verification), producing `appium-tests/reports/appium-test-report.xlsx`.
3. **Security Assessment Suite** (`security-tests/run-security-audit.js`) — Automated backend stack discovery, API endpoint inventory, SAST, non-destructive DAST, and `npm audit` dependency checks, generating Markdown and Excel deliverables in `Vulnerability Test Results/`.
4. **Baseline Load Test Suite** (`load-tests/load-test.js`) — 100 concurrent virtual users running continuously for 60 seconds against the backend API, measuring RPS and response latencies (Avg, Min, Max, P50, P95, P99) into `load-tests/reports/load-test-report.xlsx`.

## Local Setup & Execution

```bash
# 1. Start Backend (http://localhost:4000)
cd backend
npm install
npm start

# 2. Start Web Frontend (http://localhost:5173)
cd ../web
npm install
npm run dev

# 3. Run Selenium E2E Tests
cd ../selenium-tests
npm install
npm test

# 4. Run Appium Mobile Tests
cd ../appium-tests
npm install
npm test

# 5. Run Security Assessment
cd ../security-tests
npm install
npm test

# 6. Run 100-VU Baseline Load Test (60s)
cd ../load-tests
npm install
npm test
```

## GitHub Actions Workflows
- `.github/workflows/security-review.yml`: Runs stack detection, Semgrep, Gitleaks, Trivy, non-destructive API DAST checks, generates `Vulnerability Test Results/`, publishes the GitHub Step Summary, uploads artifacts, and fails only on Critical findings.
- `.github/workflows/all-tests.yml`: Executes all 4 test suites (Selenium, Appium, Security, Load) and uploads all `.xlsx` reports individually and as a consolidated `all-smarthome-test-excel-reports` downloadable artifact.
