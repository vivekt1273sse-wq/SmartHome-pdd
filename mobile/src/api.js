import { Platform } from 'react-native';

// Android emulator uses 10.0.2.2 to reach host localhost; iOS simulator/web uses localhost.
const DEFAULT_HOST = Platform.OS === 'android' ? 'http://10.0.2.2:4000/api' : 'http://localhost:4000/api';
export const API_BASE = process.env.EXPO_PUBLIC_API_URL || DEFAULT_HOST;

export async function mobileApi(path, token = '', options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
