import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { mobileApi } from './src/api';

export default function App() {
  const [token, setToken] = useState('');
  const [user, setUser] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [period, setPeriod] = useState('weekly');
  const [tab, setTab] = useState('devices'); // 'devices' | 'ai' | 'energy'
  const [selectedRoomId, setSelectedRoomId] = useState('all');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const refreshData = useCallback(
    async (authToken = token, activePeriod = period) => {
      if (!authToken) return;
      const [snap, energy] = await Promise.all([
        mobileApi('/snapshot', authToken),
        mobileApi(`/analytics/energy?period=${activePeriod}`, authToken),
      ]);
      setSnapshot(snap);
      setAnalytics(energy);
    },
    [token, period]
  );

  useEffect(() => {
    if (!token) return undefined;
    const id = setInterval(() => {
      refreshData(token, period).catch(() => {});
    }, 8000);
    return () => clearInterval(id);
  }, [token, period, refreshData]);

  async function handleDemoLogin() {
    setError('');
    setLoading(true);
    try {
      const data = await mobileApi('/auth/demo', '', { method: 'POST' });
      setToken(data.token);
      setUser(data.user);
      await refreshData(data.token, period);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleEmailLogin() {
    setError('');
    setLoading(true);
    try {
      const data = await mobileApi('/auth/login', '', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setToken(data.token);
      setUser(data.user);
      await refreshData(data.token, period);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleToggleDevice(deviceId) {
    await mobileApi(`/devices/${deviceId}/toggle`, token, { method: 'POST' });
    await refreshData(token, period);
  }

  async function handleTogglePreference(key, currentVal) {
    await mobileApi('/preferences', token, {
      method: 'PUT',
      body: JSON.stringify({ [key]: !currentVal }),
    });
    await refreshData(token, period);
  }

  async function handleRunAi() {
    setLoading(true);
    try {
      await mobileApi('/ai/run', token, { method: 'POST', body: JSON.stringify({}) });
      await refreshData(token, period);
    } finally {
      setLoading(false);
    }
  }

  if (!token || !user) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar style="dark" />
        <View style={styles.authBox}>
          <Text style={styles.title}>SmartHome Mobile</Text>
          <Text style={styles.subtitle}>Remote Control • AI Automation • Energy Analytics</Text>

          <TouchableOpacity style={styles.primaryBtn} onPress={handleDemoLogin} disabled={loading}>
            <Text style={styles.primaryBtnText}>Launch Demo SmartHome</Text>
          </TouchableOpacity>

          <TextInput
            style={styles.input}
            placeholder="Email"
            placeholderTextColor="#94a3b8"
            autoCapitalize="none"
            value={email}
            onChangeText={setEmail}
          />
          <TextInput
            style={styles.input}
            placeholder="Password"
            placeholderTextColor="#94a3b8"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
          />
          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <TouchableOpacity style={styles.secondaryBtn} onPress={handleEmailLogin} disabled={loading}>
            <Text style={styles.secondaryBtnText}>Sign In with Supabase</Text>
          </TouchableOpacity>
          {loading ? <ActivityIndicator color="#f97316" style={{ marginTop: 12 }} /> : null}
        </View>
      </SafeAreaView>
    );
  }

  const rooms = snapshot?.rooms || [];
  const devices = snapshot?.devices || [];
  const filteredDevices =
    selectedRoomId === 'all' ? devices : devices.filter((d) => d.room_id === selectedRoomId);
  const liveWatts = devices.reduce((sum, d) => sum + Number(d.live_watts || 0), 0).toFixed(1);

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitle}>SmartHome</Text>
          <Text style={styles.headerSub}>Live Load: {liveWatts} W</Text>
        </View>
        <TouchableOpacity
          style={styles.logoutBtn}
          onPress={() => {
            setToken('');
            setUser(null);
          }}
        >
          <Text style={styles.logoutText}>Sign Out</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.tabRow}>
        {[
          ['devices', 'Devices'],
          ['ai', 'AI Rules'],
          ['energy', 'Energy'],
        ].map(([key, label]) => (
          <TouchableOpacity
            key={key}
            style={[styles.tabBtn, tab === key && styles.tabBtnActive]}
            onPress={() => setTab(key)}
          >
            <Text style={[styles.tabText, tab === key && styles.tabTextActive]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView contentContainerStyle={styles.scrollBody}>
        {tab === 'devices' && (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.roomScroll}>
              <TouchableOpacity
                style={[styles.roomPill, selectedRoomId === 'all' && styles.roomPillActive]}
                onPress={() => setSelectedRoomId('all')}
              >
                  <Text style={[styles.roomPillText, selectedRoomId === 'all' && styles.roomPillTextActive]}>All ({devices.length})</Text>
              </TouchableOpacity>
              {rooms.map((r) => (
                <TouchableOpacity
                  key={r.id}
                  style={[styles.roomPill, selectedRoomId === r.id && styles.roomPillActive]}
                  onPress={() => setSelectedRoomId(r.id)}
                >
                  <Text style={[styles.roomPillText, selectedRoomId === r.id && styles.roomPillTextActive]}>
                    {r.name} ({r.ambient_temp_c}°C)
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {filteredDevices.map((dev) => {
              const isDoor = dev.type === 'door';
              const switchValue = isDoor ? Boolean(dev.properties?.locked) : Boolean(dev.is_on);
              return (
                <View key={dev.id} style={styles.card}>
                  <View style={styles.cardRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardTitle}>{dev.name}</Text>
                      <Text style={styles.cardMeta}>
                        {dev.type.toUpperCase()} • {dev.status} • {dev.live_watts}W
                      </Text>
                    </View>
                    <Switch
                      value={switchValue}
                      onValueChange={() => handleToggleDevice(dev.id)}
                      trackColor={{ false: '#dbe1ea', true: '#f97316' }}
                      thumbColor="#ffffff"
                    />
                  </View>
                </View>
              );
            })}
          </>
        )}

        {tab === 'ai' && (
          <>
            <TouchableOpacity style={styles.primaryBtn} onPress={handleRunAi}>
              <Text style={styles.primaryBtnText}>Run AI Automation Cycle</Text>
            </TouchableOpacity>

            <View style={styles.card}>
              <View style={styles.cardRow}>
                <Text style={styles.cardTitle}>AI Autopilot</Text>
                <Switch
                  value={Boolean(snapshot?.profile?.ai_autopilot_enabled)}
                  onValueChange={() =>
                    handleTogglePreference('ai_autopilot_enabled', snapshot?.profile?.ai_autopilot_enabled)
                  }
                />
              </View>
              <View style={[styles.cardRow, { marginTop: 14 }]}>
                <Text style={styles.cardTitle}>Eco Cooling Mode</Text>
                <Switch
                  value={Boolean(snapshot?.profile?.eco_mode)}
                  onValueChange={() => handleTogglePreference('eco_mode', snapshot?.profile?.eco_mode)}
                />
              </View>
              <View style={[styles.cardRow, { marginTop: 14 }]}>
                <Text style={styles.cardTitle}>Away Security Mode</Text>
                <Switch
                  value={Boolean(snapshot?.profile?.away_mode)}
                  onValueChange={() => handleTogglePreference('away_mode', snapshot?.profile?.away_mode)}
                />
              </View>
            </View>

            {(snapshot?.rules || []).map((rule) => (
              <View key={rule.id} style={styles.card}>
                <Text style={styles.cardTitle}>{rule.name}</Text>
                <Text style={styles.cardMeta}>{rule.description}</Text>
              </View>
            ))}
          </>
        )}

        {tab === 'energy' && (
          <>
            <View style={styles.tabRow}>
              {['daily', 'weekly', 'monthly'].map((p) => (
                <TouchableOpacity
                  key={p}
                  style={[styles.tabBtn, period === p && styles.tabBtnActive]}
                  onPress={() => {
                    setPeriod(p);
                    refreshData(token, p);
                  }}
                >
                  <Text style={[styles.tabText, period === p && styles.tabTextActive]}>
                    {p.toUpperCase()}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardMeta}>TOTAL CONSUMPTION ({period.toUpperCase()})</Text>
              <Text style={styles.bigMetric}>{analytics?.totalKwh ?? 0} kWh</Text>
              <Text style={styles.cardMeta}>
                Est. Cost: {analytics?.currencySymbol || '₹'}
                {Number(analytics?.estimatedCost ?? 0).toLocaleString('en-IN', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </Text>
            </View>

            <Text style={styles.sectionHeader}>Top Consuming Devices</Text>
            {(analytics?.deviceBreakdown || []).slice(0, 5).map((item) => (
              <View key={item.name} style={styles.card}>
                <View style={styles.cardRow}>
                  <Text style={styles.cardTitle}>{item.name}</Text>
                  <Text style={styles.metricSmall}>
                    {item.kwh} kWh ({analytics?.currencySymbol || '₹'}
                    {Number(item.cost).toLocaleString('en-IN', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })})
                  </Text>
                </View>
              </View>
            ))}

            <Text style={styles.sectionHeader}>AI Energy-Saving Suggestions</Text>
            {(analytics?.suggestions || []).map((s) => (
              <View key={s.id} style={styles.card}>
                <Text style={styles.cardTitle}>{s.title}</Text>
                <Text style={styles.cardMeta}>{s.detail}</Text>
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f2f4f8' },
  authBox: { flex: 1, justifyContent: 'center', padding: 24 },
  title: { fontSize: 28, fontWeight: '800', color: '#1e2430', marginBottom: 6 },
  subtitle: { fontSize: 14, color: '#647084', marginBottom: 24 },
  input: {
    backgroundColor: '#f4f6fa',
    borderColor: '#ffffff',
    borderWidth: 1,
    borderRadius: 14,
    padding: 13,
    color: '#1e2430',
    marginBottom: 12,
    shadowColor: '#cbd5e1',
    shadowOffset: { width: 3, height: 3 },
    shadowOpacity: 0.45,
    shadowRadius: 6,
    elevation: 2,
  },
  primaryBtn: {
    backgroundColor: '#f97316',
    padding: 14,
    borderRadius: 14,
    alignItems: 'center',
    marginBottom: 16,
    shadowColor: '#ea580c',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 4,
  },
  primaryBtnText: { color: '#ffffff', fontWeight: '700', fontSize: 15 },
  secondaryBtn: {
    backgroundColor: '#ffffff',
    borderColor: '#ffffff',
    borderWidth: 1,
    padding: 13,
    borderRadius: 14,
    alignItems: 'center',
    shadowColor: '#cbd5e1',
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 0.45,
    shadowRadius: 8,
    elevation: 3,
  },
  secondaryBtnText: { color: '#1e2430', fontWeight: '600' },
  errorText: { color: '#dc2626', marginBottom: 10 },
  header: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  headerTitle: { color: '#1e2430', fontSize: 20, fontWeight: '800' },
  headerSub: { color: '#ea580c', fontSize: 13, fontWeight: '600', marginTop: 2 },
  logoutBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: '#ffffff',
    borderRadius: 10,
    shadowColor: '#cbd5e1',
    shadowOffset: { width: 2, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 4,
    elevation: 2,
  },
  logoutText: { color: '#647084', fontSize: 12, fontWeight: '600' },
  tabRow: { flexDirection: 'row', gap: 8, padding: 12 },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    shadowColor: '#cbd5e1',
    shadowOffset: { width: 3, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 2,
  },
  tabBtnActive: { backgroundColor: '#fff1e6', borderWidth: 1, borderColor: '#f97316' },
  tabText: { color: '#647084', fontWeight: '600', fontSize: 13 },
  tabTextActive: { color: '#ea580c' },
  scrollBody: { padding: 14, paddingBottom: 40 },
  roomScroll: { marginBottom: 14 },
  roomPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#ffffff',
    marginRight: 8,
    shadowColor: '#cbd5e1',
    shadowOffset: { width: 2, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 5,
    elevation: 2,
  },
  roomPillActive: { backgroundColor: '#f97316' },
  roomPillText: { color: '#1e2430', fontSize: 13, fontWeight: '600' },
  roomPillTextActive: { color: '#ffffff' },
  card: {
    backgroundColor: '#f8f9fc',
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#ffffff',
    shadowColor: '#cbd5e1',
    shadowOffset: { width: 5, height: 5 },
    shadowOpacity: 0.5,
    shadowRadius: 10,
    elevation: 3,
  },
  cardRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { color: '#1e2430', fontSize: 16, fontWeight: '700' },
  cardMeta: { color: '#647084', fontSize: 13, marginTop: 4 },
  bigMetric: { color: '#f97316', fontSize: 28, fontWeight: '800', marginVertical: 6 },
  metricSmall: { color: '#ea580c', fontWeight: '700', fontSize: 13 },
  sectionHeader: { color: '#1e2430', fontWeight: '700', fontSize: 15, marginVertical: 8 },
});
