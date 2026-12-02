import {betterAuth} from 'better-auth';
import {HttpError} from './http.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const AUTH_EMAIL_HOURLY_RECIPIENT_LIMIT = 2;
const AUTH_EMAIL_DAILY_GLOBAL_LIMIT = 30;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export function customerAuthConfig(env, requestUrl) {
  const hosts = String(env.CUSTOMER_ALLOWED_HOSTS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
  const registrationMode = String(env.CUSTOMER_REGISTRATION_MODE || 'disabled').trim().toLowerCase();
  const registrationAllowlist = String(env.CUSTOMER_REGISTRATION_EMAIL_ALLOWLIST || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
  if (!['disabled', 'allowlist', 'public'].includes(registrationMode) ||
      (registrationMode === 'allowlist' && (!registrationAllowlist.length || registrationAllowlist.some(email => !EMAIL.test(email))))) {
    throw new HttpError(503, 'Customer registration is not configured safely.');
  }
  const baseUrl = String(env.CUSTOMER_AUTH_BASE_URL || '').trim().replace(/\/$/, '');
  const secret = String(env.CUSTOMER_AUTH_SECRET || '');
  const url = new URL(requestUrl);
  const base = baseUrl ? new URL(baseUrl) : null;
  if (String(env.CUSTOMER_PORTAL_ENABLED || '').toLowerCase() !== 'true' || !env.SHIPMENTS_DB ||
      secret.length < 32 || !base || base.protocol !== 'https:' || !hosts.length ||
      !hosts.includes(url.hostname.toLowerCase()) || base.host.toLowerCase() !== url.host.toLowerCase() ||
      !hosts.includes(base.hostname.toLowerCase()) || url.hostname.endsWith('.pages.dev')) {
    throw new HttpError(503, 'Customer account services are not available.');
  }
  const apiKey = String(env.RESEND_API_KEY || '').trim();
  const sender = String(env.EMAIL_FROM || '').trim().replace(/[\t\r\n]+/g, ' ');
  const recipientMatch = sender.match(/<([^<>]+)>$/);
  const fromEmail = recipientMatch ? recipientMatch[1] : sender;
  if (String(env.EMAIL_ENABLED ?? 'true').toLowerCase() === 'false' || !/^re_[A-Za-z0-9_-]+$/.test(apiKey) || !EMAIL.test(fromEmail) || !sender) {
    throw new HttpError(503, 'Customer account email is not configured.');
  }
  return {hosts, baseUrl, secret, apiKey, sender, db: env.SHIPMENTS_DB, registrationMode, registrationAllowlist};
}

async function hashRecipient(secret, recipient) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(recipient.trim().toLowerCase()));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

// Reserve before contacting Resend. A database write enforces the recipient
// and global caps atomically across concurrent Pages Function isolates.
export async function reserveCustomerAuthEmail(db, secret, recipient, now = Date.now()) {
  if (!db || !EMAIL.test(String(recipient || '').trim())) return false;
  const recipientHash = await hashRecipient(secret, recipient);
  await db.prepare('DELETE FROM customer_auth_email_events WHERE created_at <= ?').bind(now - DAY_MS).run();
  const result = await db.prepare(`INSERT INTO customer_auth_email_events (event_id, recipient_hash, created_at)
    SELECT ?, ?, ?
    WHERE (SELECT COUNT(*) FROM customer_auth_email_events WHERE recipient_hash = ? AND created_at > ?) < ?
      AND (SELECT COUNT(*) FROM customer_auth_email_events WHERE created_at > ?) < ?
    RETURNING event_id`)
    .bind(crypto.randomUUID(), recipientHash, now, recipientHash, now - HOUR_MS,
      AUTH_EMAIL_HOURLY_RECIPIENT_LIMIT, now - DAY_MS, AUTH_EMAIL_DAILY_GLOBAL_LIMIT).all();
  return (result.results || []).length === 1;
}

export async function assertCustomerPortalSchema(db) {
  if (!db) throw new HttpError(503, 'Customer account services are not available.');
  const required = ['user', 'session', 'account', 'verification', 'rateLimit', 'customer_profiles',
    'customer_email_verification_tokens', 'customer_auth_email_events',
    'customer_addresses', 'customer_delivery_requests', 'customer_delivery_request_history', 'customer_request_shipments',
    'customer_shipment_links', 'customer_notifications', 'customer_audit_records'];
  try {
    const result = await db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${required.map(() => '?').join(',')})`).bind(...required).all();
    const names = new Set((result.results || []).map(row => row.name));
    if (required.some(name => !names.has(name))) throw new Error('Customer portal schema is incomplete.');
    await db.prepare('SELECT sender_email, receiver_email FROM shipments LIMIT 0').all();
    await db.prepare('SELECT last_mutation_id FROM customer_addresses LIMIT 0').all();
    await db.prepare('SELECT event_id, recipient_hash, created_at FROM customer_auth_email_events LIMIT 0').all();
  } catch {
    throw new HttpError(503, 'Customer account services are not available.');
  }
}

export async function hashVerificationToken(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(token)));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
}

function brandedEmail({title, message, actionLabel, actionUrl, expiry}) {
  const safeTitle = escapeHtml(title);
  const safeMessage = escapeHtml(message);
  const safeLabel = escapeHtml(actionLabel);
  const safeUrl = escapeHtml(actionUrl);
  return `<!doctype html><html lang="en"><body style="margin:0;background:#f3f6fb;color:#17191c;font-family:Arial,Helvetica,sans-serif;line-height:1.55">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 12px;background:#f3f6fb"><tr><td align="center">
  <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#fff;border:1px solid #e4eaf2;border-radius:18px;overflow:hidden">
  <tr><td style="padding:22px 28px;background:#101318;border-bottom:4px solid #007bff"><div style="font-size:14px;letter-spacing:2px;font-weight:700;color:#fff">WILLIAMSLARRY <span style="color:#ffea00">LOGISTICS</span></div></td></tr>
  <tr><td style="padding:32px 28px"><h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;color:#111827">${safeTitle}</h1><p style="margin:0 0 24px;color:#4b5563">${safeMessage}</p>
  <p style="margin:0 0 24px"><a href="${safeUrl}" style="display:inline-block;padding:13px 20px;border-radius:10px;background:#007bff;color:#fff;text-decoration:none;font-weight:700">${safeLabel}</a></p>
  <p style="margin:0;color:#667085;font-size:13px">${escapeHtml(expiry)} This link is single-use. If you did not request this, you can ignore this email.</p>
  <p style="margin:24px 0 0;color:#667085;font-size:12px">If the button does not open, copy this link into your browser:<br><span style="word-break:break-all">${safeUrl}</span></p></td></tr>
  <tr><td style="padding:16px 28px;background:#f8fafc;color:#667085;font-size:12px">WILLIAMSLARRY LOGISTICS · Customer Care</td></tr></table></td></tr></table></body></html>`;
}

async function sendAuthEmail({apiKey, sender, secret, db}, to, subject, text, html) {
  if (!await reserveCustomerAuthEmail(db, secret, to)) return false;
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {'content-type': 'application/json', authorization: `Bearer ${apiKey}`},
    body: JSON.stringify({from: sender, to: [to], subject, text, html}),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.id) {
    console.error('Customer account email delivery failed with status', response.status);
    throw new Error('Customer email could not be sent.');
  }
  return true;
}

export async function sendCustomerNotice(env, requestUrl, {to, subject, title, message, actionLabel, actionPath}) {
  try {
    const config = customerAuthConfig(env, requestUrl);
    const actionUrl = new URL(actionPath || '/customer/', config.baseUrl).href;
    const text = `${message}\n\n${actionLabel}: ${actionUrl}\n\nWILLIAMSLARRY LOGISTICS Customer Care.`;
    const html = brandedEmail({title, message, actionLabel, actionUrl, expiry: 'This message is for your account.'});
    await sendAuthEmail(config, to, subject, text, html);
    return true;
  } catch {
    return false;
  }
}

export function queueCustomerNotice(context, env, requestUrl, notice) {
  const delivery = sendCustomerNotice(env, requestUrl, notice);
  if (typeof context?.waitUntil === 'function') context.waitUntil(delivery);
  else return delivery;
}

export function createCustomerAuth(env, requestUrl) {
  const config = customerAuthConfig(env, requestUrl);
  return betterAuth({
    appName: 'WILLIAMSLARRY LOGISTICS Customer Portal',
    baseURL: config.baseUrl,
    basePath: '/api/customer-auth',
    secret: config.secret,
    database: env.SHIPMENTS_DB,
    trustedOrigins: config.hosts.map(host => `https://${host}`),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      autoSignIn: false,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 60 * 60,
      sendResetPassword: async ({user, token}) => {
        const link = new URL('/customer/login/', config.baseUrl);
        link.hash = `token=${encodeURIComponent(token)}`;
        const text = `Hello ${user.name},\n\nUse this one-time link to reset your WilliamsLarry Logistics password. It expires in 1 hour:\n${link.href}\n\nIf you did not request a reset, ignore this email.`;
        const html = brandedEmail({title: 'Reset your password', message: `Hello ${user.name}, use the secure link below to choose a new password for your customer account.`, actionLabel: 'Choose a new password', actionUrl: link.href, expiry: 'This link expires in 1 hour.'});
        await sendAuthEmail(config, user.email, 'Reset your WilliamsLarry Logistics password', text, html);
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: false,
      expiresIn: 60 * 60,
      sendVerificationEmail: async ({user, token}) => {
        const tokenHash = await hashVerificationToken(token);
        const now = Date.now();
        await env.SHIPMENTS_DB.prepare(`INSERT INTO customer_email_verification_tokens (token_hash, user_id, expires_at)
          VALUES (?, ?, ?)`)
          .bind(tokenHash, user.id, now + 60 * 60 * 1000).run();
        const link = new URL('/customer/verify-email/', config.baseUrl);
        link.hash = `token=${encodeURIComponent(token)}`;
        const text = `Hello ${user.name},\n\nVerify your email address using this one-time link. It expires in 1 hour:\n${link.href}\n\nIf you did not create this account, ignore this email.`;
        const html = brandedEmail({title: 'Verify your email address', message: `Hello ${user.name}, confirm your email to activate your WilliamsLarry Logistics customer account.`, actionLabel: 'Verify email address', actionUrl: link.href, expiry: 'This link expires in 1 hour.'});
        await sendAuthEmail(config, user.email, 'Verify your WilliamsLarry Logistics account', text, html);
      },
    },
    user: {
      changeEmail: {enabled: false},
      deleteUser: {enabled: false},
      additionalFields: {
        customerType: {type: 'string', required: false, defaultValue: 'individual', input: false},
      },
    },
    session: {expiresIn: 60 * 60 * 24 * 14, updateAge: 60 * 60 * 24},
    rateLimit: {enabled: true, window: 60, max: 8, storage: 'database', customRules: {
      '/sign-up/email': {window: 60 * 60, max: 3},
      '/sign-in/email': {window: 60, max: 8},
      '/request-password-reset': {window: 60 * 60, max: 3},
      '/send-verification-email': {window: 60 * 60, max: 3},
    }},
    advanced: {
      useSecureCookies: true,
      ipAddress: {ipAddressHeaders: ['cf-connecting-ip']},
      database: {generateId: 'uuid'},
      defaultCookieAttributes: {httpOnly: true, secure: true, sameSite: 'lax', path: '/'},
    },
  });
}

export function assertCustomerOrigin(request, hosts) {
  const url = new URL(request.url);
  if (!hosts.includes(url.hostname.toLowerCase()) || url.hostname.endsWith('.pages.dev')) {
    throw new HttpError(403, 'This customer portal hostname is not allowed.');
  }
  const origin = request.headers.get('Origin');
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
    if (!origin || new URL(origin).origin !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site') {
      throw new HttpError(403, 'This request origin is not allowed.');
    }
  }
}

export async function customerSession(env, request) {
  await assertCustomerPortalSchema(env.SHIPMENTS_DB);
  const auth = createCustomerAuth(env, request.url);
  const session = await auth.api.getSession({headers: request.headers});
  if (!session?.user?.id) throw new HttpError(401, 'Sign in to access your customer account.');
  if (!session.user.emailVerified) throw new HttpError(403, 'Verify your email address to continue.');
  return session;
}
