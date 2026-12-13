import {
  CLIENT_URL,
  FROM_EMAIL,
  SMTP_FROM_EMAIL,
  isResendConfigured,
  isSmtpConfigured,
  resendClient,
  smtpTransporter,
} from '../config/clients.js';

const cooldownMap = new Map(); // `${userId}:${category}` -> timestamp

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function canSendNotification(userId, category, cooldownMs = 5 * 60 * 1000) {
  const now = Date.now();
  for (const [k, ts] of cooldownMap.entries()) {
    if (now - ts >= 60 * 60 * 1000) cooldownMap.delete(k);
  }
  const key = `${userId}:${category}`;
  const last = cooldownMap.get(key) || 0;
  if (now - last < cooldownMs) return false;
  cooldownMap.set(key, now);
  return true;
}

function wrapHtml(title, bodyHtml) {
  return `
    <div style="font-family: Inter, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 26px; background: #f4f6fa; color: #1e2430; border-radius: 18px; border: 1px solid #e2e8f0;">
      <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 16px;">
        <span style="display: inline-block; width: 12px; height: 12px; border-radius: 50%; background: #f97316;"></span>
        <strong style="font-size: 16px; color: #1e2430;">SmartHome</strong>
      </div>
      <h2 style="color: #ea580c; margin: 0 0 12px 0; font-size: 20px;">${title}</h2>
      <div style="background: #ffffff; padding: 18px; border-radius: 14px; border: 1px solid #e2e8f0; line-height: 1.55;">
        ${bodyHtml}
      </div>
      <p style="color: #647084; font-size: 12px; margin: 16px 0 0 0;">
        Sent by SmartHome Automation & Energy Center • ${new Date().toLocaleString()}
      </p>
    </div>
  `;
}

/**
 * Sends a transactional email to ANY recipient using Gmail SMTP when configured,
 * falling back to Resend or simulated local delivery if unconfigured.
 */
async function sendEmail({ to, subject, html }) {
  if (!to) return { sent: false, skipped: true, reason: 'No recipient email' };

  if (isSmtpConfigured && smtpTransporter) {
    try {
      const info = await smtpTransporter.sendMail({
        from: SMTP_FROM_EMAIL,
        to,
        subject,
        html,
      });
      return { sent: true, simulated: false, provider: 'smtp', id: info.messageId || null };
    } catch (smtpErr) {
      console.error('[SMTP Error]', smtpErr.message);
      // Fall through to Resend if SMTP fails temporarily
      if (!isResendConfigured || !resendClient) {
        return { sent: false, simulated: false, provider: 'smtp', error: smtpErr.message };
      }
    }
  }

  if (!isResendConfigured || !resendClient) {
    console.log(`[Email-Simulated] To: ${to} | Subject: ${subject}`);
    return { sent: true, simulated: true, provider: 'simulated', id: `sim_email_${Date.now()}` };
  }

  try {
    const { data, error } = await resendClient.emails.send({
      from: FROM_EMAIL,
      to: [to],
      subject,
      html,
    });

    if (error) {
      return { sent: false, simulated: false, provider: 'resend', error: error.message || 'Resend delivery rejected' };
    }

    return { sent: true, simulated: false, provider: 'resend', id: data?.id || null };
  } catch (err) {
    return { sent: false, simulated: false, provider: 'resend', error: err.message || 'Resend request failed' };
  }
}

export async function sendWelcomeEmail({ email, fullName, verificationCode }) {
  const safeName = escapeHtml(fullName || 'Home Owner');
  const safeCode = escapeHtml(verificationCode);
  return sendEmail({
    to: email,
    subject: 'Welcome to SmartHome — Account Verification Token',
    html: wrapHtml(
      `Welcome, ${safeName}!`,
      `
        <p style="margin-top: 0;">Your SmartHome account is almost ready. Enter this verification token to activate your home:</p>
        ${
          verificationCode
            ? `<div style="background: #fff7ed; border: 1px solid #fdba74; padding: 16px; border-radius: 12px; text-align: center; margin: 16px 0;">
                 <div style="font-size: 11px; color: #9a3412; text-transform: uppercase; letter-spacing: 1px;">Verification Token</div>
                 <div style="font-size: 30px; font-weight: 800; letter-spacing: 6px; color: #ea580c;">${safeCode}</div>
               </div>`
            : ''
        }
        <p style="margin-bottom: 0; color: #647084; font-size: 13px;">This token expires in 15 minutes.</p>
      `
    ),
  });
}

export async function sendLoginTokenEmail({ email, token }) {
  const magicLink = `${CLIENT_URL}/?auth_token=${encodeURIComponent(token)}&email=${encodeURIComponent(email)}`;
  const safeToken = escapeHtml(token);
  return sendEmail({
    to: email,
    subject: `SmartHome Sign-In Token: ${safeToken}`,
    html: wrapHtml(
      'Your SmartHome Sign-In Token',
      `
        <p style="margin-top: 0;">Use the one-time token below to sign in to your SmartHome dashboard:</p>
        <div style="background: #fff7ed; border: 1px solid #fdba74; padding: 16px; border-radius: 12px; text-align: center; margin: 16px 0;">
          <div style="font-size: 11px; color: #9a3412; text-transform: uppercase; letter-spacing: 1px;">One-Time Sign-In Token</div>
          <div style="font-size: 30px; font-weight: 800; letter-spacing: 6px; color: #ea580c;">${safeToken}</div>
        </div>
        <p style="text-align: center; margin: 18px 0;">
          <a href="${magicLink}" style="display: inline-block; background: #f97316; color: #ffffff; padding: 11px 22px; border-radius: 10px; text-decoration: none; font-weight: 700;">
            Sign In to SmartHome
          </a>
        </p>
        <p style="margin-bottom: 0; color: #647084; font-size: 13px;">Valid for 15 minutes. If you didn't request this login token, ignore this email.</p>
      `
    ),
  });
}

