import React, { useEffect, useState } from 'react';
import { Home, KeyRound, Mail, ShieldCheck, Sparkles } from 'lucide-react';
import { apiRequest } from '../api/client.js';

export default function AuthScreen({ onAuthenticated }) {
  const [mode, setMode] = useState('token'); // 'token' | 'login' | 'register' | 'verify' | 'token-verify'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [otp, setOtp] = useState('');
  const [statusInfo, setStatusInfo] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiRequest('/auth/status')
      .then(setStatusInfo)
      .catch(() => setStatusInfo({ supabaseConfigured: false, resendConfigured: false, mode: 'simulation' }));

    // Handle clickable magic token links sent by Resend (?auth_token=...&email=...)
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get('auth_token');
    const urlEmail = params.get('email');
    if (urlToken && urlEmail) {
      setLoading(true);
      setEmail(urlEmail);
      setOtp(urlToken);
      apiRequest('/auth/verify-login-token', {
        method: 'POST',
        body: JSON.stringify({ email: urlEmail, token: urlToken }),
      })
        .then((data) => {
          window.history.replaceState({}, document.title, window.location.pathname);
          onAuthenticated(data.token, data.user);
        })
        .catch((err) => {
          setError(err.message);
          setMode('token-verify');
        })
        .finally(() => setLoading(false));
    }
  }, [onAuthenticated]);

  async function handleDemoLogin() {
    setError('');
    setLoading(true);
    try {
      const data = await apiRequest('/auth/demo', { method: 'POST' });
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      if (mode === 'token') {
        const data = await apiRequest('/auth/request-login-token', {
          method: 'POST',
          body: JSON.stringify({ email, fullName }),
        });
        setNotice(data.message || 'Sign-in token sent via Resend.');
        if (data.simulatedToken) setOtp(data.simulatedToken);
        setMode('token-verify');
      } else if (mode === 'token-verify') {
        const data = await apiRequest('/auth/verify-login-token', {
          method: 'POST',
          body: JSON.stringify({ email, token: otp }),
        });
        onAuthenticated(data.token, data.user);
      } else if (mode === 'login') {
        const data = await apiRequest('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        onAuthenticated(data.token, data.user);
      } else if (mode === 'register') {
        const data = await apiRequest('/auth/register', {
          method: 'POST',
          body: JSON.stringify({ email, password, fullName }),
        });
        if (data.token && !data.requiresVerification) {
          onAuthenticated(data.token, data.user);
        } else {
          setNotice(data.message || 'Verification token sent via Resend.');
          if (data.simulatedOtp) setOtp(data.simulatedOtp);
          setMode('verify');
        }
      } else if (mode === 'verify') {
        const data = await apiRequest('/auth/verify-otp', {
          method: 'POST',
          body: JSON.stringify({ email, otp }),
        });
        onAuthenticated(data.token, data.user);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="brand" style={{ padding: 0, marginBottom: 18 }}>
          <div className="brand-icon">
            <Home size={22} />
          </div>
          <div>
            <h1>SmartHome</h1>
            <span>Virtual AI Automation & Energy Suite</span>
          </div>
        </div>

        {statusInfo && (
          <div
            style={{
              display: 'flex',
              gap: 8,
              flexWrap: 'wrap',
              marginBottom: 18,
              fontSize: '0.76rem',
            }}
          >
            <span className="badge badge-system">
              <ShieldCheck size={12} />
              {statusInfo.supabaseConfigured ? 'Supabase Connected' : 'Local Simulation Mode'}
            </span>
            <span className="badge badge-user">
              <Mail size={12} />
              {statusInfo.smtpConfigured
                ? 'Any-Email Token Auth (SMTP + Resend)'
                : statusInfo.resendConfigured
                  ? 'Resend Live + Token Auth'
                  : 'Email Simulated'}
            </span>
          </div>
        )}

        <button
          type="button"
          className="btn btn-primary"
          style={{ width: '100%', justifyContent: 'center', marginBottom: 16, padding: '11px 16px' }}
          onClick={handleDemoLogin}
          disabled={loading}
        >
          <Sparkles size={16} />
          Launch Interactive SmartHome Demo
        </button>

        <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
          <button
            type="button"
            className={`mini-pill ${mode === 'token' || mode === 'token-verify' ? 'active' : ''}`}
            style={{ flex: 1, padding: '8px 0' }}
            onClick={() => {
              setError('');
              setNotice('');
              setMode('token');
            }}
          >
            Email Token
          </button>
          <button
            type="button"
            className={`mini-pill ${mode === 'login' ? 'active' : ''}`}
            style={{ flex: 1, padding: '8px 0' }}
            onClick={() => {
              setError('');
              setNotice('');
              setMode('login');
            }}
          >
            Password
          </button>
          <button
            type="button"
            className={`mini-pill ${mode === 'register' || mode === 'verify' ? 'active' : ''}`}
            style={{ flex: 1, padding: '8px 0' }}
            onClick={() => {
              setError('');
              setNotice('');
              setMode('register');
            }}
          >
            Register
          </button>
        </div>

        <form onSubmit={handleSubmit} className="form-grid">
          {(mode === 'register' || mode === 'token') && (
            <div className="field">
              <label>Full Name {mode === 'token' ? '(optional)' : ''}</label>
              <input
                className="input"
                type="text"
                placeholder="Alex Rivera"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required={mode === 'register'}
              />
            </div>
          )}

          <div className="field">
            <label>Email Address</label>
            <input
              className="input"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          {(mode === 'login' || mode === 'register') && (
            <div className="field">
              <label>Password</label>
              <input
                className="input"
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
              />
            </div>
          )}

          {(mode === 'verify' || mode === 'token-verify') && (
            <div className="field">
              <label>6-Digit Resend Auth Token</label>
              <input
                className="input"
                type="text"
                placeholder="123456"
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                required
              />
            </div>
          )}

          {notice && <div className="notice-ok">{notice}</div>}
          {error && <div className="notice-err">{error}</div>}

          <button type="submit" className="btn" style={{ justifyContent: 'center', marginTop: 4 }} disabled={loading}>
            <KeyRound size={15} />
            {mode === 'token' && 'Send Sign-In Token to Email'}
            {mode === 'token-verify' && 'Verify Token & Sign In'}
            {mode === 'login' && 'Sign In with Password'}
            {mode === 'register' && 'Register & Send Email Token'}
            {mode === 'verify' && 'Verify Token & Activate'}
          </button>
        </form>
      </div>
    </div>
  );
}
