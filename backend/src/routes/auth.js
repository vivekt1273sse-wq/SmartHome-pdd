import crypto from 'node:crypto';
import express from 'express';
import {
  isResendConfigured,
  isSmtpConfigured,
  isSupabaseConfigured,
  supabaseAdmin,
  supabasePublic,
} from '../config/clients.js';
import { requireAuth } from '../middleware/auth.js';
import {
  DEMO_USER_ID,
  ensureDemoHomeSeeded,
  findLocalUserByEmail,
  registerLocalUser,
  seedSupabaseHomeIfEmpty,
  verifyLocalOtp,
} from '../services/dataStore.js';
import {
  sendLoginTokenEmail,
  sendSecurityAlertEmail,
  sendWelcomeEmail,
} from '../services/emailService.js';
import {
  consumeEmailAuthToken,
  issueEmailAuthToken,
  signSessionToken,
} from '../services/tokenService.js';

const router = express.Router();

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash) return false;
  if (storedHash.startsWith('scrypt:')) {
    const [, salt, hex] = storedHash.split(':');
    if (!salt || !hex) return false;
    const derived = crypto.scryptSync(String(password), salt, 64);
    const expected = Buffer.from(hex, 'hex');
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  }
  return false;
}

async function resolveOrProvisionSupabaseUser(email, fullName = 'Home Owner') {
  if (!isSupabaseConfigured || !supabaseAdmin) return null;
  const { data: listData } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 200 });
  const existing = (listData?.users || []).find(
    (u) => u.email?.toLowerCase() === email.toLowerCase()
  );
  if (existing) {
    if (!existing.email_confirmed_at) {
      await supabaseAdmin.auth.admin.updateUserById(existing.id, { email_confirm: true });
    }
    await seedSupabaseHomeIfEmpty(existing.id, existing.email, existing.user_metadata?.full_name || fullName);
    return existing;
  }

  const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
    email: email.toLowerCase(),
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (error || !created?.user) {
    throw new Error(error?.message || 'Unable to provision Supabase user');
  }
  await seedSupabaseHomeIfEmpty(created.user.id, created.user.email, fullName);
  return created.user;
}

router.get('/status', (_req, res) => {
  res.json({
    supabaseConfigured: isSupabaseConfigured,
    resendConfigured: isResendConfigured,
    smtpConfigured: isSmtpConfigured,
    anyEmailSupported: isSmtpConfigured,
    tokenAuthEnabled: true,
    mode: isSupabaseConfigured ? 'supabase' : 'simulation',
  });
});

router.post('/demo', async (_req, res) => {
  await ensureDemoHomeSeeded();
  res.json({
    token: `demo-token-${DEMO_USER_ID}`,
    user: {
      id: DEMO_USER_ID,
      email: 'demo@smarthome.app',
      full_name: 'Alex Rivera',
      mode: 'demo',
    },
  });
});

/**
 * Passwordless Email Token Sign-In (Resend Token Authentication).
 */
router.post('/request-login-token', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const fullName = String(req.body?.fullName || 'Home Owner').trim();
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }

    const tokenCode = issueEmailAuthToken('login', email, { fullName });
    const delivery = await sendLoginTokenEmail({ email, token: tokenCode });

    if (delivery.error) {
      return res.status(400).json({
        error: `Resend email error: ${delivery.error}`,
        emailDelivery: delivery,
      });
    }

    return res.json({
      sent: true,
      email,
      emailDelivery: delivery,
      simulatedToken: delivery.simulated ? tokenCode : undefined,
      message: delivery.simulated
        ? `Simulated token generated: ${tokenCode}`
        : `Sign-in token sent to ${email} via ${delivery.provider === 'smtp' ? 'SMTP' : 'Resend'}. Check your inbox!`,
    });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Failed to issue login token' });
  }
});

router.post('/verify-login-token', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const token = String(req.body?.token || '').trim();
    if (!email || !token) {
      return res.status(400).json({ error: 'Email and sign-in token are required.' });
    }

    const record = consumeEmailAuthToken('login', email, token);
    if (!record) {
      return res.status(401).json({ error: 'Invalid or expired sign-in token.' });
    }

    let userPayload;
    if (isSupabaseConfigured && supabaseAdmin) {
      const sbUser = await resolveOrProvisionSupabaseUser(email, record.userData?.fullName);
      userPayload = {
        id: sbUser.id,
        email: sbUser.email,
        full_name: sbUser.user_metadata?.full_name || record.userData?.fullName || 'Home Owner',
        mode: 'supabase',
      };
    } else {
      let local = findLocalUserByEmail(email);
      if (!local) {
        local = await registerLocalUser({
          email,
          passwordHash: hashPassword(crypto.randomUUID()),
          fullName: record.userData?.fullName || 'Home Owner',
          otp: '000000',
        });
        verifyLocalOtp(email, '000000');
      }
      userPayload = {
        id: local.id,
        email: local.email,
        full_name: local.full_name,
        mode: 'resend-token',
      };
    }

    const sessionToken = signSessionToken(userPayload);

    // Send non-blocking sign-in security alert
    sendSecurityAlertEmail({
      email: userPayload.email,
      fullName: userPayload.full_name,
      title: 'New Sign-In via Resend Token',
      details: `Signed in to SmartHome on ${new Date().toLocaleString()}.`,
    }).catch(() => {});

    return res.json({
      token: sessionToken,
      user: userPayload,
    });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Token verification failed' });
  }
});

