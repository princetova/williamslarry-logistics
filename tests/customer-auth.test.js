import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {LocalD1} from './helpers/local-d1.js';
import {assertCustomerPortalSchema, createCustomerAuth, customerAuthConfig, reserveCustomerAuthEmail} from '../functions/_lib/customer-auth.js';
import {onRequestGet as portalStatus} from '../functions/api/customer-portal/status.js';
import {onRequest as customerShellMiddleware} from '../functions/customer/_middleware.js';
import {onRequest as customerAuthRoute} from '../functions/api/customer-auth/[[path]].js';

const here = dirname(fileURLToPath(import.meta.url));
const migrations = [1,2,3,4,5].map(number => resolve(here, `../migrations/000${number}_${['create_shipment_tracking','add_staff_authorization','add_dispatch_workflow','add_admin_portal_monitoring','customer_auth_portal'][number-1]}.sql`));

function authDatabase(db) {
  return {
    prepare: sql => db.prepare(sql),
    batch: statements => db.batch(statements),
    exec: async sql => db.database.exec(sql),
  };
}

test('customer registration, verification, sign-in, session, sign-out and password recovery use Better Auth on D1 schema', async () => {
  const db = new LocalD1(migrations);
  const emails = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(String(url), 'https://api.resend.com/emails');
    const message = JSON.parse(options.body);
    emails.push(message);
    return new Response(JSON.stringify({id: `synthetic-${emails.length}`}), {status: 200, headers: {'content-type': 'application/json'}});
  };
  const env = {
    SHIPMENTS_DB: authDatabase(db), CUSTOMER_PORTAL_ENABLED: 'true', CUSTOMER_REGISTRATION_MODE: 'public',
    CUSTOMER_AUTH_BASE_URL: 'https://williamslarrylogistics.com',
    CUSTOMER_ALLOWED_HOSTS: 'williamslarrylogistics.com',
    CUSTOMER_AUTH_SECRET: 'synthetic-customer-auth-secret-at-least-32-chars',
    RESEND_API_KEY: 're_synthetic', EMAIL_FROM: 'WilliamsLarry <enquiries@notify.williamslarrylogistics.com>',
    EMAIL_ENABLED: 'true',
  };
  const auth = createCustomerAuth(env, 'https://williamslarrylogistics.com/api/customer-auth/sign-up/email');
  const base = 'https://williamslarrylogistics.com/api/customer-auth';
  const send = (path, body) => auth.handler(new Request(`${base}/${path}`, {
    method: 'POST', headers: {origin: 'https://williamslarrylogistics.com', 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.10'},
    body: JSON.stringify(body),
  }));
  const read = url => auth.handler(new Request(url, {headers: {'cf-connecting-ip': '192.0.2.10'}}));
  const extractToken = email => {
    const match = email?.text?.match(/https:\/\/williamslarrylogistics\.com\/[^\s]+/);
    assert(match, 'the synthetic email should contain a same-origin one-time link');
    const url = new URL(match[0]);
    const token = new URLSearchParams(url.hash.slice(1)).get('token');
    assert(token, 'one-time token should be held in a URL fragment so scanners do not submit it');
    assert.match(email.html || '', /#007bff/i, 'customer emails should use the approved electric blue brand');
    return token;
  };
  try {
    const created = await send('sign-up/email', {name: 'Synthetic Customer', email: 'customer@example.test', password: 'SyntheticPassphrase#4721', callbackURL: 'https://williamslarrylogistics.com/customer/'});
    assert.equal(created.status, 200);
    assert.equal((await created.json()).token, null);
    assert.equal(db.rows('SELECT COUNT(*) AS count FROM user')[0].count, 1);
    assert.equal(db.rows('SELECT COUNT(*) AS count FROM staff_accounts')[0].count, 0);
    assert.equal(emails.length, 1);
    assert.match(emails[0].subject, /verify/i);
    assert.match(emails[0].html, /WILLIAMSLARRY/);
    const issuedToken = db.rows('SELECT expires_at, consumed_at FROM customer_email_verification_tokens')[0];
    assert(issuedToken.expires_at > Date.now() && issuedToken.expires_at <= Date.now() + 60 * 60 * 1000);
    assert.equal(issuedToken.consumed_at, null);

    const duplicate = await send('sign-up/email', {name: 'Different Name', email: 'customer@example.test', password: 'SyntheticPassphrase#4721', callbackURL: 'https://williamslarrylogistics.com/customer/'});
    assert.equal(duplicate.status, 200, 'duplicate registration should return the same generic success shape');
    assert.equal((await duplicate.json()).token, null);
    assert.equal(db.rows('SELECT COUNT(*) AS count FROM user')[0].count, 1);
    const unknownReset = await send('request-password-reset', {email:'unknown@example.test',redirectTo:'https://williamslarrylogistics.com/customer/login/'});
    assert.equal(unknownReset.status,200);
    assert.equal(emails.length,1,'unknown recovery requests must not reveal account existence by sending email');

    const unverified = await send('sign-in/email', {email: 'customer@example.test', password: 'SyntheticPassphrase#4721'});
    assert.equal(unverified.status, 403);

    const verificationToken = extractToken(emails[0]);
    const verificationClaims = JSON.parse(Buffer.from(verificationToken.split('.')[1], 'base64url').toString('utf8'));
    assert.equal(verificationClaims.exp - verificationClaims.iat, 60 * 60, 'verification tokens should expire after one hour');
    const verificationLanding = await customerShellMiddleware({request:new Request('https://williamslarrylogistics.com/customer/verify-email/'),env,next:async()=>new Response('verification landing')});
    assert.equal(await verificationLanding.text(), 'verification landing');
    assert.equal(db.rows('SELECT emailVerified FROM user WHERE email = ?', 'customer@example.test')[0].emailVerified, 0,
      'loading the verification landing page for a mail scanner must not consume the token');
    assert.equal(db.rows('SELECT consumed_at FROM customer_email_verification_tokens')[0].consumed_at, null,
      'loading the landing page must not consume the database token gate');
    const verificationUrl = new URL(`${base}/verify-email`);
    verificationUrl.searchParams.set('token', verificationToken);
    verificationUrl.searchParams.set('callbackURL', 'https://williamslarrylogistics.com/customer/');
    const concurrentVerifications = await Promise.all(Array.from({length: 2}, () => customerAuthRoute({
      request:new Request(verificationUrl.href,{headers:{'cf-connecting-ip':'192.0.2.10'}}),env,
    })));
    assert(concurrentVerifications.every(result => result.status === 302));
    assert.equal(concurrentVerifications.filter(result => /error=INVALID_TOKEN/.test(result.headers.get('location') || '')).length, 1,
      'only one concurrent verification request may consume a token');
    assert.equal(db.rows('SELECT emailVerified FROM user WHERE email = ?', 'customer@example.test')[0].emailVerified, 1);
    assert(db.rows('SELECT consumed_at FROM customer_email_verification_tokens')[0].consumed_at > 0);
    const verificationReplay = await customerAuthRoute({request:new Request(verificationUrl.href,{headers:{'cf-connecting-ip':'192.0.2.10'}}),env});
    assert.equal(verificationReplay.status, 302, 'consumed verification links must be rejected on replay');
    assert.match(verificationReplay.headers.get('location') || '', /error=INVALID_TOKEN/);

    const signedIn = await send('sign-in/email', {email: 'customer@example.test', password: 'SyntheticPassphrase#4721'});
    assert.equal(signedIn.status, 200);
    const cookie = signedIn.headers.get('set-cookie');
    assert(cookie && /session_token=/.test(cookie), 'successful sign-in should set a session cookie');
    const sessionCookie = cookie.split(';')[0];
    const session = await auth.handler(new Request(`${base}/get-session`, {headers: {cookie: sessionCookie, 'cf-connecting-ip': '192.0.2.10'}}));
    assert.equal(session.status, 200);
    assert.equal((await session.json()).user.email, 'customer@example.test');
    const concurrentSignIns = await Promise.all(Array.from({length:3}, () => send('sign-in/email', {email:'customer@example.test',password:'SyntheticPassphrase#4721'})));
    assert(concurrentSignIns.every(result => result.status === 200), 'concurrent valid sign-ins should complete without losing auth state');
    const concurrentTokens = concurrentSignIns.map(result => result.headers.get('set-cookie')?.match(/session_token=([^;]+)/)?.[1]);
    assert(concurrentTokens.every(Boolean));
    assert.equal(new Set(concurrentTokens).size, concurrentTokens.length, 'concurrent sign-ins should create distinct sessions');
    const expiringSessionCookie = `session_token=${concurrentTokens[0]}`;
    await db.database.prepare('UPDATE session SET expiresAt = ? WHERE token = ?').run(Date.now() - 1, decodeURIComponent(concurrentTokens[0]));
    const expiredSession = await auth.handler(new Request(`${base}/get-session`, {headers:{cookie:expiringSessionCookie,'cf-connecting-ip':'192.0.2.10'}}));
    assert.equal(await expiredSession.text(), 'null', 'expired D1 sessions must no longer authenticate');
    const edgeSignIn = await customerAuthRoute({request:new Request(`${base}/sign-in/email`,{method:'POST',headers:{origin:'https://williamslarrylogistics.com','content-type':'application/json','cf-connecting-ip':'192.0.2.10'},body:JSON.stringify({email:'customer@example.test',password:'SyntheticPassphrase#4721'})}),env});
    assert.equal(edgeSignIn.headers.get('cache-control'),'no-store');
    assert.match(edgeSignIn.headers.get('set-cookie') || '',/session_token=/);
    const crossOrigin = await customerAuthRoute({request:new Request(`${base}/sign-in/email`,{method:'POST',headers:{origin:'https://attacker.example','content-type':'application/json','cf-connecting-ip':'192.0.2.10'},body:JSON.stringify({email:'customer@example.test',password:'SyntheticPassphrase#4721'})}),env});
    assert.equal(crossOrigin.status,403);

    const resetRequested = await send('request-password-reset', {email: 'customer@example.test', redirectTo: 'https://williamslarrylogistics.com/customer/login/'});
    assert.equal(resetRequested.status, 200);
    assert.equal(emails.length, 2);
    assert.match(emails[1].subject, /reset/i);
    assert.match(emails[1].html, /#007bff/i);
    const resetToken = extractToken(emails[1]);
    const resetExpiry = db.rows("SELECT expiresAt FROM verification WHERE identifier LIKE 'reset-password:%'")[0]?.expiresAt;
    assert(resetExpiry, 'password recovery must persist an expiry');
    const resetExpiryMs = new Date(resetExpiry).getTime();
    assert(resetExpiryMs > Date.now() && resetExpiryMs <= Date.now() + 60 * 60 * 1000,
      'password recovery links must expire within one hour');
    const resetLanding = await customerShellMiddleware({request:new Request('https://williamslarrylogistics.com/customer/login/'),env,next:async()=>new Response('reset landing')});
    assert.equal(await resetLanding.text(), 'reset landing');
    const reset = await send('reset-password', {newPassword: 'NewSyntheticPassphrase#93841', token: resetToken});
    assert.equal(reset.status, 200);
    const replayedReset = await send('reset-password', {newPassword: 'AnotherSyntheticPassphrase#94321', token: resetToken});
    assert.notEqual(replayedReset.status, 200, 'a consumed reset token must not be replayable');
    const oldSession = await auth.handler(new Request(`${base}/get-session`, {headers: {cookie: sessionCookie, 'cf-connecting-ip': '192.0.2.10'}}));
    assert.equal(await oldSession.text(),'null','password recovery should revoke existing sessions');
    const oldPassword = await send('sign-in/email', {email: 'customer@example.test', password: 'SyntheticPassphrase#4721'});
    assert.equal(oldPassword.status, 401);
    const newPassword = await send('sign-in/email', {email: 'customer@example.test', password: 'NewSyntheticPassphrase#93841'});
    assert.equal(newPassword.status, 200);
    const newCookie = newPassword.headers.get('set-cookie')?.split(';')[0];
    assert(newCookie);
    const browserSignOutHeaders = {origin: 'https://williamslarrylogistics.com', cookie: newCookie,
      'content-type': 'application/json', accept: 'application/json', 'cf-connecting-ip': '192.0.2.10'};
    const signedOut = await auth.handler(new Request(`${base}/sign-out`, {
      method: 'POST', headers: browserSignOutHeaders, body: JSON.stringify({}),
    }));
    assert.equal(signedOut.status, 200);
    const afterSignOut = await auth.handler(new Request(`${base}/get-session`, {headers: {cookie: newCookie, 'cf-connecting-ip': '192.0.2.10'}}));
    assert.equal(await afterSignOut.text(), 'null');
  } finally {
    globalThis.fetch = originalFetch;
    db.close();
  }
});

test('customer auth email reservations cap concurrent recipients and global daily volume', async () => {
  const db = new LocalD1(migrations);
  const secret = 'synthetic-customer-auth-secret-at-least-32-chars';
  try {
    const recipient = 'limited@example.test';
    const sameRecipient = await Promise.all(Array.from({length: 8}, () =>
      reserveCustomerAuthEmail(authDatabase(db), secret, recipient, 1_000_000)));
    assert.equal(sameRecipient.filter(Boolean).length, 2, 'only two sends per recipient may reserve an hourly slot');

    const globalReservations = await Promise.all(Array.from({length: 40}, (_, index) =>
      reserveCustomerAuthEmail(authDatabase(db), secret, `global-${index}@example.test`, 1_000_000)));
    assert.equal(globalReservations.filter(Boolean).length, 28, 'the global daily customer-auth email cap is 30');
    assert.equal(db.rows('SELECT COUNT(*) AS count FROM customer_auth_email_events')[0].count, 30);

    const later = await reserveCustomerAuthEmail(authDatabase(db), secret, 'later@example.test', 87_401_001);
    assert.equal(later, true, 'expired quota events are pruned before the next day window');
    assert.equal(db.rows('SELECT COUNT(*) AS count FROM customer_auth_email_events')[0].count, 1);
  } finally {
    db.close();
  }
});

test('concurrent registration and password-reset requests do not fan out customer emails', async () => {
  const db = new LocalD1(migrations);
  const originalFetch = globalThis.fetch;
  const emails = [];
  globalThis.fetch = async (_url, options) => {
    emails.push(JSON.parse(options.body));
    return new Response(JSON.stringify({id:`synthetic-${emails.length}`}), {status:200,headers:{'content-type':'application/json'}});
  };
  const env = {
    SHIPMENTS_DB: authDatabase(db), CUSTOMER_PORTAL_ENABLED:'true', CUSTOMER_REGISTRATION_MODE:'public', CUSTOMER_AUTH_BASE_URL:'https://williamslarrylogistics.com',
    CUSTOMER_ALLOWED_HOSTS:'williamslarrylogistics.com', CUSTOMER_AUTH_SECRET:'synthetic-customer-auth-secret-at-least-32-chars',
    RESEND_API_KEY:'re_synthetic', EMAIL_FROM:'enquiries@notify.williamslarrylogistics.com', EMAIL_ENABLED:'true',
  };
  const base = 'https://williamslarrylogistics.com/api/customer-auth';
  const send = (path, body, index) => customerAuthRoute({request:new Request(`${base}/${path}`, {
    method:'POST', headers:{origin:'https://williamslarrylogistics.com','content-type':'application/json','cf-connecting-ip':`192.0.2.${index}`},
    body:JSON.stringify(body),
  }),env});
  try {
    const registrations = await Promise.all(Array.from({length:4}, (_, index) => send('sign-up/email', {
      name:'Concurrent Customer', email:'concurrent@example.test', password:'SyntheticPassphrase#4721',
      callbackURL:'https://williamslarrylogistics.com/customer/',
    }, index + 20)));
    assert(registrations.every(result => result.status === 200), 'racing duplicate registrations retain generic success responses');
    assert.equal(db.rows('SELECT COUNT(*) AS count FROM user WHERE email = ?', 'concurrent@example.test')[0].count, 1);
    assert(emails.length <= 2, 'concurrent duplicate registration cannot send more than the recipient cap');

    const resets = await Promise.all(Array.from({length:5}, (_, index) => send('request-password-reset', {
      email:'concurrent@example.test', redirectTo:'https://williamslarrylogistics.com/customer/login/',
    }, index + 30)));
    assert(resets.every(result => result.status === 200), 'rate-limited recovery responses remain generic');
    assert(emails.length <= 2, 'concurrent recovery requests stay within the same recipient cap');
    assert.equal(db.rows('SELECT COUNT(*) AS count FROM customer_auth_email_events')[0].count, emails.length,
      'only emails admitted by the quota consume a send reservation');
  } finally {
    globalThis.fetch = originalFetch;
    db.close();
  }
});

test('customer authentication is disabled by default and rejects unapproved or preview hosts', () => {
  const base = {
    SHIPMENTS_DB: {}, CUSTOMER_PORTAL_ENABLED: 'true', CUSTOMER_AUTH_BASE_URL: 'https://williamslarrylogistics.com',
    CUSTOMER_ALLOWED_HOSTS: 'williamslarrylogistics.com', CUSTOMER_AUTH_SECRET: 'synthetic-customer-auth-secret-at-least-32-chars',
    RESEND_API_KEY: 're_synthetic', EMAIL_FROM: 'enquiries@notify.williamslarrylogistics.com', EMAIL_ENABLED: 'true',
  };
  assert.throws(() => customerAuthConfig({...base, CUSTOMER_PORTAL_ENABLED: 'false'}, 'https://williamslarrylogistics.com/'), error => error.status === 503);
  assert.throws(() => customerAuthConfig(base, 'https://preview.pages.dev/'), error => error.status === 503);
  assert.throws(() => customerAuthConfig(base, 'https://evil.example/'), error => error.status === 503);
  assert.doesNotThrow(() => customerAuthConfig(base, 'https://williamslarrylogistics.com/'));
});

test('customer registration defaults closed and restricted testing accepts only an allowlisted email', async () => {
  const db = new LocalD1(migrations);
  const originalFetch = globalThis.fetch;
  const emails = [];
  globalThis.fetch = async (_url, options) => {
    emails.push(JSON.parse(options.body));
    return new Response(JSON.stringify({id:`pilot-${emails.length}`}), {status:200,headers:{'content-type':'application/json'}});
  };
  const base = {
    SHIPMENTS_DB:authDatabase(db), CUSTOMER_PORTAL_ENABLED:'true',
    CUSTOMER_AUTH_BASE_URL:'https://williamslarrylogistics.com', CUSTOMER_ALLOWED_HOSTS:'williamslarrylogistics.com',
    CUSTOMER_AUTH_SECRET:'synthetic-customer-auth-secret-at-least-32-chars', RESEND_API_KEY:'re_synthetic',
    EMAIL_FROM:'enquiries@notify.williamslarrylogistics.com', EMAIL_ENABLED:'true',
  };
  const request = (email, env) => customerAuthRoute({request:new Request('https://williamslarrylogistics.com/api/customer-auth/sign-up/email', {
    method:'POST',headers:{origin:'https://williamslarrylogistics.com','content-type':'application/json'},
    body:JSON.stringify({name:'Pilot Customer',email,password:'SyntheticPassphrase#4721'}),
  }),env});
  try {
    const disabled = await request('anyone@example.test', base);
    assert.equal(disabled.status,403);
    assert.deepEqual(await disabled.json(), {ok:false,message:'Customer registration is temporarily unavailable.'});
    assert.equal(emails.length,0);

    const allowlisted = await request('pilot@example.test', {...base,CUSTOMER_REGISTRATION_MODE:'allowlist',CUSTOMER_REGISTRATION_EMAIL_ALLOWLIST:'pilot@example.test'});
    assert.equal(allowlisted.status,200);
    assert.equal(emails.length,1);
    assert.equal(emails[0].to[0],'pilot@example.test');
    assert.equal(db.rows('SELECT COUNT(*) AS count FROM user')[0].count,1);
    assert.throws(() => customerAuthConfig({...base,CUSTOMER_REGISTRATION_MODE:'allowlist'},'https://williamslarrylogistics.com/'), error => error.status === 503,
      'an empty allowlist must fail closed');
  } finally {
    globalThis.fetch = originalFetch;
    db.close();
  }
});

test('Customer Portal stays hidden until migration 0005 schema is present', async () => {
  const db = new LocalD1([]);
  const env = {SHIPMENTS_DB: db, CUSTOMER_PORTAL_ENABLED:'true', CUSTOMER_AUTH_BASE_URL:'https://williamslarrylogistics.com',
    CUSTOMER_ALLOWED_HOSTS:'williamslarrylogistics.com', CUSTOMER_AUTH_SECRET:'synthetic-customer-auth-secret-at-least-32-chars',
    RESEND_API_KEY:'re_synthetic', EMAIL_FROM:'enquiries@notify.williamslarrylogistics.com', EMAIL_ENABLED:'true'};
  await assert.rejects(assertCustomerPortalSchema(db), error => error.status === 503);
  const status = await portalStatus({request:new Request('https://williamslarrylogistics.com/api/customer-portal/status'),env});
  assert.deepEqual(await status.json(), {available:false});
  let continued = false;
  const login = await customerShellMiddleware({request:new Request('https://williamslarrylogistics.com/customer/login/'),env,next:async()=>{continued=true;return new Response('login');}});
  assert.equal(login.status,302);
  assert.equal(login.headers.get('location'),'/');
  assert.equal(continued,false);
  db.close();
});

test('customer login initializes sign-in mode and CSS honors hidden auth controls', async () => {
  const html = await readFile(resolve(here, '../public/customer/login/index.html'), 'utf8');
  const script = await readFile(resolve(here, '../public/scripts/customer-login.js'), 'utf8');
  const css = await readFile(resolve(here, '../public/styles/customer-portal.css'), 'utf8');
  assert.match(html, /id="name-wrap" hidden/);
  assert.match(script, /setMode\('signin'\)/);
  assert.match(css, /\[hidden\]\s*\{\s*display\s*:\s*none\s*!important\s*\}/);
});
