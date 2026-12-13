import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4000';
const VIRTUAL_USERS = Number(process.env.VIRTUAL_USERS || 100);
const DURATION_SEC = Number(process.env.LOAD_DURATION_SEC || 60);
const REPORT_DIR = path.resolve(__dirname, 'reports');
const REPORT_PATH = path.join(REPORT_DIR, 'load-test-report.xlsx');

const agent = new http.Agent({ keepAlive: true, maxSockets: VIRTUAL_USERS * 2 });

function timedRequest(urlPath, headers = {}) {
  return new Promise((resolve) => {
    const startNs = process.hrtime.bigint();
    const target = new URL(urlPath, BASE_URL);
    const req = http.request(
      {
        hostname: target.hostname,
        port: target.port,
        path: `${target.pathname}${target.search}`,
        method: 'GET',
        agent,
        headers,
      },
      (res) => {
        res.resume();
        res.on('end', () => {
          const ms = Number(process.hrtime.bigint() - startNs) / 1e6;
          resolve({ ok: res.statusCode >= 200 && res.statusCode < 400, status: res.statusCode, ms });
        });
      }
    );
    req.on('error', () => {
      const ms = Number(process.hrtime.bigint() - startNs) / 1e6;
      resolve({ ok: false, status: 0, ms });
    });
    req.setTimeout(30000, () => {
      req.destroy();
    });
    req.end();
  });
}

async function fetchDemoToken() {
  const res = await fetch(`${BASE_URL}/api/auth/demo`, { method: 'POST' });
  if (!res.ok) throw new Error(`Failed to fetch demo token: HTTP ${res.status}`);
  const data = await res.json();
  return data.token;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

function calcStats(latencies) {
  if (!latencies.length) return { avg: 0, min: 0, max: 0, p50: 0, p95: 0, p99: 0 };
  const sorted = [...latencies].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    avg: Number((sum / sorted.length).toFixed(2)),
    min: Number(sorted[0].toFixed(2)),
    max: Number(sorted[sorted.length - 1].toFixed(2)),
    p50: Number(percentile(sorted, 50).toFixed(2)),
    p95: Number(percentile(sorted, 95).toFixed(2)),
    p99: Number(percentile(sorted, 99).toFixed(2)),
  };
}

