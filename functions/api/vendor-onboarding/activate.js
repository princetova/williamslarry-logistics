import {assertVendorOrigin, createVendorAuth, hashVendorToken, vendorAuthConfig, validateVendorEmail} from '../../_lib/vendor-auth.js';
import {error, json, readJson, responseForError} from '../../_lib/http.js';

export async function onRequestPost({request, env}) {
  try {
    const config = vendorAuthConfig(env, request.url); assertVendorOrigin(request, config.hosts);
    const body = await readJson(request, 8_000); const token = String(body.token || '').trim();
    if (!/^[a-f0-9]{64}$/.test(token)) return error(422, 'The invitation token is invalid.');
    const email = validateVendorEmail(body.email); const name = String(body.name || '').trim();
    if (!name || name.length > 120) return error(422, 'Enter the representative name.');
    if (String(body.password || '').length < 12) return error(422, 'Choose a password of at least 12 characters.');
    const now = Date.now(); const tokenHash = await hashVendorToken(token);
    const invite = await env.SHIPMENTS_DB.prepare(`SELECT token_hash, vendor_id, email FROM vendor_invitation_tokens WHERE token_hash=? AND used_at IS NULL AND expires_at>? AND lower(email)=?`).bind(tokenHash, now, email).first();
    if (!invite) return error(410, 'This vendor invitation is expired or already used.');
    const consumed = await env.SHIPMENTS_DB.prepare(`UPDATE vendor_invitation_tokens SET used_at=? WHERE token_hash=? AND used_at IS NULL AND expires_at>?`).bind(now, tokenHash, now).run();
    if (Number(consumed?.meta?.changes || 0) !== 1) return error(410, 'This vendor invitation is expired or already used.');
    const auth = createVendorAuth(env, request.url);
    const authResponse = await auth.handler(new Request(`${config.baseUrl}/api/vendor-auth/sign-up/email`, {method:'POST', headers:{origin: new URL(request.url).origin, 'content-type':'application/json'}, body: JSON.stringify({name, email, password: body.password, callbackURL: `${config.baseUrl}/vendor/`})}));
    if (!authResponse.ok) return noStore(authResponse);
    const user = await env.SHIPMENTS_DB.prepare('SELECT id FROM "user" WHERE lower(email)=?').bind(email).first();
    if (!user) return error(500, 'Vendor activation could not be completed.');
    const timestamp = new Date().toISOString();
    await env.SHIPMENTS_DB.batch([
      env.SHIPMENTS_DB.prepare('UPDATE "user" SET customerType="business" WHERE id=?').bind(user.id),
      env.SHIPMENTS_DB.prepare(`INSERT INTO vendor_members(id,vendor_id,user_id,member_role,status,created_at,updated_at) VALUES(?,?,?,'Owner','Active',?,?)`).bind(crypto.randomUUID(), invite.vendor_id, user.id, timestamp, timestamp),
      env.SHIPMENTS_DB.prepare(`UPDATE vendor_accounts SET status='Active',version=version+1,updated_at=? WHERE id=? AND status='Approved'`).bind(timestamp, invite.vendor_id),
    ]);
    return json(200, {ok:true, message:'Vendor activation complete. Sign in through the Vendor Portal.'});
  } catch (caught) { return responseForError(caught, 'Activate vendor account'); }
}

function noStore(response) { const headers = new Headers(response.headers); headers.set('cache-control','no-store'); return new Response(response.body,{status:response.status,statusText:response.statusText,headers}); }
