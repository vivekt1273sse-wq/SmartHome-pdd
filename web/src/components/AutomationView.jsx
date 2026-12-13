import React, { useState } from 'react';
import { BellRing, Bot, Clock, Play, Plus, Sparkles, Trash2 } from 'lucide-react';
import { apiRequest } from '../api/client.js';

export default function AutomationView({
  profile,
  rooms,
  rules,
  onSavePreferences,
  onRunAi,
  onCreateRule,
  onToggleRule,
  onDeleteRule,
  aiBanner,
}) {
  const [name, setName] = useState('');
  const [scheduleTime, setScheduleTime] = useState('22:30');
  const [targetRoom, setTargetRoom] = useState('All');
  const [deviceType, setDeviceType] = useState('light');
  const [actionMode, setActionMode] = useState('off'); // 'off' | 'on' | 'lock'
  const [testEmail, setTestEmail] = useState(profile?.email || '');
  const [notifStatus, setNotifStatus] = useState('');

  async function handleTestNotification() {
    setNotifStatus('Sending test Resend notification...');
    try {
      const res = await apiRequest('/notifications/test', {
        method: 'POST',
        body: JSON.stringify({ email: testEmail || profile?.email }),
      });
      if (res.delivery?.sent) {
        setNotifStatus(`Test notification delivered to ${res.email} via Resend.`);
      } else {
        setNotifStatus(`Resend notice: ${res.delivery?.error || 'Could not deliver email'}`);
      }
    } catch (err) {
      setNotifStatus(err.message);
    }
  }

  async function handleAddRule(e) {
    e.preventDefault();
    if (!name.trim()) return;

    const condition_json = targetRoom === 'All' ? {} : { room: targetRoom };
    let action_json = {};
    if (actionMode === 'lock') {
      action_json = { lockDoors: true };
    } else if (actionMode === 'off') {
      action_json = { turnOffTypes: [deviceType] };
    } else {
      condition_json.deviceType = deviceType;
      action_json = { is_on: true };
    }

    await onCreateRule({
      name,
      description: `At ${scheduleTime}, ${actionMode === 'lock' ? 'lock smart doors' : `turn ${actionMode.toUpperCase()} ${deviceType}s`} in ${targetRoom}.`,
      trigger_type: 'schedule',
      schedule_time: scheduleTime,
      condition_json,
      action_json,
    });
    setName('');
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="panel" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 14 }}>
        <div>
          <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Bot size={20} color="#ea580c" />
            Python AI Automation Control
          </h3>
          <p style={{ margin: '6px 0 0', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
            Automatically detects empty rooms, enforces quiet hours, optimizes AC setpoints, and runs time schedules.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary" onClick={() => onRunAi()}>
            <Sparkles size={16} />
            Run AI Cycle Now
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              const tonight = new Date();
              tonight.setHours(23, 0, 0, 0);
              onRunAi(tonight.toISOString());
            }}
          >
            <Play size={15} />
            Simulate 23:00 Night Schedule
          </button>
        </div>
      </div>

      {aiBanner && (
        <div className="panel ai-banner" style={{ padding: '14px 18px' }}>
          <strong>{aiBanner.title}</strong>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.86rem', marginTop: 4 }}>{aiBanner.detail}</div>
        </div>
      )}

      <div className="two-col">
        <div className="panel">
          <h3 style={{ marginTop: 0 }}>User Preferences & AI Modes</h3>
          <div className="form-grid">
            <div className="control-row">
              <span>AI Autopilot (Background Optimization)</span>
              <button
                type="button"
                className={`switch ${profile?.ai_autopilot_enabled ? 'on' : ''}`}
                onClick={() => onSavePreferences({ ai_autopilot_enabled: !profile?.ai_autopilot_enabled })}
              />
            </div>
            <div className="control-row">
              <span>Eco Cooling Mode (Target 25°C Eco)</span>
              <button
                type="button"
                className={`switch ${profile?.eco_mode ? 'on' : ''}`}
                onClick={() => onSavePreferences({ eco_mode: !profile?.eco_mode })}
              />
            </div>
            <div className="control-row">
              <span>Away Mode (Lock Doors & Power Down)</span>
              <button
                type="button"
                className={`switch ${profile?.away_mode ? 'on' : ''}`}
                onClick={() => onSavePreferences({ away_mode: !profile?.away_mode })}
              />
            </div>
            <div className="control-row">
              <span>Preferred Temperature ({profile?.preferred_temp_c ?? 23}°C)</span>
              <input
                type="range"
                min={18}
                max={27}
                step={0.5}
                value={profile?.preferred_temp_c ?? 23}
                onChange={(e) => onSavePreferences({ preferred_temp_c: Number(e.target.value) })}
              />
            </div>
            <div className="control-row">
              <span>Auto-Off Idle Lights After</span>
              <select
                className="input"
                style={{ width: 140, padding: '6px 10px' }}
                value={profile?.inactivity_light_off_mins ?? 20}
                onChange={(e) => onSavePreferences({ inactivity_light_off_mins: Number(e.target.value) })}
              >
                {[5, 10, 15, 20, 30, 45].map((m) => (
                  <option key={m} value={m}>
                    {m} mins
                  </option>
                ))}
              </select>
            </div>
            <div className="control-row">
              <span>Electricity Tariff ({profile?.currency_symbol || '₹'}/kWh)</span>
              <select
                className="input"
                style={{ width: 140, padding: '6px 10px' }}
                value={Number(profile?.electricity_rate_per_kwh ?? 7.5)}
                onChange={(e) =>
                  onSavePreferences({
                    electricity_rate_per_kwh: Number(e.target.value),
                    currency_symbol: '₹',
                  })
                }
              >
                {[5.5, 6.5, 7.5, 8.5, 10.0].map((r) => (
                  <option key={r} value={r}>
                    ₹{r.toFixed(2)}/kWh
                  </option>
                ))}
              </select>
            </div>
            <div className="control-row">
              <span>Email Notifications (Resend Alerts)</span>
              <button
                type="button"
                className={`switch ${profile?.email_alerts_enabled ? 'on' : ''}`}
                onClick={() => onSavePreferences({ email_alerts_enabled: !profile?.email_alerts_enabled })}
              />
            </div>
            <div className="control-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <input
                className="input"
                type="email"
                style={{ flex: 1, minWidth: 160, padding: '8px 10px' }}
                placeholder="Alert recipient email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
              />
              <button type="button" className="btn btn-emerald" onClick={handleTestNotification}>
                <BellRing size={14} />
                Test Resend Alert
              </button>
            </div>
            {notifStatus && <div className="notice-ok">{notifStatus}</div>}
          </div>
        </div>

        <div className="panel">
          <h3 style={{ marginTop: 0 }}>Create Time / Schedule Rule</h3>
          <form onSubmit={handleAddRule} className="form-grid">
            <div className="field">
              <label>Rule Name</label>
              <input
                className="input"
                placeholder="e.g., Turn off Kitchen Lights at Night"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div className="field">
                <label>Time (24h)</label>
                <input
                  className="input"
                  type="time"
                  value={scheduleTime}
                  onChange={(e) => setScheduleTime(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>Room</label>
                <select className="input" value={targetRoom} onChange={(e) => setTargetRoom(e.target.value)}>
                  <option value="All">All Rooms</option>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.name}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div className="field">
                <label>Device Type</label>
                <select className="input" value={deviceType} onChange={(e) => setDeviceType(e.target.value)}>
                  <option value="light">Lights</option>
                  <option value="fan">Fans</option>
                  <option value="ac">AC</option>
                  <option value="tv">Smart TV</option>
                  <option value="door">Smart Door</option>
                </select>
              </div>
              <div className="field">
                <label>Action</label>
                <select className="input" value={actionMode} onChange={(e) => setActionMode(e.target.value)}>
                  <option value="off">Switch OFF</option>
                  <option value="on">Switch ON</option>
                  <option value="lock">Lock Doors</option>
                </select>
              </div>
            </div>
            <button type="submit" className="btn btn-primary" style={{ justifyContent: 'center' }}>
              <Plus size={16} />
              Add Automation Rule
            </button>
          </form>
        </div>
      </div>

      <div className="panel">
        <h3 style={{ marginTop: 0 }}>Active Automation Rules ({rules.length})</h3>
        <div style={{ display: 'grid', gap: 10 }}>
          {rules.map((rule) => (
            <div key={rule.id} className="list-row">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                  <span>{rule.name}</span>
                  <span className={`badge ${rule.trigger_type === 'schedule' ? 'badge-schedule' : 'badge-ai'}`}>
                    <Clock size={11} />
                    {rule.schedule_time ? `Schedule ${rule.schedule_time}` : rule.trigger_type}
                  </span>
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: 4 }}>{rule.description}</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button
                  type="button"
                  className={`switch ${rule.enabled ? 'on' : ''}`}
                  onClick={() => onToggleRule(rule.id, !rule.enabled)}
                />
                <button
                  type="button"
                  className="btn btn-danger"
                  style={{ padding: '6px 10px' }}
                  onClick={() => onDeleteRule(rule.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
