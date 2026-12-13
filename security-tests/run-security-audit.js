import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const BACKEND_DIR = path.join(REPO_ROOT, 'backend');
const WEB_DIR = path.join(REPO_ROOT, 'web');
const OUT_DIR = path.join(REPO_ROOT, 'Vulnerability Test Results');
const API_URL = process.env.API_URL || 'http://localhost:4000';
const FAIL_ON_CRITICAL = process.env.FAIL_ON_CRITICAL === 'true';

function readText(relPath) {
  const full = path.join(REPO_ROOT, relPath);
  return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : '';
}

function findLine(content, pattern) {
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (typeof pattern === 'string' ? lines[i].includes(pattern) : pattern.test(lines[i])) {
      return i + 1;
    }
  }
  return 1;
}

function runCmdSafe(cmd, cwd) {
  try {
    return execSync(cmd, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    return err.stdout || err.stderr || '';
  }
}

function discoverBackendStack() {
  const pkg = JSON.parse(readText('backend/package.json') || '{}');
  const serverJs = readText('backend/src/server.js');
  const clientsJs = readText('backend/src/config/clients.js');
  const authJs = readText('backend/src/middleware/auth.js');

  return {
    framework: `Express.js ${pkg.dependencies?.express || ''}`.trim(),
    language: 'JavaScript (Node.js ESM)',
    apiArchitecture: 'REST JSON API + Server-Sent Events (SSE) real-time telemetry stream',
    authenticationMechanism:
      'Multi-mode: HMAC-SHA256 custom tokens (sh_tok_*), Supabase Auth JWT (getUser), 6-digit email OTP/token, and Demo token bypass',
    authorizationModel: 'Token-authenticated user isolation (req.user.id filter); no RBAC role hierarchy',
    databaseTechnology: 'Supabase PostgreSQL (cloud) with JSON file fallback (backend/data/smarthome-demo.json)',
    ormUsage: '@supabase/supabase-js query builder (no traditional ORM)',
    apiDocumentation: 'None detected (no Swagger/OpenAPI specification in repository)',
    middleware: [
      serverJs.includes('allowedOrigins') ? 'cors (origin allowlist)' : serverJs.includes('cors(') ? 'cors (wildcard default)' : null,
      serverJs.includes('express.json(') ? 'express.json() (256kb limit)' : null,
      serverJs.includes('X-Content-Type-Options') ? 'Security headers middleware (nosniff, X-Frame-Options, CSP, HSTS)' : null,
      serverJs.includes('authRateLimit') ? 'Auth rate limiting middleware (RateLimit-* headers)' : null,
      authJs.includes('requireAuth') ? 'Custom requireAuth middleware' : null,
    ].filter(Boolean),
    fileUploadFunctionality: 'None detected',
    sessionHandling: 'Stateless bearer tokens (sh_tok_ 7-day TTL, Supabase JWT, or static demo-token-*)',
    thirdPartyIntegrations: [
      clientsJs.includes('@supabase/supabase-js') ? 'Supabase (Auth & PostgreSQL)' : null,
      clientsJs.includes('resend') ? 'Resend Transactional Email API' : null,
      clientsJs.includes('nodemailer') ? 'Nodemailer (Gmail SMTP)' : null,
      'Python AI Automation Microservice (http://127.0.0.1:5001)',
      'Kotlin/Ktor Energy Analytics Microservice (http://127.0.0.1:8081)',
    ].filter(Boolean),
  };
}

function discoverEndpoints() {
  const endpoints = [];
  const routeConfigs = [
    { file: 'backend/src/server.js', prefix: '/api', defaultAuth: 'Public' },
    { file: 'backend/src/routes/auth.js', prefix: '/api/auth', defaultAuth: 'Public' },
    { file: 'backend/src/routes/home.js', prefix: '/api', defaultAuth: 'Required (Bearer / ?token=)' },
    { file: 'backend/src/routes/automation.js', prefix: '/api', defaultAuth: 'Required (Bearer)' },
    { file: 'backend/src/routes/analytics.js', prefix: '/api/analytics', defaultAuth: 'Required (Bearer)' },
  ];

  const routeRegex = /(?:app|router)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]([^)]*)\)/g;

  for (const cfg of routeConfigs) {
    const content = readText(cfg.file);
    const hasRouterAuth = content.includes('router.use(requireAuth)');
    let match;
    while ((match = routeRegex.exec(content)) !== null) {
      const method = match[1].toUpperCase();
      const subPath = match[2];
      if (!subPath.startsWith('/')) continue;
      const fullPath = cfg.prefix === '/api' && subPath.startsWith('/api')
        ? subPath
        : `${cfg.prefix}${subPath === '/' ? '' : subPath}`;
      const inlineMiddleware = match[3] || '';
      const authRequired =
        hasRouterAuth || inlineMiddleware.includes('requireAuth')
          ? subPath === '/stream'
            ? 'Required (Bearer or ?token=)'
            : 'Required (Bearer)'
          : 'No (Public)';
      const expectedRoles = authRequired.startsWith('Required') ? 'Authenticated User (Owner)' : 'Public / Unauthenticated';
      endpoints.push({
        endpoint: fullPath,
        method,
        authRequired,
        expectedRoles,
        filePath: cfg.file,
      });
    }
  }

  // Microservice endpoints
  endpoints.push(
    { endpoint: '/health', method: 'GET', authRequired: 'No (Localhost Internal)', expectedRoles: 'Internal Service', filePath: 'ai-engine/server.py' },
    { endpoint: '/evaluate', method: 'POST', authRequired: 'No (Localhost Internal)', expectedRoles: 'Backend Service', filePath: 'ai-engine/server.py' },
    { endpoint: '/health', method: 'GET', authRequired: 'No (Localhost Internal)', expectedRoles: 'Internal Service', filePath: 'kotlin-service/src/main/kotlin/com/smarthome/Application.kt' },
    { endpoint: '/api/kotlin/analyze', method: 'POST', authRequired: 'No (Localhost Internal)', expectedRoles: 'Backend Service', filePath: 'kotlin-service/src/main/kotlin/com/smarthome/Application.kt' }
  );

  return endpoints;
}