async function main() {
  const token = await fetchDemoToken();
  const endpoints = [
    { name: 'Health Check', path: '/api/health', auth: false },
    { name: 'Auth Status', path: '/api/auth/status', auth: false },
    { name: 'Home Snapshot', path: '/api/snapshot', auth: true },
    { name: 'Rooms List', path: '/api/rooms', auth: true },
    { name: 'Devices List', path: '/api/devices', auth: true },
    { name: 'Automation Rules', path: '/api/rules', auth: true },
    { name: 'Activity Logs', path: '/api/activity', auth: true },
  ];

  const allLatencies = [];
  const perEndpoint = new Map(endpoints.map((e) => [e.path, { name: e.name, latencies: [], ok: 0, fail: 0 }]));
  const perSecond = Array.from({ length: DURATION_SEC }, (_, s) => ({ second: s + 1, count: 0, fail: 0, latencies: [] }));

  let totalSuccess = 0;
  let totalFail = 0;
  const startTime = Date.now();
  const endTime = startTime + DURATION_SEC * 1000;

  async function runVirtualUser(vuId) {
    let idx = vuId % endpoints.length;
    while (Date.now() < endTime) {
      const ep = endpoints[idx];
      idx = (idx + 1) % endpoints.length;
      const headers = ep.auth ? { Authorization: `Bearer ${token}` } : {};
      const res = await timedRequest(ep.path, headers);

      const secIdx = Math.min(DURATION_SEC - 1, Math.max(0, Math.floor((Date.now() - startTime) / 1000)));
      const bucket = perSecond[secIdx];
      bucket.count += 1;
      bucket.latencies.push(res.ms);

      const epStats = perEndpoint.get(ep.path);
      epStats.latencies.push(res.ms);

      allLatencies.push(res.ms);
      if (res.ok) {
        totalSuccess += 1;
        epStats.ok += 1;
      } else {
        totalFail += 1;
        epStats.fail += 1;
        bucket.fail += 1;
      }
    }
  }

  console.log(`Starting baseline load test: ${VIRTUAL_USERS} virtual users for ${DURATION_SEC}s against ${BASE_URL}...`);
  await Promise.all(Array.from({ length: VIRTUAL_USERS }, (_, i) => runVirtualUser(i)));
  const elapsedSec = (Date.now() - startTime) / 1000;
  agent.destroy();

  const totalRequests = totalSuccess + totalFail;
  const rps = Number((totalRequests / elapsedSec).toFixed(2));
  const overall = calcStats(allLatencies);
  const errorRate = totalRequests ? Number(((totalFail / totalRequests) * 100).toFixed(2)) : 0;

  // Generate Excel report
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SmartHome Baseline Load Test';
  wb.created = new Date();

  const summary = wb.addWorksheet('Summary');
  summary.columns = [
    { header: 'Metric', key: 'metric', width: 34 },
    { header: 'Value', key: 'value', width: 28 },
    { header: 'Notes', key: 'notes', width: 46 },
  ];
  summary.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  summary.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEA580C' } };

  summary.addRows([
    { metric: 'Target API Base URL', value: BASE_URL, notes: 'SmartHome Express Backend' },
    { metric: 'Virtual Users (Concurrent)', value: VIRTUAL_USERS, notes: 'Continuous concurrent worker loops' },
    { metric: 'Test Duration (seconds)', value: Number(elapsedSec.toFixed(2)), notes: `Configured ${DURATION_SEC}s (1 minute baseline)` },
    { metric: 'Total Requests Sent', value: totalRequests, notes: `${totalSuccess} succeeded, ${totalFail} failed` },
    { metric: 'Error Rate (%)', value: `${errorRate}%`, notes: 'Non-2xx/3xx or socket errors' },
    { metric: 'Requests Per Second (RPS)', value: rps, notes: 'Sustained throughput' },
    { metric: 'Response Time - Average (ms)', value: overall.avg, notes: 'Mean latency across all requests' },
    { metric: 'Response Time - Min (ms)', value: overall.min, notes: 'Fastest observed response' },
    { metric: 'Response Time - Max (ms)', value: overall.max, notes: 'Slowest observed response' },
    { metric: 'Response Time - P50 (ms)', value: overall.p50, notes: 'Median latency' },
    { metric: 'Response Time - P95 (ms)', value: overall.p95, notes: '95th percentile latency' },
    { metric: 'Response Time - P99 (ms)', value: overall.p99, notes: '99th percentile latency' },
    { metric: 'Executed At', value: new Date().toISOString(), notes: 'Timestamp' },
  ]);

  const epSheet = wb.addWorksheet('Endpoint Breakdown');
  epSheet.columns = [
    { header: 'Endpoint Name', key: 'name', width: 24 },
    { header: 'Path', key: 'path', width: 36 },
    { header: 'Total Requests', key: 'total', width: 16 },
    { header: 'Succeeded', key: 'ok', width: 14 },
    { header: 'Failed', key: 'fail', width: 12 },
    { header: 'RPS', key: 'rps', width: 12 },
    { header: 'Avg (ms)', key: 'avg', width: 12 },
    { header: 'Min (ms)', key: 'min', width: 12 },
    { header: 'Max (ms)', key: 'max', width: 12 },
    { header: 'P95 (ms)', key: 'p95', width: 12 },
  ];
  epSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  epSheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };

  for (const [epPath, ep] of perEndpoint.entries()) {
    const st = calcStats(ep.latencies);
    const total = ep.ok + ep.fail;
    epSheet.addRow({
      name: ep.name,
      path: epPath,
      total,
      ok: ep.ok,
      fail: ep.fail,
      rps: Number((total / elapsedSec).toFixed(2)),
      avg: st.avg,
      min: st.min,
      max: st.max,
      p95: st.p95,
    });
  }

  const timelineSheet = wb.addWorksheet('Per-Second Timeline');
  timelineSheet.columns = [
    { header: 'Second', key: 'second', width: 10 },
    { header: 'Requests (RPS)', key: 'count', width: 16 },
    { header: 'Failed', key: 'fail', width: 12 },
    { header: 'Avg (ms)', key: 'avg', width: 12 },
    { header: 'Min (ms)', key: 'min', width: 12 },
    { header: 'Max (ms)', key: 'max', width: 12 },
  ];
  timelineSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  timelineSheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };

  for (const b of perSecond) {
    const st = calcStats(b.latencies);
    timelineSheet.addRow({
      second: b.second,
      count: b.count,
      fail: b.fail,
      avg: st.avg,
      min: st.min,
      max: st.max,
    });
  }

  await wb.xlsx.writeFile(REPORT_PATH);

  const output = {
    virtualUsers: VIRTUAL_USERS,
    durationSec: Number(elapsedSec.toFixed(2)),
    totalRequests,
    totalSuccess,
    totalFail,
    errorRatePercent: errorRate,
    rps,
    responseTimeMs: overall,
    reportPath: REPORT_PATH,
  };
  console.log(JSON.stringify(output, null, 2));
  if (errorRate > 5) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Load test error:', err);
  process.exit(1);
});