export async function sendSecurityAlertEmail({ email, fullName, title, details }) {
  const safeName = escapeHtml(fullName || 'Home Owner');
  const safeTitle = escapeHtml(title);
  const safeDetails = escapeHtml(details);
  return sendEmail({
    to: email,
    subject: `SmartHome Security Alert — ${safeTitle}`,
    html: wrapHtml(
      `Security Alert: ${safeTitle}`,
      `
        <p style="margin-top: 0;">Hi ${safeName}, a security-related event occurred in your SmartHome:</p>
        <div style="background: #fff7ed; border-left: 4px solid #f97316; padding: 12px 14px; border-radius: 8px; margin: 14px 0;">
          <strong>${safeTitle}</strong>
          <div style="color: #475569; margin-top: 4px;">${safeDetails}</div>
        </div>
      `
    ),
  });
}

export async function sendAiAutomationNotification({ email, fullName, actions, engine }) {
  if (!actions || !actions.length) return { sent: false, skipped: true };
  const safeName = escapeHtml(fullName || 'Home Owner');
  const safeEngine = escapeHtml(engine || 'ai');
  const items = actions
    .map(
      (a) =>
        `<li><strong>${escapeHtml(a.device_name)}</strong> (${escapeHtml(a.room_name || 'Home')}): ${escapeHtml(a.reason)}</li>`
    )
    .join('');

  return sendEmail({
    to: email,
    subject: `SmartHome AI Automation executed ${actions.length} action(s)`,
    html: wrapHtml(
      'AI Automation Summary',
      `
        <p style="margin-top: 0;">Hi ${safeName}, SmartHome AI (${safeEngine}) automatically adjusted your devices:</p>
        <ul style="padding-left: 18px; margin: 12px 0;">${items}</ul>
      `
    ),
  });
}

export async function sendEnergySpikeAlertEmail({ email, fullName, liveWatts, thresholdWatts }) {
  const safeName = escapeHtml(fullName || 'Home Owner');
  return sendEmail({
    to: email,
    subject: `SmartHome High Energy Load Alert — ${Number(liveWatts)} W`,
    html: wrapHtml(
      'High Power Consumption Detected',
      `
        <p style="margin-top: 0;">Hi ${safeName}, your home's live power load reached <strong>${Number(liveWatts)} W</strong> (above your ${Number(thresholdWatts)} W alert threshold).</p>
        <p style="margin-bottom: 0; color: #475569;">Tip: Switch Air Conditioners to <strong>Eco Mode</strong> or run an AI optimization cycle in your dashboard.</p>
      `
    ),
  });
}

export async function sendEnergyReportEmail({ email, fullName, summary }) {
  const { period, totalKwh, estimatedCost, currencySymbol = '₹', topSuggestion } = summary;
  const safeName = escapeHtml(fullName || 'Home Owner');
  const safePeriod = escapeHtml(period);
  const safeCurrency = escapeHtml(currencySymbol);
  const safeSuggestion = escapeHtml(topSuggestion);
  return sendEmail({
    to: email,
    subject: `SmartHome ${String(safePeriod).toUpperCase()} Energy Report — ${safeCurrency}${Number(estimatedCost).toFixed(2)}`,
    html: wrapHtml(
      `SmartHome ${safePeriod} Energy Summary`,
      `
        <p style="margin-top: 0;">Hi ${safeName}, here is your latest energy & bill report:</p>
        <ul style="padding-left: 18px;">
          <li><strong>Total Consumption:</strong> ${Number(totalKwh).toFixed(2)} kWh</li>
          <li><strong>Estimated Electricity Cost:</strong> ${safeCurrency}${Number(estimatedCost).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</li>
        </ul>
        ${
          topSuggestion
            ? `<div style="background: #fff7ed; padding: 14px; border-left: 4px solid #f97316; border-radius: 8px; margin-top: 12px;">
                 <strong>AI Energy Tip:</strong> ${safeSuggestion}
               </div>`
            : ''
        }
      `
    ),
  });
}

export async function sendTestNotificationEmail({ email, fullName }) {
  const safeName = escapeHtml(fullName || 'Home Owner');
  return sendEmail({
    to: email,
    subject: 'SmartHome Notifications Connected via Resend',
    html: wrapHtml(
      'Resend Notifications Active',
      `
        <p style="margin-top: 0;">Hi ${safeName},</p>
        <p style="margin-bottom: 0;">Your SmartHome alerts (Auth Tokens, Door Security Alerts, AI Automation Actions, High-Load Alerts, and Energy Bill Reports) are successfully connected to Resend.</p>
      `
    ),
  });
}
