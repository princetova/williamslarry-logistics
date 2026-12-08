const encoder = new TextEncoder();
const COOKIE = 'wll_staff_registration';
const MAX_AGE = 60 * 60 * 24;

function base64url(bytes) { return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
async function key(secret) { return crypto.subtle.importKey('raw', encoder.encode(secret), {name:'HMAC', hash:'SHA-256'}, false, ['sign']); }
async function signature(secret, value) { return base64url(await crypto.subtle.sign('HMAC', await key(secret), encoder.encode(value))); }
function cookieValue(request) { return String(request.headers.get('Cookie') || '').split(';').map(v => v.trim()).find(v => v.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) || ''; }

export async function issueStaffIdentificationCookie(env, staff) {
  const secret = String(env?.RATE_LIMIT_PEPPER || '');
  if (secret.length < 32 || !staff?.id || !staff.registrationNumber) return null;
  const expires = Math.floor(Date.now() / 1000) + MAX_AGE;
  const payload = `${staff.id}|${staff.registrationNumber}|${expires}`;
  return `${payload}.${await signature(secret, payload)}`;
}

export async function hasStaffIdentification(request, env, staff) {
  const secret = String(env?.RATE_LIMIT_PEPPER || '');
  const raw = cookieValue(request);
  if (secret.length < 32 || !raw) return false;
  const last = raw.lastIndexOf('.');
  if (last <= 0) return false;
  const payload = raw.slice(0, last), provided = raw.slice(last + 1);
  const expected = await signature(secret, payload);
  if (provided !== expected) return false;
  const [staffId, registration, expires] = payload.split('|');
  return staffId === staff?.id && registration === staff?.registrationNumber && Number(expires) > Math.floor(Date.now() / 1000);
}

export function identificationCookieHeader(value) { return `${COOKIE}=${value}; Max-Age=${MAX_AGE}; Path=/api/staff; Secure; HttpOnly; SameSite=Lax`; }