function runStaticAnalysis() {
  const clientsJs = readText('backend/src/config/clients.js');
  const authMw = readText('backend/src/middleware/auth.js');
  const authRoute = readText('backend/src/routes/auth.js');
  const homeRoute = readText('backend/src/routes/home.js');
  const serverJs = readText('backend/src/server.js');
  const dataStoreJs = readText('backend/src/services/dataStore.js');
  const emailJs = readText('backend/src/services/emailService.js');
  const tokenJs = readText('backend/src/services/tokenService.js');

  const findings = [];

  if (clientsJs.includes("'smarthome-dev-secret'") || clientsJs.includes('SUPABASE_SERVICE_ROLE_KEY ||')) {
    findings.push({
      id: 'SEC-001',
      severity: 'Critical',
      type: 'Hardcoded Fallback Secret & Key Reuse (CWE-798 / CWE-321)',
      filePath: `backend/src/config/clients.js:${findLine(clientsJs, 'AUTH_TOKEN_SECRET')}`,
      endpoint: 'All authenticated /api/* endpoints',
      description:
        'AUTH_TOKEN_SECRET falls back to SUPABASE_SERVICE_ROLE_KEY or the hardcoded string "smarthome-dev-secret".',
      scenario:
        'If AUTH_TOKEN_SECRET is unset in an environment without Supabase keys, tokens are signed with a publicly known static secret, enabling session token forgery for arbitrary user IDs.',
      impact: 'Complete authentication bypass and account takeover across local/Resend-token sessions.',
      recommendation:
        'Require a dedicated high-entropy AUTH_TOKEN_SECRET environment variable at startup, fail closed if missing in production, and never reuse SUPABASE_SERVICE_ROLE_KEY for session HMAC signing.',
    });
  }

  if (authMw.includes("token.startsWith('demo-token-')")) {
    findings.push({
      id: 'SEC-002',
      severity: 'Critical',
      type: 'Unverified Predictable Demo Token Authentication Bypass (CWE-287)',
      filePath: `backend/src/middleware/auth.js:${findLine(authMw, 'demo-token-')}`,
      endpoint: 'All requireAuth-protected endpoints',
      description:
        'requireAuth accepts any bearer token matching "demo-token-<userId>" without cryptographic signature verification, trusting any userId present in local store or equal to DEMO_USER_ID.',
      scenario:
        'In environments where local user records exist in smarthome-demo.json, knowing or guessing a user UUID allows constructing a demo-token-<uuid> header to impersonate that user.',
      impact: 'Unauthorized access to user smart home rooms, door locks, preferences, and energy logs.',
      recommendation:
        'Issue a signed, short-lived HMAC/JWT token for demo sessions as well, or restrict demo-token-* strictly to DEMO_USER_ID when ALLOW_DEMO_MODE=true.',
    });
  }

  if (authRoute.includes("crypto.createHash('sha256')")) {
    findings.push({
      id: 'SEC-003',
      severity: 'High',
      type: 'Weak Unsalted Password Hashing (SHA-256) (CWE-916)',
      filePath: `backend/src/routes/auth.js:${findLine(authRoute, 'createHash')}`,
      endpoint: 'POST /api/auth/register, POST /api/auth/login',
      description:
        'Local user passwords are hashed using a single unsalted SHA-256 digest rather than a slow, salted memory-hard key derivation function.',
      scenario:
        'If smarthome-demo.json is disclosed via backup or host access, attackers can rapidly crack user passwords using GPU-accelerated rainbow tables or dictionary attacks.',
      impact: 'Compromise of user passwords and credential stuffing risk across reused passwords.',
      recommendation:
        'Replace SHA-256 with Node.js built-in crypto.scrypt (with per-user 16-byte random salt) or Argon2id/bcrypt.',
    });
  }

  if (homeRoute.includes('req.body?.email || snapshot.profile?.email')) {
    findings.push({
      id: 'SEC-004',
      severity: 'High',
      type: 'Unrestricted Arbitrary Email Recipient Relay (CWE-284 / Spam Abuse)',
      filePath: `backend/src/routes/home.js:${findLine(homeRoute, 'notifications/test')}`,
      endpoint: 'POST /api/notifications/test',
      description:
        'The test notification endpoint accepts an arbitrary req.body.email address from any authenticated (including demo) user and sends email via live SMTP/Resend without domain/owner validation.',
      scenario:
        'Any user with a demo token can invoke POST /api/notifications/test repeatedly with third-party email addresses to send unsolicited emails using the server SMTP/Resend credentials.',
      impact: 'Sender reputation damage, SMTP/Resend quota exhaustion, and phishing/spam abuse.',
      recommendation:
        'Restrict test notifications strictly to the authenticated user\'s verified email address (req.user.email) and apply strict per-user rate limiting.',
    });
  }

  if (
    emailJs.includes('${fullName') ||
    emailJs.includes('${details}') ||
    (emailJs.includes('${') && !emailJs.includes('escapeHtml('))
  ) {
    findings.push({
      id: 'SEC-005',
      severity: 'High',
      type: 'HTML Injection in Transactional Emails (CWE-79 / CWE-116)',
      filePath: `backend/src/services/emailService.js:${findLine(emailJs, 'wrapHtml')}`,
      endpoint: 'POST /api/auth/register, PATCH /api/devices/:id, POST /api/notifications/test',
      description:
        'User-controlled fields (fullName, device.name, roomName, details) are interpolated directly into HTML email templates without HTML entity encoding.',
      scenario:
        'A user setting a device name or fullName containing HTML markup causes the rendered transactional email to embed arbitrary HTML links or formatting.',
      impact: 'Phishing content injection inside trusted SmartHome transactional emails.',
      recommendation:
        'HTML-escape all dynamic variables before template interpolation using a dedicated escapeHtml() helper.',
    });
  }

  if (!serverJs.includes('authRateLimit') && !serverJs.includes('rateLimit')) {
    findings.push({
      id: 'SEC-006',
      severity: 'High',
      type: 'Missing Rate Limiting on Auth & OTP Endpoints (CWE-307)',
      filePath: `backend/src/routes/auth.js:${findLine(authRoute, 'verify-otp')}`,
      endpoint: 'POST /api/auth/login, POST /api/auth/verify-otp, POST /api/auth/verify-login-token, POST /api/auth/request-login-token',
      description:
        'There is no brute-force throttling or failed-attempt lockout on 6-digit OTP verification, password login, or token-request endpoints.',
      scenario:
        'An automated script can guess 6-digit OTPs within the 15-minute validity window or flood target inboxes via /request-login-token.',
      impact: 'OTP/password brute-force compromise and email bombing.',
      recommendation:
        'Add express-rate-limit (e.g., 5 attempts per 15 min per IP/email) and invalidate OTP codes after 5 failed attempts.',
    });
  }

  if (dataStoreJs.includes('createDevice(userId')) {
    const fnStart = dataStoreJs.indexOf('export async function createDevice');
    const fnSlice = dataStoreJs.slice(fnStart, fnStart + 1200);
    if (!fnSlice.includes('r.user_id === userId')) {
      findings.push({
        id: 'SEC-007',
        severity: 'Medium',
        type: 'Missing Room Ownership Verification in Device Creation (IDOR) (CWE-639)',
        filePath: `backend/src/services/dataStore.js:${findLine(dataStoreJs, 'export async function createDevice')}`,
        endpoint: 'POST /api/devices',
        description:
          'createDevice inserts a new device with caller-supplied room_id without verifying in the local store that room_id belongs to req.user.id.',
        scenario:
          'An authenticated user supplying another tenant\'s room_id in local store mode could associate a device record with an unowned room UUID.',
        impact: 'Cross-tenant data integrity violation (IDOR).',
        recommendation: 'Verify that the target room_id exists and is owned by userId before creating the device.',
      });
    }
  }

  if (authMw.includes('req.query.token') && !authMw.includes("req.path === '/stream'")) {
    findings.push({
      id: 'SEC-008',
      severity: 'Medium',
      type: 'Bearer Session Token Accepted in URL Query String (CWE-598)',
      filePath: `backend/src/middleware/auth.js:${findLine(authMw, 'req.query.token')}`,
      endpoint: 'GET /api/stream (and any endpoint accepting ?token=)',
      description:
        'Authentication accepts bearer tokens via ?token= query parameter (used for browser EventSource SSE).',
      scenario:
        'Tokens in URLs are recorded in reverse-proxy logs, server access logs, and browser history.',
      impact: 'Token disclosure via log aggregation or shared device browser history.',
      recommendation:
        'Limit query-string token acceptance strictly to GET /api/stream using short-lived (e.g., 60s) single-purpose SSE tickets, or switch to fetch-based SSE with Authorization header / HttpOnly cookies.',
    });
  }

  if (serverJs.includes('app.use(cors())')) {
    findings.push({
      id: 'SEC-009',
      severity: 'Medium',
      type: 'Permissive Wildcard CORS Configuration (CWE-942)',
      filePath: `backend/src/server.js:${findLine(serverJs, 'app.use(cors())')}`,
      endpoint: 'All /api/* endpoints',
      description: 'CORS middleware is configured without an origin allowlist, reflecting/allowing any Origin header.',
      scenario: 'Untrusted third-party websites can issue cross-origin API requests from a user\'s browser.',
      impact: 'Increased cross-origin attack surface.',
      recommendation: 'Restrict cors({ origin: [CLIENT_URL] }) to explicitly trusted frontend origins.',
    });
  }

  if (!serverJs.includes('helmet') && !serverJs.includes('X-Content-Type-Options')) {
    findings.push({
      id: 'SEC-010',
      severity: 'Medium',
      type: 'Missing HTTP Security Headers (Helmet Absent) (CWE-693)',
      filePath: `backend/src/server.js:${findLine(serverJs, 'express()')}`,
      endpoint: 'All HTTP responses',
      description:
        'Security headers such as X-Content-Type-Options, X-Frame-Options, Content-Security-Policy, and Strict-Transport-Security are not set, and X-Powered-By: Express is exposed.',
      scenario: 'Browsers lack defense-in-depth protections against MIME sniffing, clickjacking, and protocol downgrade.',
      impact: 'Weakened browser-side security posture and framework fingerprinting.',
      recommendation: 'Install and enable helmet() and call app.disable("x-powered-by").',
    });
  }

  if (tokenJs.includes('new Map()') && !tokenJs.includes('pruneExpiredTokens')) {
    findings.push({
      id: 'SEC-011',
      severity: 'Low',
      type: 'In-Memory OTP & Cooldown Stores Without Multi-Instance Persistence or Pruning (CWE-400)',
      filePath: `backend/src/services/tokenService.js:${findLine(tokenJs, 'emailTokenStore')}`,
      endpoint: 'POST /api/auth/request-login-token, POST /api/auth/register',
      description:
        'emailTokenStore and notification cooldownMap are unbounded in-memory Maps with no periodic cleanup of expired entries.',
      scenario:
        'High-volume token requests accumulate expired entries in memory and fail across multi-worker deployments.',
      impact: 'Gradual memory growth and inconsistent OTP validation across clustered workers.',
      recommendation: 'Store OTPs/cooldowns in Redis or PostgreSQL with TTL expiry, or prune expired entries periodically.',
    });
  }

  if (serverJs.includes('err.message') || !serverJs.includes('Invalid JSON payload')) {
    findings.push({
      id: 'SEC-012',
      severity: 'Low',
      type: 'Raw Internal Exception Messages Returned in API Error Responses (CWE-209)',
      filePath: `backend/src/routes/home.js:${findLine(homeRoute, 'err.message')}`,
      endpoint: 'Multiple /api/* routes',
      description: 'Route catch blocks forward raw err.message strings directly to HTTP clients.',
      scenario: 'Database/Supabase/filesystem error messages may reveal internal table names or schema details.',
      impact: 'Information disclosure assisting reconnaissance.',
      recommendation: 'Log detailed errors server-side and return generic sanitized error messages for 500 responses.',
    });
  }

  return findings;
}

