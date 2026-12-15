import { handleStaticDemoRequest } from './staticDemo.js';

const API_BASE = import.meta.env.VITE_API_URL || '/api';

const IS_STATIC_DEMO =
  import.meta.env.VITE_STATIC_DEMO === 'true' ||
  (typeof window !== 'undefined' &&
    window.location.hostname.endsWith('.github.io') &&
    !import.meta.env.VITE_API_URL);

export function getStoredToken() {
  return localStorage.getItem('smarthome_token') || '';
}

export function setStoredToken(token) {
  if (token) localStorage.setItem('smarthome_token', token);
  else localStorage.removeItem('smarthome_token');
}

export async function apiRequest(path, options = {}) {
  if (IS_STATIC_DEMO) {
    return handleStaticDemoRequest(path, options);
  }

  const token = getStoredToken();
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function openHomeEventStream(token, onEvent) {
  if (IS_STATIC_DEMO) {
    return () => {};
  }

  const es = new EventSource(`${API_BASE}/stream?token=${encodeURIComponent(token)}`);
  es.addEventListener('home_update', (e) => {
    try {
      onEvent('home_update', JSON.parse(e.data));
    } catch {
      // ignore malformed frames
    }
  });
  es.addEventListener('telemetry_tick', (e) => {
    try {
      onEvent('telemetry_tick', JSON.parse(e.data));
    } catch {
      // ignore malformed frames
    }
  });
  return () => es.close();
}
