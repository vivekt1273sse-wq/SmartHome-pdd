import React, { useEffect, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Clock,
  Cpu,
  Home,
  IndianRupee,
  LogOut,
  Mail,
  Save,
  ShieldCheck,
  Thermometer,
  User,
} from 'lucide-react';
import { apiRequest } from '../api/client.js';

function getInitials(name, email) {
  const source = (name || email || 'SH').trim();
  const parts = source.split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

export default function ProfileView({
  user,
  profile,
  roomsCount,
  devicesCount,
  rulesCount,
  onSavePreferences,
  onLogout,
}) {
  const [fullName, setFullName] = useState(profile?.full_name || user?.full_name || '');
  const [preferredTemp, setPreferredTemp] = useState(Number(profile?.preferred_temp_c ?? 23));
  const [quietStart, setQuietStart] = useState(profile?.quiet_hours_start || '23:00');
  const [quietEnd, setQuietEnd] = useState(profile?.quiet_hours_end || '06:30');
  const [inactivityMins, setInactivityMins] = useState(Number(profile?.inactivity_light_off_mins ?? 20));
  const [tariff, setTariff] = useState(String(profile?.electricity_rate_per_kwh ?? 7.5));
  const [currency, setCurrency] = useState(profile?.currency_symbol || '₹');
  const [emailAlerts, setEmailAlerts] = useState(Boolean(profile?.email_alerts_enabled ?? true));
  const [aiAutopilot, setAiAutopilot] = useState(Boolean(profile?.ai_autopilot_enabled ?? true));
  const [ecoMode, setEcoMode] = useState(Boolean(profile?.eco_mode ?? false));
  const [awayMode, setAwayMode] = useState(Boolean(profile?.away_mode ?? false));

  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [saveError, setSaveError] = useState('');
  const [notifStatus, setNotifStatus] = useState('');
  const [notifBusy, setNotifBusy] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setFullName(profile.full_name || user?.full_name || '');
    setPreferredTemp(Number(profile.preferred_temp_c ?? 23));
    setQuietStart(profile.quiet_hours_start || '23:00');
    setQuietEnd(profile.quiet_hours_end || '06:30');
    setInactivityMins(Number(profile.inactivity_light_off_mins ?? 20));
    setTariff(String(profile.electricity_rate_per_kwh ?? 7.5));
    setCurrency(profile.currency_symbol || '₹');
    setEmailAlerts(Boolean(profile.email_alerts_enabled ?? true));
    setAiAutopilot(Boolean(profile.ai_autopilot_enabled ?? true));
    setEcoMode(Boolean(profile.eco_mode ?? false));
    setAwayMode(Boolean(profile.away_mode ?? false));
  }, [profile, user]);

  async function handleSaveProfile(e) {
    e.preventDefault();
    setSaveError('');
    setSaveMessage('');

    const parsedTariff = Number(tariff);
    if (!Number.isFinite(parsedTariff) || parsedTariff <= 0) {
      setSaveError('Electricity tariff must be a positive number.');
      return;
    }

    setSaving(true);
    try {
      await onSavePreferences({
        full_name: fullName.trim() || 'Home Owner',
        preferred_temp_c: Number(preferredTemp),
        quiet_hours_start: quietStart,
        quiet_hours_end: quietEnd,
        inactivity_light_off_mins: Number(inactivityMins),
        electricity_rate_per_kwh: parsedTariff,
        currency_symbol: currency,
        email_alerts_enabled: emailAlerts,
        ai_autopilot_enabled: aiAutopilot,
        eco_mode: ecoMode,
        away_mode: awayMode,
      });
      setSaveMessage('Profile and SmartHome preferences saved.');
    } catch (err) {
      setSaveError(err.message || 'Failed to save profile.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSendTestAlert() {
    setNotifBusy(true);
    setNotifStatus('Sending verification notification...');
    try {
      const res = await apiRequest('/notifications/test', {
        method: 'POST',
        body: JSON.stringify({ email: profile?.email || user?.email }),
      });
      setNotifStatus(
        res.delivery?.sent
          ? `Notification sent to ${res.email} (${res.delivery.provider || 'email'}).`
          : `Delivery notice: ${res.delivery?.error || 'Could not send email.'}`
      );
    } catch (err) {
      setNotifStatus(err.message || 'Failed to send test alert.');
    } finally {
      setNotifBusy(false);
    }
  }

  const displayEmail = profile?.email || user?.email || 'demo@smarthome.app';
  const authModeLabel =
    user?.mode === 'supabase'
      ? 'Supabase + Token Auth'
      : user?.mode === 'demo'
        ? 'Interactive Demo Mode'
        : 'Email Token Session';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div
        className="panel"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 18,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div
            style={{
              width: 68,
              height: 68,
              borderRadius: 20,
              background: 'linear-gradient(145deg, #fb923c, #ea580c)',
              boxShadow: 'var(--neu-orange)',
              color: '#ffffff',
              display: 'grid',
              placeItems: 'center',
              fontSize: '1.35rem',
              fontWeight: 800,
              flexShrink: 0,
            }}
          >
            {getInitials(fullName, displayEmail)}
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.3rem' }}>{fullName || 'Home Owner'}</h3>
            <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginTop: 3, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Mail size={14} />
              <span>{displayEmail}</span>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
              <span className="badge badge-system">
                <ShieldCheck size={12} />
                {authModeLabel}
              </span>
              <span className="badge badge-user">
                <Home size={12} />
                {roomsCount} Rooms • {devicesCount} Devices • {rulesCount} Rules
              </span>
            </div>
          </div>
        </div>

        <button type="button" className="btn btn-danger" onClick={onLogout}>
          <LogOut size={15} />
          Sign Out
        </button>
      </div>

      <form onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div className="two-col">
          <div className="panel">
            <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <User size={18} color="#f97316" />
              Account & Energy Tariff
            </h3>
            <div className="form-grid">
              <div className="field">
                <label>Full Name</label>
                <input
                  className="input"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your Name"
                  required
                />
              </div>
              <div className="field">
                <label>Email Address (Account Identifier)</label>
                <input className="input" type="email" value={displayEmail} disabled />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="field">
                  <label style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <IndianRupee size={13} />
                    Electricity Rate / kWh
                  </label>
                  <input
                    className="input"
                    type="number"
                    step="0.1"
                    min="0.1"
                    value={tariff}
                    onChange={(e) => setTariff(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label>Currency</label>
                  <select className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                    <option value="₹">₹ (INR)</option>
                    <option value="$">$ (USD)</option>
                    <option value="€">€ (EUR)</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          <div className="panel">
            <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Thermometer size={18} color="#f97316" />
              Comfort & Quiet Hours
            </h3>
            <div className="form-grid">
              <div className="control-row">
                <span>Preferred Temperature</span>
                <input
                  type="range"
                  min={18}
                  max={27}
                  step={0.5}
                  value={preferredTemp}
                  onChange={(e) => setPreferredTemp(Number(e.target.value))}
                />
                <strong>{preferredTemp}°C</strong>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="field">
                  <label style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <Clock size={13} />
                    Quiet Hours Start
                  </label>
                  <input
                    className="input"
                    type="time"
                    value={quietStart}
                    onChange={(e) => setQuietStart(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <Clock size={13} />
                    Quiet Hours End
                  </label>
                  <input
                    className="input"
                    type="time"
                    value={quietEnd}
                    onChange={(e) => setQuietEnd(e.target.value)}
                  />
                </div>
              </div>
              <div className="field">
                <label>Auto-Off Lights in Empty Rooms After</label>
                <select
                  className="input"
                  value={inactivityMins}
                  onChange={(e) => setInactivityMins(Number(e.target.value))}
                >
                  {[5, 10, 15, 20, 30, 45].map((m) => (
                    <option key={m} value={m}>
                      {m} minutes
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>

        <div className="panel">
          <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Cpu size={18} color="#f97316" />
            Smart Modes & Email Notifications
          </h3>
          <div className="two-col">
            <div className="form-grid">
              <div className="control-row">
                <span>AI Autopilot</span>
                <button
                  type="button"
                  className={`switch ${aiAutopilot ? 'on' : ''}`}
                  onClick={() => setAiAutopilot((v) => !v)}
                />
              </div>
              <div className="control-row">
                <span>Eco Cooling Mode</span>
                <button
                  type="button"
                  className={`switch ${ecoMode ? 'on' : ''}`}
                  onClick={() => setEcoMode((v) => !v)}
                />
              </div>
              <div className="control-row">
                <span>Away Security Mode</span>
                <button
                  type="button"
                  className={`switch ${awayMode ? 'on' : ''}`}
                  onClick={() => setAwayMode((v) => !v)}
                />
              </div>
            </div>

            <div className="form-grid">
              <div className="control-row">
                <span>Email Alerts (Security, AI & Bills)</span>
                <button
                  type="button"
                  className={`switch ${emailAlerts ? 'on' : ''}`}
                  onClick={() => setEmailAlerts((v) => !v)}
                />
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-emerald"
                  onClick={handleSendTestAlert}
                  disabled={notifBusy}
                >
                  <BellRing size={15} />
                  {notifBusy ? 'Sending...' : 'Send Test Notification'}
                </button>
              </div>
              {notifStatus && <div className="notice-ok">{notifStatus}</div>}
            </div>
          </div>
        </div>

        {saveError && <div className="notice-err">{saveError}</div>}
        {saveMessage && (
          <div className="notice-ok" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={16} />
            <span>{saveMessage}</span>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            <Save size={16} />
            {saving ? 'Saving Profile...' : 'Save Profile Changes'}
          </button>
        </div>
      </form>
    </div>
  );
}