async function runNonDestructiveDast() {
  const checks = [];
  const probe = async (name, fn) => {
    try {
      const detail = await fn();
      checks.push({ name, status: 'TESTED', result: detail });
    } catch (err) {
      checks.push({ name, status: 'SKIPPED/ERROR', result: err.message });
    }
  };

  let backendReachable = false;
  try {
    const r = await fetch(`${API_URL}/api/health`);
    backendReachable = r.ok;
  } catch {
    backendReachable = false;
  }

  if (!backendReachable) {
    return [{ name: 'Live DAST Target Check', status: 'SKIPPED', result: `Backend not reachable at ${API_URL}` }];
  }

  await probe('Missing Auth Token Rejection (GET /api/snapshot)', async () => {
    const r = await fetch(`${API_URL}/api/snapshot`);
    return `HTTP ${r.status} (expected 401)`;
  });

  await probe('Invalid Bearer Token Rejection (GET /api/auth/me)', async () => {
    const r = await fetch(`${API_URL}/api/auth/me`, { headers: { Authorization: 'Bearer invalid.jwt.token' } });
    return `HTTP ${r.status} (expected 401)`;
  });

  await probe('Tampered sh_tok_ Signature Rejection', async () => {
    const r = await fetch(`${API_URL}/api/devices`, { headers: { Authorization: 'Bearer sh_tok_eyJpZCI6IjEifQ.tampered' } });
    return `HTTP ${r.status} (expected 401)`;
  });

  await probe('Expired Token Format Rejection', async () => {
    const expiredPayload = Buffer.from(JSON.stringify({ id: 'u1', email: 'a@b.com', exp: Date.now() - 60000 })).toString('base64url');
    const r = await fetch(`${API_URL}/api/rooms`, { headers: { Authorization: `Bearer sh_tok_${expiredPayload}.bad` } });
    return `HTTP ${r.status} (expected 401)`;
  });

  await probe('Security Headers Inspection (GET /api/health)', async () => {
    const r = await fetch(`${API_URL}/api/health`);
    const h = Object.fromEntries(r.headers.entries());
    const missing = ['x-content-type-options', 'x-frame-options', 'content-security-policy', 'strict-transport-security']
      .filter((k) => !h[k]);
    return `x-powered-by=${h['x-powered-by'] || 'none'}; missing=[${missing.join(', ')}]`;
  });

  await probe('CORS Origin Reflection Check', async () => {
    const r = await fetch(`${API_URL}/api/health`, { headers: { Origin: 'https://untrusted.example.com' } });
    return `Access-Control-Allow-Origin=${r.headers.get('access-control-allow-origin') || 'not-set'}`;
  });

  await probe('Rate-Limit Headers Inspection (POST /api/auth/login)', async () => {
    const r = await fetch(`${API_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'dast-nonexistent@example.com', password: 'WrongPassword123' }),
    });
    const rl = r.headers.get('x-ratelimit-limit') || r.headers.get('ratelimit-limit') || 'absent';
    return `HTTP ${r.status}; rate-limit-header=${rl}`;
  });

  await probe('Error Leakage Check (Malformed JSON Body)', async () => {
    const r = await fetch(`${API_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    const txt = (await r.text()).replace(/\s+/g, ' ').trim();
    return `HTTP ${r.status}; body=${txt.slice(0, 90)}`;
  });

  return checks;
}

function runDependencyScans() {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const results = [];

  for (const [label, dir] of [['backend', BACKEND_DIR], ['web', WEB_DIR]]) {
    const rawAudit = runCmdSafe(`${npmCmd} audit --json`, dir);
    let auditJson = {};
    try {
      auditJson = JSON.parse(rawAudit || '{}');
    } catch {
      auditJson = {};
    }

    const vulns = auditJson.vulnerabilities || {};
    const vulnEntries = Object.entries(vulns);
    if (vulnEntries.length === 0) {
      results.push({
        scope: label,
        package: 'All dependencies',
        installedVersion: '-',
        severity: 'None',
        cveOrAdvisory: '0 known vulnerabilities via npm audit',
        fixAvailable: 'N/A',
      });
    } else {
      for (const [pkgName, info] of vulnEntries) {
        results.push({
          scope: label,
          package: pkgName,
          installedVersion: info.range || '-',
          severity: info.severity || 'unknown',
          cveOrAdvisory: Array.isArray(info.via)
            ? info.via.map((v) => (typeof v === 'string' ? v : v.title || v.url)).join('; ')
            : 'See npm audit',
          fixAvailable: info.fixAvailable ? 'Yes' : 'No',
        });
      }
    }
  }

  // Check optional CLI scanners availability
  const toolChecks = {};
  for (const tool of ['semgrep', 'trivy', 'gitleaks']) {
    const checkCmd = process.platform === 'win32' ? `where ${tool}` : `which ${tool}`;
    const out = runCmdSafe(checkCmd, REPO_ROOT).trim();
    toolChecks[tool] = out ? `Available (${out.split(/\r?\n/)[0]})` : 'Not installed locally (configured in GitHub Actions workflow)';
  }

  return { entries: results, toolChecks };
}

function computeScore(counts) {
  const penalty = counts.Critical * 20 + counts.High * 10 + counts.Medium * 5 + counts.Low * 2;
  return Math.max(0, Math.min(100, 100 - penalty));
}

async function writeReports({ stack, endpoints, findings, dastChecks, depScan }) {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const counts = {
    Critical: findings.filter((f) => f.severity === 'Critical').length,
    High: findings.filter((f) => f.severity === 'High').length,
    Medium: findings.filter((f) => f.severity === 'Medium').length,
    Low: findings.filter((f) => f.severity === 'Low').length,
  };
  const score = computeScore(counts);

  // 1. executive-summary.md
  const execMd = `# Executive Summary

**Application:** SmartHome Backend & Microservices Suite
**Assessment Date:** ${new Date().toISOString()}
**Detected Stack:** ${stack.language} — ${stack.framework}

## Total Findings

- **Critical:** ${counts.Critical}
- **High:** ${counts.High}
- **Medium:** ${counts.Medium}
- **Low:** ${counts.Low}
- **Total:** ${findings.length}

## Most Critical Risks

1. ${findings[0] ? `**${findings[0].type}** (${findings[0].filePath}) — ${findings[0].description}` : 'None'}
2. ${findings[1] ? `**${findings[1].type}** (${findings[1].filePath}) — ${findings[1].description}` : 'None'}
3. ${findings[2] ? `**${findings[2].type}** (${findings[2].filePath}) — ${findings[2].description}` : 'None'}

## Overall Security Score

**${score} / 100**

## Non-Destructive Live DAST Summary

| Check | Status | Observation |
| --- | --- | --- |
${dastChecks.map((c) => `| ${c.name} | ${c.status} | ${c.result} |`).join('\n')}
`;
  fs.writeFileSync(path.join(OUT_DIR, 'executive-summary.md'), execMd);

  // 2. security-review.md
  const reviewMd = `# SmartHome Backend Security Review

## Phase 1 — Backend Discovery & Inventory

- **Framework:** ${stack.framework}
- **Language:** ${stack.language}
- **API Architecture:** ${stack.apiArchitecture}
- **Authentication Mechanism:** ${stack.authenticationMechanism}
- **Authorization Model:** ${stack.authorizationModel}
- **Database Technology:** ${stack.databaseTechnology}
- **ORM Usage:** ${stack.ormUsage}
- **API Documentation:** ${stack.apiDocumentation}
- **Middleware:** ${stack.middleware.join('; ')}
- **File Upload Functionality:** ${stack.fileUploadFunctionality}
- **Session Handling:** ${stack.sessionHandling}
- **Third-Party Integrations:** ${stack.thirdPartyIntegrations.join('; ')}

## Phase 2 — API Inventory (${endpoints.length} Endpoints)

| Endpoint | HTTP Method | Authentication Required | Expected Roles | Controller / File Path |
| --- | --- | --- | --- | --- |
${endpoints.map((e) => `| \`${e.endpoint}\` | ${e.method} | ${e.authRequired} | ${e.expectedRoles} | \`${e.filePath}\` |`).join('\n')}

## Phase 3 & 4 — Security Findings (${findings.length})

${findings
  .map(
    (f) => `### ${f.id}: ${f.type}
- **Severity:** ${f.severity}
- **Vulnerability Type:** ${f.type}
- **File Path:** \`${f.filePath}\`
- **Endpoint:** \`${f.endpoint}\`
- **Description:** ${f.description}
- **Exploitation Scenario:** ${f.scenario}
- **Impact:** ${f.impact}
- **Recommended Fix:** ${f.recommendation}
`
  )
  .join('\n')}
`;
  fs.writeFileSync(path.join(OUT_DIR, 'security-review.md'), reviewMd);

  // 3. dependency-report.md
  const depMd = `# Dependency & Supply-Chain Security Report

**Generated:** ${new Date().toISOString()}

## Scanner Availability
${Object.entries(depScan.toolChecks)
  .map(([k, v]) => `- **${k}:** ${v}`)
  .join('\n')}

## npm Audit Results

| Scope | Package | Version / Range | Severity | Advisory / Status | Fix Available |
| --- | --- | --- | --- | --- | --- |
${depScan.entries.map((d) => `| ${d.scope} | ${d.package} | ${d.installedVersion} | ${d.severity} | ${d.cveOrAdvisory} | ${d.fixAvailable} |`).join('\n')}
`;
  fs.writeFileSync(path.join(OUT_DIR, 'dependency-report.md'), depMd);

  // 4. endpoint-inventory.xlsx
  const epWb = new ExcelJS.Workbook();
  const epSheet = epWb.addWorksheet('Endpoint Inventory');
  epSheet.columns = [
    { header: 'Endpoint', key: 'endpoint', width: 32 },
    { header: 'HTTP Method', key: 'method', width: 14 },
    { header: 'Authentication Required', key: 'authRequired', width: 28 },
    { header: 'Expected Roles', key: 'expectedRoles', width: 28 },
    { header: 'Controller / File Path', key: 'filePath', width: 52 },
  ];
  epSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  epSheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  epSheet.addRows(endpoints);
  await epWb.xlsx.writeFile(path.join(OUT_DIR, 'endpoint-inventory.xlsx'));

  // 5. findings.xlsx (4 required sheets)
  const fWb = new ExcelJS.Workbook();

  const s1 = fWb.addWorksheet('Security Findings');
  s1.columns = [
    { header: 'ID', key: 'id', width: 10 },
    { header: 'Severity', key: 'severity', width: 12 },
    { header: 'Vulnerability Type', key: 'type', width: 42 },
    { header: 'File Path', key: 'filePath', width: 36 },
    { header: 'Endpoint', key: 'endpoint', width: 32 },
    { header: 'Description', key: 'description', width: 50 },
    { header: 'Exploitation Scenario', key: 'scenario', width: 50 },
    { header: 'Impact', key: 'impact', width: 36 },
    { header: 'Recommended Fix', key: 'recommendation', width: 50 },
  ];
  s1.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  s1.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDC2626' } };
  s1.addRows(findings);

  const s2 = fWb.addWorksheet('Endpoint Inventory');
  s2.columns = [
    { header: 'Endpoint', key: 'endpoint', width: 32 },
    { header: 'HTTP Method', key: 'method', width: 14 },
    { header: 'Authentication Required', key: 'authRequired', width: 28 },
    { header: 'Expected Roles', key: 'expectedRoles', width: 28 },
    { header: 'Controller / File Path', key: 'filePath', width: 52 },
  ];
  s2.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  s2.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  s2.addRows(endpoints);

  const s3 = fWb.addWorksheet('Dependency Vulnerabilities');
  s3.columns = [
    { header: 'Scope', key: 'scope', width: 14 },
    { header: 'Package', key: 'package', width: 28 },
    { header: 'Version / Range', key: 'installedVersion', width: 18 },
    { header: 'Severity', key: 'severity', width: 14 },
    { header: 'CVE / Advisory', key: 'cveOrAdvisory', width: 48 },
    { header: 'Fix Available', key: 'fixAvailable', width: 16 },
  ];
  s3.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  s3.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  s3.addRows(depScan.entries);

  const s4 = fWb.addWorksheet('Risk Summary');
  s4.columns = [
    { header: 'Category / Metric', key: 'metric', width: 36 },
    { header: 'Value', key: 'value', width: 54 },
  ];
  s4.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  s4.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEA580C' } };
  s4.addRows([
    { metric: 'Backend Stack', value: `${stack.language} / ${stack.framework}` },
    { metric: 'Total Endpoints Discovered', value: endpoints.length },
    { metric: 'Critical Findings', value: counts.Critical },
    { metric: 'High Findings', value: counts.High },
    { metric: 'Medium Findings', value: counts.Medium },
    { metric: 'Low Findings', value: counts.Low },
    { metric: 'Total Findings', value: findings.length },
    { metric: 'Overall Security Score', value: `${score} / 100` },
    ...dastChecks.map((d) => ({ metric: `DAST: ${d.name}`, value: `${d.status} — ${d.result}` })),
  ]);

  await fWb.xlsx.writeFile(path.join(OUT_DIR, 'findings.xlsx'));

  return { counts, score, endpointsCount: endpoints.length, outDir: OUT_DIR };
}

async function main() {
  const stack = discoverBackendStack();
  const endpoints = discoverEndpoints();
  const findings = runStaticAnalysis();
  const dastChecks = await runNonDestructiveDast();
  const depScan = runDependencyScans();
  const summary = await writeReports({ stack, endpoints, findings, dastChecks, depScan });
  console.log(JSON.stringify(summary, null, 2));

  if (FAIL_ON_CRITICAL && summary.counts.Critical > 0) {
    console.error(`Failing due to ${summary.counts.Critical} Critical security findings.`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Security audit error:', err);
  process.exit(1);
});