router.post('/register', async (req, res) => {
  try {
    const { email, password, fullName } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const otp = issueEmailAuthToken('verify', cleanEmail, { fullName: fullName || 'Home Owner' });

    if (isSupabaseConfigured && supabasePublic) {
      const { data, error } = await supabasePublic.auth.signUp({
        email: cleanEmail,
        password,
        options: { data: { full_name: fullName || 'Home Owner' } },
      });
      if (error) return res.status(400).json({ error: error.message });

      if (data.user) {
        await seedSupabaseHomeIfEmpty(data.user.id, cleanEmail, fullName);
      }

      const emailStatus = await sendWelcomeEmail({
        email: cleanEmail,
        fullName,
        verificationCode: otp,
      });

      return res.status(201).json({
        user: data.user,
        token: null, // Require Resend token verification step
        requiresVerification: true,
        emailDelivery: emailStatus,
        message: emailStatus.error
          ? `Account created, but email delivery returned: ${emailStatus.error}`
          : `Verification token sent to ${cleanEmail} via ${emailStatus.provider === 'smtp' ? 'SMTP' : 'Resend'}.`,
      });
    }

    const user = await registerLocalUser({
      email: cleanEmail,
      passwordHash: hashPassword(password),
      fullName,
      otp,
    });

    const emailStatus = await sendWelcomeEmail({ email: cleanEmail, fullName, verificationCode: otp });

    return res.status(201).json({
      user: { id: user.id, email: user.email, full_name: user.full_name },
      requiresVerification: true,
      emailDelivery: emailStatus,
      simulatedOtp: emailStatus.simulated ? otp : undefined,
      message: emailStatus.simulated
        ? `Account created! Enter simulated Resend token (${otp}) to verify.`
        : `Account created! Check ${cleanEmail} for your Resend verification token.`,
    });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Registration failed' });
  }
});

router.post('/verify-otp', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const otp = String(req.body?.otp || '').trim();
    if (!email || !otp) {
      return res.status(400).json({ error: 'Email and verification token are required.' });
    }

    if (isSupabaseConfigured && (supabasePublic || supabaseAdmin)) {
      const tokenMatch = consumeEmailAuthToken('verify', email, otp);
      if (tokenMatch) {
        const sbUser = await resolveOrProvisionSupabaseUser(email, tokenMatch.userData?.fullName);
        const userPayload = {
          id: sbUser.id,
          email: sbUser.email,
          full_name: sbUser.user_metadata?.full_name || 'Home Owner',
          mode: 'supabase',
        };
        return res.json({
          token: signSessionToken(userPayload),
          user: userPayload,
        });
      }

      // Fallback to Supabase's built-in OTP verification if user entered Supabase's email token
      const client = supabasePublic || supabaseAdmin;
      const { data, error } = await client.auth.verifyOtp({
        email,
        token: otp,
        type: 'signup',
      });
      if (error) return res.status(400).json({ error: error.message });
      if (data.user) {
        await seedSupabaseHomeIfEmpty(data.user.id, data.user.email, data.user.user_metadata?.full_name);
      }
      return res.json({
        token: data.session?.access_token || null,
        user: data.user,
      });
    }

    const user = verifyLocalOtp(email, otp);
    if (!user) {
      return res.status(400).json({ error: 'Invalid or expired verification token.' });
    }

    const userPayload = { id: user.id, email: user.email, full_name: user.full_name, mode: 'resend-token' };
    return res.json({
      token: signSessionToken(userPayload),
      user: userPayload,
    });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Verification failed' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    if (isSupabaseConfigured && supabasePublic) {
      const { data, error } = await supabasePublic.auth.signInWithPassword({ email, password });
      if (error) return res.status(401).json({ error: error.message });
      await seedSupabaseHomeIfEmpty(data.user.id, data.user.email, data.user.user_metadata?.full_name);
      return res.json({
        token: data.session.access_token,
        user: {
          id: data.user.id,
          email: data.user.email,
          full_name: data.user.user_metadata?.full_name || 'Home Owner',
          mode: 'supabase',
        },
      });
    }

    const user = findLocalUserByEmail(email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (!user.verified) {
      return res.status(403).json({ error: 'Please verify your email token before signing in.' });
    }

    const userPayload = { id: user.id, email: user.email, full_name: user.full_name, mode: 'resend-token' };
    return res.json({
      token: signSessionToken(userPayload),
      user: userPayload,
    });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Login failed' });
  }
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

export default router;
