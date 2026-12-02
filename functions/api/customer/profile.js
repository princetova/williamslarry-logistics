import {json, readJson, responseForError} from '../../_lib/http.js';

export async function onRequestGet({data}) {
  try {
    const profile = await data.customerDb.prepare(`SELECT account_type AS accountType, business_name AS businessName,
      phone, version, created_at AS createdAt, updated_at AS updatedAt FROM customer_profiles WHERE user_id = ?`)
      .bind(data.customer.id).first();
    return json(200, {ok: true, profile: profile || {accountType: 'individual', businessName: '', phone: ''}});
  } catch (caught) { return responseForError(caught, 'Customer profile'); }
}

export async function onRequestPatch({request, data}) {
  try {
    const body = await readJson(request, 4_000);
    const accountType = body.accountType === 'business' ? 'business' : body.accountType === 'individual' ? 'individual' : null;
    if (!accountType || typeof body.phone !== 'string' || body.phone.length > 24 || typeof body.businessName !== 'string' || body.businessName.length > 120 || (accountType === 'business' && !body.businessName.trim())) {
      return json(422, {ok: false, message: 'Check your account type and contact details.'});
    }
    const now = new Date().toISOString();
    await data.customerDb.prepare(`INSERT INTO customer_profiles(user_id, account_type, business_name, phone, version, created_at, updated_at)
      VALUES (?, ?, ?, ?, 1, ?, ?) ON CONFLICT(user_id) DO UPDATE SET account_type = excluded.account_type,
      business_name = excluded.business_name, phone = excluded.phone, version = customer_profiles.version + 1, updated_at = excluded.updated_at`)
      .bind(data.customer.id, accountType, body.businessName.trim(), body.phone.trim(), now, now).run();
    return json(200, {ok: true, profile: {accountType, businessName: body.businessName.trim(), phone: body.phone.trim(), updatedAt: now}});
  } catch (caught) { return responseForError(caught, 'Update customer profile'); }
}
