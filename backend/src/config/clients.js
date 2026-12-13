import 'dotenv/config';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import nodemailer from 'nodemailer';

const rawSupabaseUrl = process.env.SUPABASE_URL?.trim() || '';
// Normalize in case a user pastes the /rest/v1/ endpoint instead of the project root URL.
const supabaseUrl = rawSupabaseUrl.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY?.trim() || '';
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
const resendApiKey = process.env.RESEND_API_KEY?.trim() || '';
const smtpUser = process.env.SMTP_USER?.trim() || '';
const smtpPass = process.env.SMTP_PASS?.trim() || '';
const smtpHost = process.env.SMTP_HOST?.trim() || 'smtp.gmail.com';
const smtpPort = Number(process.env.SMTP_PORT || 465);
const smtpSecure = String(process.env.SMTP_SECURE ?? 'true') !== 'false';

export const isSupabaseConfigured = Boolean(supabaseUrl && (supabaseServiceKey || supabaseAnonKey));
export const isResendConfigured = Boolean(resendApiKey);
export const isSmtpConfigured = Boolean(smtpUser && smtpPass);

export const supabaseAdmin = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseServiceKey || supabaseAnonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
  : null;

export const supabasePublic = isSupabaseConfigured && supabaseAnonKey
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
  : null;

export const resendClient = isResendConfigured ? new Resend(resendApiKey) : null;

export const smtpTransporter = isSmtpConfigured
  ? nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpSecure,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    })
  : null;

export const FROM_EMAIL = process.env.RESEND_FROM_EMAIL || 'SmartHome <onboarding@resend.dev>';
export const SMTP_FROM_EMAIL = process.env.SMTP_FROM || (smtpUser ? `SmartHome <${smtpUser}>` : FROM_EMAIL);
export const AI_ENGINE_URL = process.env.AI_ENGINE_URL || 'http://127.0.0.1:5001';
export const KOTLIN_SERVICE_URL = process.env.KOTLIN_SERVICE_URL || 'http://127.0.0.1:8081';
export const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';
export const AUTH_TOKEN_SECRET =
  process.env.AUTH_TOKEN_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
