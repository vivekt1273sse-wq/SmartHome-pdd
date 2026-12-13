import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bluetooth,
  Bot,
  Cpu,
  Home,
  LayoutDashboard,
  LogOut,
  Plus,
  Thermometer,
  User,
  Users,
  Zap,
} from 'lucide-react';
import { apiRequest, getStoredToken, openHomeEventStream, setStoredToken } from './api/client.js';
import AuthScreen from './components/AuthScreen.jsx';
import DeviceCard from './components/DeviceCard.jsx';
import AutomationView from './components/AutomationView.jsx';
import AnalyticsView from './components/AnalyticsView.jsx';
import BluetoothView from './components/BluetoothView.jsx';
import ProfileView from './components/ProfileView.jsx';
import {
  connectNearbyBluetoothDevice,
  disconnectNearbyBluetoothDevice,
  getActiveHardwareIds,
  isHomeDevicePhysicallyConnected,
} from './services/bluetoothService.js';

export default function App() {
  const [token, setToken] = useState(() => getStoredToken());
  const [user, setUser] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const [tab, setTab] = useState('dashboard'); // 'dashboard' | 'automation' | 'analytics' | 'activity'
  const [selectedRoomId, setSelectedRoomId] = useState('all');
  const [showRoomModal, setShowRoomModal] = useState(false);
  const [showDeviceModal, setShowDeviceModal] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [newDevice, setNewDevice] = useState({ name: '', type: 'light', room_id: '', wattage_rating: '' });
  const [roomError, setRoomError] = useState('');
  const [deviceError, setDeviceError] = useState('');
  const [modalBusy, setModalBusy] = useState(false);
  const [aiBanner, setAiBanner] = useState(null);
  const [analyticsRefreshKey, setAnalyticsRefreshKey] = useState(0);

  const loadSnapshot = useCallback(async () => {
    await apiRequest('/bluetooth/sync', {
      method: 'POST',
      body: JSON.stringify({ activeHardwareIds: getActiveHardwareIds() }),
    }).catch(() => {});
    const data = await apiRequest('/snapshot');
    setSnapshot(data);
    setAnalyticsRefreshKey((k) => k + 1);
  }, []);

  useEffect(() => {
    if (!token) return;
    apiRequest('/auth/me')
      .then((res) => {
        setUser(res.user);
        return loadSnapshot();
      })
      .catch(() => {
        setStoredToken('');
        setToken('');
        setUser(null);
      });
  }, [token, loadSnapshot]);

  useEffect(() => {
    if (!token || !user) return undefined;
    const close = openHomeEventStream(token, (eventName, payload) => {
      if (eventName === 'telemetry_tick') {
        setSnapshot((prev) => (prev ? { ...prev, rooms: payload.rooms, devices: payload.devices } : prev));
        setAnalyticsRefreshKey((k) => k + 1);
      } else if (eventName === 'home_update') {
        loadSnapshot();
      }
    });
    return close;
  }, [token, user, loadSnapshot]);

  function handleAuthenticated(nextToken, nextUser) {
    setStoredToken(nextToken);
    setToken(nextToken);
    setUser(nextUser);
  }

  function handleLogout() {
    setStoredToken('');
    setToken('');
    setUser(null);
    setSnapshot(null);
  }

  async function handleToggleDevice(deviceId) {
    const res = await apiRequest(`/devices/${deviceId}/toggle`, { method: 'POST' });
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            devices: prev.devices.map((d) => (d.id === deviceId ? res.device : d)),
            activityLogs: res.log ? [res.log, ...prev.activityLogs].slice(0, 30) : prev.activityLogs,
          }
        : prev
    );
  }

  async function handleUpdateDeviceProps(deviceId, propPatch) {
    const res = await apiRequest(`/devices/${deviceId}`, {
      method: 'PATCH',
      body: JSON.stringify({ properties: propPatch }),
    });
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            devices: prev.devices.map((d) => (d.id === deviceId ? res.device : d)),
          }
        : prev
    );
  }

  async function handleDeleteDevice(deviceId) {
    await apiRequest(`/devices/${deviceId}`, { method: 'DELETE' });
    loadSnapshot();
  }

  async function handleToggleRoomOccupancy(room) {
    await apiRequest(`/rooms/${room.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ occupancy: !room.occupancy }),
    });
    loadSnapshot();
  }

  async function handleCreateRoom(e) {
    e.preventDefault();
    setRoomError('');
    if (!newRoomName.trim()) {
      setRoomError('Please enter a room name.');
      return;
    }
    setModalBusy(true);
    try {
      const res = await apiRequest('/rooms', {
        method: 'POST',
        body: JSON.stringify({ name: newRoomName.trim() }),
      });
      setNewRoomName('');
      setShowRoomModal(false);
      if (res?.room?.id) setSelectedRoomId(res.room.id);
      await loadSnapshot();
    } catch (err) {
      setRoomError(err.message || 'Failed to create room.');
    } finally {
      setModalBusy(false);
    }
  }

  async function handleCreateDevice(e) {
    e.preventDefault();
    setDeviceError('');
    const roomId = newDevice.room_id || snapshot?.rooms?.[0]?.id;
    if (!roomId) {
      setDeviceError('Please create a room first before adding a virtual device.');
      return;
    }
    if (!newDevice.name.trim()) {
      setDeviceError('Please enter a device name.');
      return;
    }
    setModalBusy(true);
    try {
      await apiRequest('/devices', {
        method: 'POST',
        body: JSON.stringify({
          room_id: roomId,
          name: newDevice.name.trim(),
          type: newDevice.type,
          is_on: true,
          wattage_rating: newDevice.wattage_rating ? Number(newDevice.wattage_rating) : undefined,
        }),
      });
      setNewDevice({ name: '', type: 'light', room_id: '', wattage_rating: '' });
      setShowDeviceModal(false);
      await loadSnapshot();
    } catch (err) {
      setDeviceError(err.message || 'Failed to add virtual device.');
    } finally {
      setModalBusy(false);
    }
  }

  async function handleSavePreferences(patch) {
    const res = await apiRequest('/preferences', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
    setSnapshot((prev) => (prev ? { ...prev, profile: res.preferences } : prev));
    if (res.preferences?.full_name) {
      setUser((prev) => (prev ? { ...prev, full_name: res.preferences.full_name } : prev));
    }
    setAnalyticsRefreshKey((k) => k + 1);
  }

  async function handleRunAi(simulatedTime = null) {
    const res = await apiRequest('/ai/run', {
      method: 'POST',
      body: JSON.stringify(simulatedTime ? { simulated_time: simulatedTime } : {}),
    });
    setSnapshot(res.snapshot);
    setAiBanner({
      title: `AI Engine (${res.engine}) executed ${res.appliedCount} intelligent action(s)`,
      detail:
        res.actions.length > 0
          ? res.actions.map((a) => `${a.device_name}: ${a.reason}`).join(' • ')
          : 'All room lights, doors, and appliances already match your preferences and occupancy.',
    });
  }

  async function handleCreateRule(payload) {
    await apiRequest('/rules', { method: 'POST', body: JSON.stringify(payload) });
    loadSnapshot();
  }

  async function handleToggleRule(ruleId, enabled) {
    await apiRequest(`/rules/${ruleId}`, { method: 'PATCH', body: JSON.stringify({ enabled }) });
    loadSnapshot();
  }

  async function handleDeleteRule(ruleId) {
    await apiRequest(`/rules/${ruleId}`, { method: 'DELETE' });
    loadSnapshot();
  }

  const handleDisconnectBluetooth = useCallback(async (deviceId, reason = 'Disconnected nearby Bluetooth device') => {
    disconnectNearbyBluetoothDevice(deviceId);
    const res = await apiRequest(`/devices/${deviceId}/bluetooth`, {
      method: 'POST',
      body: JSON.stringify({ connected: false, reason }),
    });
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            devices: prev.devices.map((d) => (d.id === deviceId ? res.device : d)),
            activityLogs: res.log ? [res.log, ...prev.activityLogs].slice(0, 30) : prev.activityLogs,
          }
        : prev
    );
  }, []);

  async function handleConnectBluetooth(deviceId) {
    const picked = await connectNearbyBluetoothDevice(deviceId, (disconnectedId, bleDevice) => {
      handleDisconnectBluetooth(
        disconnectedId,
        `Nearby device "${bleDevice?.name || 'BLE Device'}" moved out of range or disconnected`
      ).catch(() => {});
    });

    if (!picked.ok) {
      return { ok: false, message: picked.reason };
    }

    const res = await apiRequest(`/devices/${deviceId}/bluetooth`, {
      method: 'POST',
      body: JSON.stringify({
        connected: true,
        hardwareDeviceId: picked.hardwareDeviceId,
        hardwareDeviceName: picked.hardwareDeviceName,
      }),
    });
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            devices: prev.devices.map((d) => (d.id === deviceId ? res.device : d)),
            activityLogs: res.log ? [res.log, ...prev.activityLogs].slice(0, 30) : prev.activityLogs,
          }
        : prev
    );
    return { ok: true, message: `Connected real nearby device "${picked.hardwareDeviceName}".` };
  }

  const rooms = snapshot?.rooms || [];
  const devices = snapshot?.devices || [];
  const roomsById = useMemo(() => Object.fromEntries(rooms.map((r) => [r.id, r])), [rooms]);

  const visibleDevices = useMemo(
    () => (selectedRoomId === 'all' ? devices : devices.filter((d) => d.room_id === selectedRoomId)),
    [devices, selectedRoomId]
  );

  const liveWatts = useMemo(
    () => devices.reduce((sum, d) => sum + Number(d.live_watts || 0), 0).toFixed(1),
    [devices]
  );

  const activeCount = useMemo(
    () => devices.filter((d) => (d.type === 'door' ? !d.properties?.locked : d.is_on)).length,
    [devices]
  );

  const bleConnectedCount = useMemo(
    () => devices.filter((d) => d.bluetooth?.connected && isHomeDevicePhysicallyConnected(d.id)).length,
    [devices]
  );

  const avgTemp = useMemo(() => {
    if (!rooms.length) return '24.0';
    return (rooms.reduce((sum, r) => sum + Number(r.ambient_temp_c || 24), 0) / rooms.length).toFixed(1);
  }, [rooms]);

  if (!token || !user) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">
            <Home size={20} />
          </div>
          <div>
            <h1>SmartHome</h1>
            <span>{user.full_name || user.email}</span>
          </div>
        </div>

        <nav className="nav-list">
          <button type="button" className={`nav-btn ${tab === 'dashboard' ? 'active' : ''}`} onClick={() => setTab('dashboard')}>
            <LayoutDashboard size={18} />
            Dashboard & Rooms
          </button>
          <button type="button" className={`nav-btn ${tab === 'automation' ? 'active' : ''}`} onClick={() => setTab('automation')}>
            <Bot size={18} />
            AI Automation
          </button>
          <button type="button" className={`nav-btn ${tab === 'analytics' ? 'active' : ''}`} onClick={() => setTab('analytics')}>
            <BarChart3 size={18} />
            Energy Analytics
          </button>
          <button type="button" className={`nav-btn ${tab === 'bluetooth' ? 'active' : ''}`} onClick={() => setTab('bluetooth')}>
            <Bluetooth size={18} />
            Bluetooth Mesh ({bleConnectedCount}/{devices.length})
          </button>
          <button type="button" className={`nav-btn ${tab === 'activity' ? 'active' : ''}`} onClick={() => setTab('activity')}>
            <Activity size={18} />
            Real-Time Activity
          </button>
          <button type="button" className={`nav-btn ${tab === 'profile' ? 'active' : ''}`} onClick={() => setTab('profile')}>
            <User size={18} />
            Profile & Settings
          </button>
        </nav>

        <div className="sidebar-footer">
          <div className="live-pill">
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="dot" />
              Real-Time Sim
            </span>
            <strong>{liveWatts} W</strong>
          </div>
          <button type="button" className="btn" style={{ justifyContent: 'center' }} onClick={handleLogout}>
            <LogOut size={15} />
            Sign Out
          </button>
        </div>
      </aside>

      <main className="main-content">
        <div className="topbar">
          <div>
            <h2>
              {tab === 'dashboard' && 'Smart Home Dashboard & Virtual Devices'}
              {tab === 'automation' && 'AI-Based Home Automation'}
              {tab === 'analytics' && 'Energy Consumption & Cost Analytics'}
              {tab === 'bluetooth' && 'Bluetooth Low Energy (BLE) Mesh'}
              {tab === 'activity' && 'Real-Time Activity & Telemetry Log'}
              {tab === 'profile' && 'User Profile & Home Preferences'}
            </h2>
            <p>100% software-simulated smart devices, AI rules, and live energy analytics</p>
          </div>
          {tab === 'dashboard' && (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setRoomError('');
                  setShowRoomModal(true);
                }}
              >
                <Plus size={16} />
                Add Room
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setDeviceError('');
                  setNewDevice((prev) => ({
                    ...prev,
                    room_id: selectedRoomId !== 'all' ? selectedRoomId : rooms[0]?.id || '',
                  }));
                  setShowDeviceModal(true);
                }}
              >
                <Plus size={16} />
                Add Virtual Device
              </button>
            </div>
          )}
        </div>

        {tab === 'dashboard' && (
          <>
            <div className="kpi-grid">
              <div className="kpi-card">
                <div className="kpi-label">
                  <span>LIVE POWER LOAD</span>
                  <Zap size={16} color="#f97316" />
                </div>
                <div className="kpi-value">{liveWatts} W</div>
                <div className="kpi-sub">{(Number(liveWatts) / 1000).toFixed(2)} kW instantaneous</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">
                  <span>ACTIVE DEVICES</span>
                  <Cpu size={16} color="#ea580c" />
                </div>
                <div className="kpi-value">
                  {activeCount} / {devices.length}
                </div>
                <div className="kpi-sub">Across {rooms.length} rooms</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">
                  <span>AVG AMBIENT TEMP</span>
                  <Thermometer size={16} color="#f97316" />
                </div>
                <div className="kpi-value">{avgTemp}°C</div>
                <div className="kpi-sub">Target preference: {snapshot?.profile?.preferred_temp_c ?? 23}°C</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">
                  <span>AI AUTOPILOT</span>
                  <Bot size={16} color="#ea580c" />
                </div>
                <div className="kpi-value">{snapshot?.profile?.ai_autopilot_enabled ? 'Active' : 'Paused'}</div>
                <div className="kpi-sub">
                  <button
                    type="button"
                    className="mini-pill active"
                    style={{ marginTop: 4 }}
                    onClick={() => handleRunAi()}
                  >
                    Run AI Scan Now
                  </button>
                </div>
              </div>
            </div>

            {aiBanner && (
              <div
                className="panel ai-banner"
                style={{
                  marginBottom: 16,
                  padding: '14px 18px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                }}
              >
                <div>
                  <strong>{aiBanner.title}</strong>
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: 2 }}>{aiBanner.detail}</div>
                </div>
                <button type="button" className="mini-pill" onClick={() => setAiBanner(null)}>
                  Dismiss
                </button>
              </div>
            )}

            <div className="room-bar">
              <button
                type="button"
                className={`room-chip ${selectedRoomId === 'all' ? 'active' : ''}`}
                onClick={() => setSelectedRoomId('all')}
              >
                All Rooms ({devices.length})
              </button>
              {rooms.map((r) => {
                const count = devices.filter((d) => d.room_id === r.id).length;
                return (
                  <button
                    key={r.id}
                    type="button"
                    className={`room-chip ${selectedRoomId === r.id ? 'active' : ''}`}
                    onClick={() => setSelectedRoomId(r.id)}
                  >
                    <span>{r.name}</span>
                    <span style={{ fontSize: '0.75rem', opacity: 0.75 }}>
                      {r.ambient_temp_c}°C • {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {selectedRoomId !== 'all' && roomsById[selectedRoomId] && (
              <div
                className="panel"
                style={{
                  marginBottom: 16,
                  padding: '12px 16px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Users size={16} color="#f97316" />
                  <span>
                    <strong>{roomsById[selectedRoomId].name}</strong> simulated occupancy:{' '}
                    <strong>{roomsById[selectedRoomId].occupancy ? 'Occupied' : 'Unoccupied'}</strong>
                  </span>
                </div>
                <button
                  type="button"
                  className="btn"
                  onClick={() => handleToggleRoomOccupancy(roomsById[selectedRoomId])}
                >
                  Toggle Occupancy Sensor
                </button>
              </div>
            )}

            <div className="device-grid">
              {visibleDevices.map((dev) => (
                <DeviceCard
                  key={dev.id}
                  device={dev}
                  roomName={roomsById[dev.room_id]?.name || 'Home'}
                  onToggle={handleToggleDevice}
                  onUpdateProps={handleUpdateDeviceProps}
                  onDelete={handleDeleteDevice}
                  onConnectBluetooth={async (id) => {
                    const res = await handleConnectBluetooth(id);
                    if (res?.message) {
                      setAiBanner({
                        title: res.ok ? 'Nearby Bluetooth Connected' : 'Nearby Bluetooth',
                        detail: res.message,
                      });
                    }
                    return res;
                  }}
                  onDisconnectBluetooth={handleDisconnectBluetooth}
                />
              ))}
            </div>
          </>
        )}

        {tab === 'automation' && (
          <AutomationView
            profile={snapshot?.profile}
            rooms={rooms}
            rules={snapshot?.rules || []}
            onSavePreferences={handleSavePreferences}
            onRunAi={handleRunAi}
            onCreateRule={handleCreateRule}
            onToggleRule={handleToggleRule}
            onDeleteRule={handleDeleteRule}
            aiBanner={aiBanner}
          />
        )}

        {tab === 'analytics' && <AnalyticsView refreshKey={analyticsRefreshKey} />}

        {tab === 'bluetooth' && (
          <BluetoothView
            devices={devices}
            roomsById={roomsById}
            onConnectBluetooth={handleConnectBluetooth}
            onDisconnectBluetooth={handleDisconnectBluetooth}
          />
        )}

        {tab === 'activity' && (
          <div className="panel">
            <h3 style={{ marginTop: 0 }}>Recent SmartHome Activity</h3>
            <div style={{ display: 'grid', gap: 10 }}>
              {(snapshot?.activityLogs || []).map((log) => (
                <div key={log.id} className="list-row">
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span className={`badge badge-${log.actor || 'system'}`}>{String(log.actor || 'system').toUpperCase()}</span>
                      <strong>{log.action}</strong>
                      {log.room_name && <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>• {log.room_name}</span>}
                    </div>
                    {log.details && <div style={{ color: 'var(--text-muted)', fontSize: '0.84rem', marginTop: 4 }}>{log.details}</div>}
                  </div>
                  <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
                    {new Date(log.created_at).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'profile' && (
          <ProfileView
            user={user}
            profile={snapshot?.profile}
            roomsCount={rooms.length}
            devicesCount={devices.length}
            rulesCount={(snapshot?.rules || []).length}
            onSavePreferences={handleSavePreferences}
            onLogout={handleLogout}
          />
        )}
      </main>

      {showRoomModal && (
        <div className="modal-backdrop" onClick={() => setShowRoomModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>Create New Room</h3>
            <form onSubmit={handleCreateRoom} className="form-grid">
              <div className="field">
                <label>Room Name (e.g., Study, Balcony, Garage)</label>
                <input
                  className="input"
                  value={newRoomName}
                  onChange={(e) => setNewRoomName(e.target.value)}
                  placeholder="Guest Bedroom"
                  autoFocus
                  required
                />
              </div>
              {roomError && <div className="notice-err">{roomError}</div>}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button type="button" className="btn" onClick={() => setShowRoomModal(false)} disabled={modalBusy}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={modalBusy}>
                  {modalBusy ? 'Creating...' : 'Create Room'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showDeviceModal && (
        <div className="modal-backdrop" onClick={() => setShowDeviceModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>Add Virtual Smart Device</h3>
            <form onSubmit={handleCreateDevice} className="form-grid">
              <div className="field">
                <label>Device Name</label>
                <input
                  className="input"
                  value={newDevice.name}
                  onChange={(e) => setNewDevice((d) => ({ ...d, name: e.target.value }))}
                  placeholder="e.g., Hall Smart Lamp"
                  autoFocus
                  required
                />
              </div>
              <div className="field">
                <label>Device Type</label>
                <select
                  className="input"
                  value={newDevice.type}
                  onChange={(e) => setNewDevice((d) => ({ ...d, type: e.target.value }))}
                >
                  <option value="light">Smart Light</option>
                  <option value="fan">Ceiling Fan</option>
                  <option value="ac">Air Conditioner</option>
                  <option value="tv">Smart TV</option>
                  <option value="door">Smart Door Lock</option>
                </select>
              </div>
              <div className="field">
                <label>Room</label>
                <select
                  className="input"
                  value={newDevice.room_id || rooms[0]?.id || ''}
                  onChange={(e) => setNewDevice((d) => ({ ...d, room_id: e.target.value }))}
                >
                  {rooms.length === 0 ? (
                    <option value="">No rooms available — create a room first</option>
                  ) : (
                    rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div className="field">
                <label>Rated Power (Watts, optional)</label>
                <input
                  className="input"
                  type="number"
                  min={1}
                  placeholder="Auto by device type"
                  value={newDevice.wattage_rating}
                  onChange={(e) => setNewDevice((d) => ({ ...d, wattage_rating: e.target.value }))}
                />
              </div>
              {deviceError && <div className="notice-err">{deviceError}</div>}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button type="button" className="btn" onClick={() => setShowDeviceModal(false)} disabled={modalBusy}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={modalBusy || rooms.length === 0}>
                  {modalBusy ? 'Adding...' : 'Add Device'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
