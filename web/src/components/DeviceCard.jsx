import React from 'react';
import {
  AirVent,
  Bluetooth,
  BluetoothOff,
  DoorClosed,
  DoorOpen,
  Fan,
  Lightbulb,
  Link2,
  Lock,
  Trash2,
  Tv,
  Unlock,
} from 'lucide-react';
import {
  isHomeDevicePhysicallyConnected,
  isWebBluetoothSupported,
} from '../services/bluetoothService.js';

function renderDeviceIcon(device) {
  switch (device.type) {
    case 'light':
      return <Lightbulb size={20} />;
    case 'fan':
      return <Fan size={20} />;
    case 'ac':
      return <AirVent size={20} />;
    case 'tv':
      return <Tv size={20} />;
    case 'door':
      return device.properties?.isOpen ? <DoorOpen size={20} /> : <DoorClosed size={20} />;
    default:
      return <Lightbulb size={20} />;
  }
}

export default function DeviceCard({
  device,
  roomName,
  onToggle,
  onUpdateProps,
  onDelete,
  onConnectBluetooth,
  onDisconnectBluetooth,
}) {
  const props = device.properties || {};
  const ble = device.bluetooth || props.bluetooth || {};
  const isBleLive = Boolean(ble.connected && isHomeDevicePhysicallyConnected(device.id));
  const isDoor = device.type === 'door';
  const isActive = isDoor ? Boolean(props.locked) : Boolean(device.is_on);

  return (
    <div className={`device-card ${device.is_on ? 'is-on' : ''}`}>
      <div className="device-head">
        <div className="device-title">
          <div className="device-icon">{renderDeviceIcon(device)}</div>
          <div>
            <div className="device-name">{device.name}</div>
            <div className="device-meta">
              {roomName} • {device.status} • {device.live_watts}W
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className={`switch ${isActive ? 'on' : ''}`}
            onClick={() => onToggle(device.id)}
            title={isDoor ? (props.locked ? 'Unlock door' : 'Lock door') : 'Toggle device'}
            aria-label={`Toggle ${device.name}`}
          />
          <button
            type="button"
            className="btn"
            style={{ padding: '6px 8px', borderColor: 'transparent', background: 'transparent', color: '#647084', boxShadow: 'none' }}
            onClick={() => onDelete(device.id)}
            title="Remove virtual device"
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>

      <div className="device-controls">
        {device.type === 'light' && (
          <>
            <div className="control-row">
              <span>Brightness</span>
              <input
                type="range"
                min={10}
                max={100}
                value={props.brightness ?? 80}
                disabled={!device.is_on}
                onChange={(e) => onUpdateProps(device.id, { brightness: Number(e.target.value) })}
              />
              <strong>{props.brightness ?? 80}%</strong>
            </div>
            <div className="control-row">
              <span>Warmth</span>
              <div className="pill-group">
                {[2700, 3500, 5000].map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={`mini-pill ${props.colorTemp === k ? 'active' : ''}`}
                    onClick={() => onUpdateProps(device.id, { colorTemp: k })}
                  >
                    {k === 2700 ? 'Warm' : k === 3500 ? 'Soft' : 'Daylight'}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {device.type === 'fan' && (
          <>
            <div className="control-row">
              <span>Speed</span>
              <div className="pill-group">
                {[1, 2, 3, 4, 5].map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    className={`mini-pill ${props.speed === spd ? 'active' : ''}`}
                    onClick={() => onUpdateProps(device.id, { speed: spd })}
                  >
                    {spd}
                  </button>
                ))}
              </div>
            </div>
            <div className="control-row">
              <span>Oscillate</span>
              <button
                type="button"
                className={`mini-pill ${props.oscillate ? 'active' : ''}`}
                onClick={() => onUpdateProps(device.id, { oscillate: !props.oscillate })}
              >
                {props.oscillate ? 'Enabled' : 'Fixed'}
              </button>
            </div>
          </>
        )}

        {device.type === 'ac' && (
          <>
            <div className="control-row">
              <span>Target Temp</span>
              <input
                type="range"
                min={16}
                max={30}
                value={props.targetTemp ?? 23}
                onChange={(e) => onUpdateProps(device.id, { targetTemp: Number(e.target.value) })}
              />
              <strong>{props.targetTemp ?? 23}°C</strong>
            </div>
            <div className="control-row">
              <span>Mode</span>
              <div className="pill-group">
                {['cool', 'eco', 'fan', 'dry'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`mini-pill ${props.mode === m ? 'active' : ''}`}
                    onClick={() => onUpdateProps(device.id, { mode: m })}
                  >
                    {m.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {device.type === 'tv' && (
          <>
            <div className="control-row">
              <span>Volume</span>
              <input
                type="range"
                min={0}
                max={100}
                value={props.volume ?? 28}
                disabled={!device.is_on}
                onChange={(e) => onUpdateProps(device.id, { volume: Number(e.target.value) })}
              />
              <strong>{props.volume ?? 28}</strong>
            </div>
            <div className="control-row">
              <span>Source</span>
              <div className="pill-group">
                {['Stream', 'HDMI1', 'TV'].map((src) => (
                  <button
                    key={src}
                    type="button"
                    className={`mini-pill ${props.input === src ? 'active' : ''}`}
                    onClick={() => onUpdateProps(device.id, { input: src })}
                  >
                    {src}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {device.type === 'door' && (
          <div className="control-row">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {props.locked ? <Lock size={14} color="#16a34a" /> : <Unlock size={14} color="#ea580c" />}
              {props.locked ? 'Secured' : 'Unlocked'}
            </span>
            <div className="pill-group">
              <button
                type="button"
                className={`mini-pill ${props.isOpen ? 'active' : ''}`}
                onClick={() =>
                  onUpdateProps(device.id, {
                    isOpen: !props.isOpen,
                    locked: props.isOpen ? props.locked : false,
                  })
                }
              >
                {props.isOpen ? 'Close Door' : 'Open Door'}
              </button>
              <button
                type="button"
                className={`mini-pill ${props.autoLock ? 'active' : ''}`}
                onClick={() => onUpdateProps(device.id, { autoLock: !props.autoLock })}
              >
                Auto-Lock {props.autoLock ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>
        )}

        <div
          className="control-row"
          style={{
            paddingTop: 8,
            marginTop: 2,
            borderTop: '1px dashed rgba(148, 163, 184, 0.28)',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.78rem' }}>
            {isBleLive ? (
              <Bluetooth size={14} color="#f97316" />
            ) : (
              <BluetoothOff size={14} color="#647084" />
            )}
            <span style={{ color: isBleLive ? '#ea580c' : 'var(--text-muted)', fontWeight: 600 }}>
              {isBleLive ? `BLE: ${ble.hardwareDeviceName}` : 'No Nearby BLE'}
            </span>
          </span>
          <div className="pill-group">
            {isBleLive ? (
              <button
                type="button"
                className="mini-pill active"
                onClick={() => onDisconnectBluetooth?.(device.id)}
              >
                Disconnect BLE
              </button>
            ) : (
              <button
                type="button"
                className="mini-pill"
                disabled={!isWebBluetoothSupported()}
                title={
                  isWebBluetoothSupported()
                    ? 'Scan & connect a real nearby Bluetooth device'
                    : 'Use Chrome or Edge on localhost/HTTPS for Web Bluetooth'
                }
                onClick={() => onConnectBluetooth?.(device.id)}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <Link2 size={11} />
                  Connect Nearby
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
