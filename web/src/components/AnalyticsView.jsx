import React, { useEffect, useState } from 'react';
import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js';
import { Bar, Doughnut, Line } from 'react-chartjs-2';
import { IndianRupee, Lightbulb, Mail, TrendingDown, Zap } from 'lucide-react';
import { apiRequest } from '../api/client.js';

function formatInr(amount, symbol = '₹') {
  return `${symbol}${Number(amount || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Tooltip,
  Legend,
  Filler
);

const CHART_COLORS = ['#f97316', '#fb923c', '#ea580c', '#fdba74', '#f59e0b', '#94a3b8'];

export default function AnalyticsView({ refreshKey }) {
  const [period, setPeriod] = useState('weekly');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [emailStatus, setEmailStatus] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest(`/analytics/energy?period=${period}`)
      .then((data) => {
        if (active) setReport(data);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [period, refreshKey]);

  async function handleEmailReport() {
    setEmailStatus('Sending report via Resend...');
    try {
      const res = await apiRequest('/analytics/send-report', {
        method: 'POST',
        body: JSON.stringify({ period }),
      });
      setEmailStatus(
        res.delivery?.simulated
          ? 'Energy report logged in simulated Resend inbox (configure RESEND_API_KEY for live email).'
          : 'Energy report delivered to your email via Resend!'
      );
    } catch (err) {
      setEmailStatus(err.message);
    }
  }

  if (loading && !report) {
    return <div className="panel">Loading energy analytics...</div>;
  }

  const currency = report?.currencySymbol || '₹';
  const ratePerKwh = Number(report?.ratePerKwh ?? 7.5);

  const lineData = {
    labels: report?.labels || [],
    datasets: [
      {
        label: 'Energy Used (kWh)',
        data: report?.kwhSeries || [],
        borderColor: '#f97316',
        backgroundColor: 'rgba(249, 115, 22, 0.16)',
        fill: true,
        tension: 0.35,
      },
      {
        label: `Estimated Cost (${currency})`,
        data: report?.costSeries || [],
        borderColor: '#ea580c',
        borderDash: [5, 5],
        fill: false,
        tension: 0.35,
        yAxisID: 'yCost',
      },
    ],
  };

  const roomData = {
    labels: (report?.roomBreakdown || []).map((r) => r.room),
    datasets: [
      {
        data: (report?.roomBreakdown || []).map((r) => r.kwh),
        backgroundColor: CHART_COLORS,
        borderWidth: 0,
      },
    ],
  };

  const deviceData = {
    labels: (report?.deviceBreakdown || []).slice(0, 7).map((d) => d.name),
    datasets: [
      {
        label: 'kWh',
        data: (report?.deviceBreakdown || []).slice(0, 7).map((d) => d.kwh),
        backgroundColor: '#f97316',
        borderRadius: 8,
      },
    ],
  };

  const commonOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { labels: { color: '#334155' } },
    },
    scales: {
      x: { ticks: { color: '#647084' }, grid: { color: 'rgba(100, 116, 139, 0.12)' } },
      y: { ticks: { color: '#647084' }, grid: { color: 'rgba(100, 116, 139, 0.12)' } },
    },
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="topbar" style={{ marginBottom: 4 }}>
        <div className="pill-group">
          {['daily', 'weekly', 'monthly'].map((p) => (
            <button
              key={p}
              type="button"
              className={`btn ${period === p ? 'btn-primary' : ''}`}
              onClick={() => setPeriod(p)}
            >
              {p.charAt(0).toUpperCase() + p.slice(1)} Report
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-emerald" onClick={handleEmailReport}>
          <Mail size={16} />
          Email Report via Resend
        </button>
      </div>

      {emailStatus && (
        <div className="panel notice-ok" style={{ padding: '12px 16px' }}>
          {emailStatus}
        </div>
      )}

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">
            <span>{period.toUpperCase()} CONSUMPTION</span>
            <Zap size={16} color="#f97316" />
          </div>
          <div className="kpi-value">{report?.totalKwh ?? 0} kWh</div>
          <div className="kpi-sub">Live load: {report?.liveTotalWatts ?? 0} W</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">
            <span>ESTIMATED ELECTRICITY COST</span>
            <IndianRupee size={16} color="#ea580c" />
          </div>
          <div className="kpi-value">{formatInr(report?.estimatedCost ?? 0, currency)}</div>
          <div className="kpi-sub">Tariff: {formatInr(ratePerKwh, currency)}/kWh</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">
            <span>PROJECTED MONTHLY BILL</span>
            <TrendingDown size={16} color="#16a34a" />
          </div>
          <div className="kpi-value">
            {formatInr((report?.projectedMonthlyKwh ?? 0) * ratePerKwh, currency)}
          </div>
          <div className="kpi-sub">{report?.projectedMonthlyKwh ?? 0} kWh projected</div>
        </div>
      </div>

      <div className="panel">
        <h3 style={{ marginTop: 0 }}>Energy Usage & Cost Trend ({period}) — Chart.js</h3>
        <div className="chart-box">
          <Line
            data={lineData}
            options={{
              ...commonOptions,
              scales: {
                x: commonOptions.scales.x,
                y: { ...commonOptions.scales.y, title: { display: true, text: 'kWh', color: '#647084' } },
                yCost: {
                  position: 'right',
                  ticks: {
                    color: '#ea580c',
                    callback: (val) => `${currency}${val}`,
                  },
                  grid: { drawOnChartArea: false },
                },
              },
            }}
          />
        </div>
      </div>

      <div className="two-col">
        <div className="panel">
          <h3 style={{ marginTop: 0 }}>Consumption by Room</h3>
          <div className="chart-box">
            <Doughnut
              data={roomData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { position: 'bottom', labels: { color: '#334155' } } },
              }}
            />
          </div>
        </div>

        <div className="panel">
          <h3 style={{ marginTop: 0 }}>Top Consuming Virtual Devices</h3>
          <div className="chart-box">
            <Bar data={deviceData} options={commonOptions} />
          </div>
        </div>
      </div>

      {report?.kotlinInsights && (
        <div className="panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            <h3 style={{ margin: 0 }}>
              Kotlin Room Efficiency & Peak-Load Forecast
            </h3>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <span className="badge badge-user">Engine: {report.kotlinInsights.engine}</span>
              <span className={`badge ${report.kotlinInsights.peakRiskLevel === 'Low' ? 'badge-system' : 'badge-ai'}`}>
                Peak Risk: {report.kotlinInsights.peakRiskLevel}
              </span>
              <span className="badge badge-schedule">
                Est. Monthly Run: {formatInr(report.kotlinInsights.projectedMonthlyInr, currency)}
              </span>
            </div>
          </div>

          <div className="kpi-grid" style={{ marginBottom: 14 }}>
            {(report.kotlinInsights.roomGrades || []).map((rg) => (
              <div key={rg.roomId} className="list-row">
                <div>
                  <strong>{rg.roomName}</strong>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: 2 }}>{rg.statusNote}</div>
                </div>
                <span className={`badge ${rg.grade === 'C' ? 'badge-schedule' : 'badge-ai'}`}>
                  Grade {rg.grade}
                </span>
              </div>
            ))}
          </div>

          <div style={{ display: 'grid', gap: 8 }}>
            {(report.kotlinInsights.recommendations || []).map((rec, idx) => (
              <div key={idx} className="list-row ai-banner">
                <span>{rec}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="panel">
        <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Lightbulb size={18} color="#f97316" />
          AI Energy-Saving Suggestions ({report?.aiEngine || 'python-ai'})
        </h3>
        <div style={{ display: 'grid', gap: 10 }}>
          {(report?.suggestions || []).map((s) => (
            <div
              key={s.id}
              className="list-row ai-banner"
              style={{ flexWrap: 'wrap' }}
            >
              <div>
                <strong>{s.title}</strong>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: 4 }}>{s.detail}</div>
              </div>
              <span className="badge badge-ai">Save ~{s.estimated_monthly_savings_kwh} kWh/mo</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
