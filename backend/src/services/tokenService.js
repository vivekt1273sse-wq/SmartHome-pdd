import crypto from 'node:crypto';
import { AUTH_TOKEN_SECRET } from '../config/clients.js';

/**
 * Signs and verifies SmartHome session tokens issued after Resend email token
 * verification or passwordless email token sign-in.
 */
export function signSessionToken(user, ttlHours = 24 * 7) {
  const payload = {
    id: user.id,
    email: user.email,
    full_name: user.full_name || 'Home Owner',
    mode: user.mode || 'resend-token',
    exp: Date.now() + ttlHours * 3600 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', AUTH_TOKEN_SECRET).update(encoded).digest('base64url');
  return `sh_tok_${encoded}.${sig}`;
}

export function verifySessionToken(token) {
  if (!token || !token.startsWith('sh_tok_')) return null;
  const raw = token.slice('sh_tok_'.length);
  const parts = raw.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', AUTH_TOKEN_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8'));
    if (!payload?.id || !payload?.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

// Persistent-in-memory one-time email verification & login tokens (6-digit codes, 15 min TTL)
const emailTokenStore = new Map(); // key: `${purpose}:${emailLower}` -> { code, userData, expiresAt }

function pruneExpiredTokens(now = Date.now()) {
  for (const [k, rec] of emailTokenStore.entries()) {
    if (rec.expiresAt < now) emailTokenStore.delete(k);
  }
}

export function issueEmailAuthToken(purpose, email, userData = {}) {
  pruneExpiredTokens();
  const key = `${purpose}:${email.toLowerCase()}`;
  const code = String(crypto.randomInt(100000, 999999));
  emailTokenStore.set(key, {
    code,
    email: email.toLowerCase(),
    userData,
    expiresAt: Date.now() + 15 * 60 * 1000,
  });
  return code;
}

export function consumeEmailAuthToken(purpose, email, code) {
  pruneExpiredTokens();
  const key = `${purpose}:${email.toLowerCase()}`;
  const record = emailTokenStore.get(key);
  if (!record || record.expiresAt < Date.now() || record.code !== String(code).trim()) {
    return null;
  }
  emailTokenStore.delete(key);
  return record;
}
