import {betterAuth} from 'better-auth';
import {HttpError} from './http.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function vendorAuthConfig(env, requestUrl) {
  const hosts = String(env.VENDOR_ALLOWED_HOSTS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
  const baseUrl = String(env.VENDOR_AUTH_BASE_URL || '').trim().replace(/\/$/, '');
  const secret = String(env.VENDOR_AUTH_SECRET || '');
  const url = new URL(requestUrl);
  const base = baseUrl ? new URL(baseUrl) : null;
  if (String(env.VENDOR_PORTAL_ENABLED || '').toLowerCase() !== 'true' || !env.SHIPMENTS_DB ||
      secret.length < 32 || !base || base.protocol !== 'https:' || !hosts.length ||
      !hosts.includes(url.hostname.toLowerCase()) || base.host.toLowerCase() !== url.host.toLowerCase() ||
      !hosts.includes(base.hostname.toLowerCase()) || url.hostname.endsWith('.pages.dev')) {
    throw new HttpError(503, 'Vendor account services are not available.');
  }
  return {hosts, baseUrl, secret, db: env.SHIPMENTS_DB};
}

export function assertVendorOrigin(request, hosts) {
  const url = new URL(request.url);
  if (!hosts.includes(url.hostname.toLowerCase()) || url.hostname.endsWith('.pages.dev')) {
    throw new HttpError(403, 'This vendor portal hostname is not allowed.');
  }
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method.toUpperCase())) {
    const origin = request.headers.get('Origin');
    if (!origin || new URL(origin).origin !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site') {
      throw new HttpError(403, 'This request origin is not allowed.');
    }
  }
}

export function createVendorAuth(env, requestUrl) {
  const config = vendorAuthConfig(env, requestUrl);
  return betterAuth({
    appName: 'WILLIAMSLARRY LOGISTICS Vendor Portal',
    baseURL: config.baseUrl,
    basePath: '/api/vendor-auth',
    secret: config.secret,
    database: env.SHIPMENTS_DB,
    trustedOrigins: config.hosts.map(host => `https://${host}`),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      autoSignIn: false,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    user: {
      changeEmail: {enabled: false},
      deleteUser: {enabled: false},
      additionalFields: {
        customerType: {type: 'string', required: false, defaultValue: 'business', input: false},
      },
    },
    session: {expiresIn: 60 * 60 * 24 * 14, updateAge: 60 * 60 * 24},
    rateLimit: {enabled: true, window: 60, max: 8, storage: 'database'},
    advanced: {
      useSecureCookies: true,
      ipAddress: {ipAddressHeaders: ['cf-connecting-ip']},
      database: {generateId: 'uuid'},
      defaultCookieAttributes: {httpOnly: true, secure: true, sameSite: 'lax', path: '/'},
    },
  });
}

export async function hashVendorToken(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(token)));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function vendorSession(env, request) {
  const config = vendorAuthConfig(env, request.url);
  const auth = createVendorAuth(env, request.url);
  const session = await auth.api.getSession({headers: request.headers});
  if (!session?.user?.id) throw new HttpError(401, 'Sign in to access your vendor account.');
  const row = await env.SHIPMENTS_DB.prepare(`SELECT members.id AS member_id, members.member_role,
    members.status AS member_status, vendors.id AS vendor_id, vendors.business_name,
    vendors.status AS vendor_status
    FROM vendor_members members JOIN vendor_accounts vendors ON vendors.id = members.vendor_id
    WHERE members.user_id = ? AND members.status = 'Active' AND vendors.status = 'Active'`)
    .bind(session.user.id).first();
  if (!row) throw new HttpError(403, 'This account is not an active approved vendor member.');
  return {config, auth, user: session.user, session: session.session, member: {
    id: row.member_id, userId: session.user.id, vendorId: row.vendor_id, memberRole: row.member_role,
    vendorStatus: row.vendor_status, businessName: row.business_name,
  }};
}

export function validateVendorEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) throw new HttpError(422, 'Enter a valid vendor email address.');
  return email;
}
