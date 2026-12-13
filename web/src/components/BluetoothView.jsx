import React, { useState } from 'react';
import { Bluetooth, BluetoothConnected, BluetoothOff, Link2, Radio } from 'lucide-react';
import {
  isHomeDevicePhysicallyConnected,
  isWebBluetoothSupported,
} from '../services/bluetoothService.js';

export default function BluetoothView({
  devices,
  roomsById,
  onConnectBluetooth,
  onDisconnectBluetooth,
}) {
  const [selectedDeviceId, setSelectedDeviceId] = useState(devices[0]?.id || '');
  const [statusMsg, setStatusMsg] = useState('');
  const [statusType, setStatusType] = useState('info'); // 'info' | 'err'
  const [busy, setBusy] = useState(false);

  const webBleReady = isWebBluetoothSupported();
  const connectedDevices = devices.filter(
    (d) => d.bluetooth?.connected && isHomeDevicePhysicallyConnected(d.id)
  );

  async function handleConnectDevice(targetId) {
    if (!targetId) return;
    setBusy(true);
    setStatusType('info');
    setStatusMsg('Opening browser Bluetooth scanner for nearby devices...');
    try {
      const result = await onConnectBluetooth(targetId);
      setStatusType(result?.ok ? 'info' : 'err');
      setStatusMsg(result?.message || '');
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnectDevice(targetId) {
    setBusy(true);
    try {
      await onDisconnectBluetooth(targetId);
      setStatusType('info');
      setStatusMsg('Disconnected nearby Bluetooth device.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div
        className="panel"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 14,
        }}
      >
        <div>
          <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <BluetoothConnected size={20} color="#f97316" />
            Real-Time Nearby Bluetooth (Web Bluetooth GATT)
          </h3>
          <p style={{ margin: '6px 0 0', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
            Only live physical Bluetooth Low Energy devices in range can connect. Out-of-range devices disconnect automatically.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            className="input"
            style={{ minWidth: 200 }}
            value={selectedDeviceId || devices[0]?.id || ''}
            onChange={(e) => setSelectedDeviceId(e.target.value)}
          >
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({roomsById[d.room_id]?.name || 'Home'})
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !webBleReady || !devices.length}
            onClick={() => handleConnectDevice(selectedDeviceId || devices[0]?.id)}
          >
            <Bluetooth size={15} />
            Scan & Connect Nearby Device
          </button>
        </div>
      </div>

      {!webBleReady && (
        <div className="notice-err">
          Web Bluetooth API is not supported in this browser. Open http://localhost:5173/ in Google Chrome or Microsoft Edge with Bluetooth enabled to connect real nearby devices.
        </div>
      )}

      {statusMsg && (
        <div className={statusType === 'err' ? 'notice-err' : 'panel ai-banner'}>{statusMsg}</div>
      )}

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">
            <span>LIVE NEARBY CONNECTIONS</span>
            <BluetoothConnected size={16} color="#f97316" />
          </div>
          <div className="kpi-value">
            {connectedDevices.length} / {devices.length}
          </div>
          <div className="kpi-sub">Active physical GATT sessions</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">
            <span>BROWSER BLUETOOTH</span>
            <Radio size={16} color={webBleReady ? '#16a34a' : '#dc2626'} />
          </div>
          <div className="kpi-value" style={{ fontSize: '1.25rem' }}>
            {webBleReady ? 'Web BLE Ready' : 'Unsupported'}
          </div>
          <div className="kpi-sub">
            {webBleReady ? 'Real-time nearby scanning enabled' : 'Requires Chrome / Edge on localhost or HTTPS'}
          </div>
        </div>
      </div>

      <div className="panel">
        <h3 style={{ marginTop: 0 }}>Home Devices — Live Nearby BLE Status ({devices.length})</h3>
        <div style={{ display: 'grid', gap: 10 }}>
          {devices.map((dev) => {
            const ble = dev.bluetooth || {};
            const isLive = Boolean(ble.connected && isHomeDevicePhysicallyConnected(dev.id));
            const roomName = roomsById[dev.room_id]?.name || 'Home';
            return (
              <div key={dev.id} className="list-row" style={{ flexWrap: 'wrap' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {isLive ? (
                      <Bluetooth size={15} color="#f97316" />
                    ) : (
                      <BluetoothOff size={15} color="#647084" />
                    )}
                    <strong>{dev.name}</strong>
                    <span className="badge badge-user">{roomName}</span>
                    <span className={`badge ${isLive ? 'badge-system' : 'badge-schedule'}`}>
                      {isLive ? `Connected: ${ble.hardwareDeviceName}` : 'Disconnected (No Nearby Device)'}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: 4 }}>
                    {isLive
                      ? `Live GATT session active • Device ID: ${ble.hardwareDeviceId}`
                      : 'Click "Connect Nearby" to scan and pair a real Bluetooth device in range.'}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  {isLive ? (
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={busy}
                      onClick={() => handleDisconnectDevice(dev.id)}
                    >
                      Disconnect
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn"
                      disabled={busy || !webBleReady}
                      onClick={() => handleConnectDevice(dev.id)}
                    >
                      <Link2 size={14} />
                      Connect Nearby
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
