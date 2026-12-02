import {json, readJson, responseForError} from '../../../_lib/http.js';

export async function onRequestPatch({request, data, params}) {
  try {
    const body = await readJson(request, 8_000);
    const label = typeof body.label === 'string' ? body.label.trim() : '';
    const fields = ['contactName','phone','addressLine','city','region','country'];
    if (!label || label.length > 40 || fields.some(k => typeof body[k] !== 'string' || !body[k].trim() || body[k].length > 300) || typeof body.postalCode !== 'string' || body.postalCode.length > 20) return json(422, {ok: false, message: 'Check the address details.'});
    if (!Number.isInteger(body.version) || body.version < 1) return json(422, {ok: false, message: 'Reload the address and try again.'});
    const now = new Date().toISOString();
    const mutationId = crypto.randomUUID();
    const current = await data.customerDb.prepare('SELECT id FROM customer_addresses WHERE id = ? AND user_id = ?').bind(params.id, data.customer.id).first();
    if (!current) return json(404, {ok: false, message: 'Address not found.'});
    const update = data.customerDb.prepare(`UPDATE customer_addresses SET label=?,contact_name=?,phone=?,address_line=?,city=?,region=?,postal_code=?,country=?,is_default=0,version=version+1,updated_at=?,last_mutation_id=? WHERE id=? AND user_id=? AND version=?`)
      .bind(label,body.contactName.trim(),body.phone.trim(),body.addressLine.trim(),body.city.trim(),body.region.trim(),body.postalCode.trim(),body.country.trim(),now,mutationId,params.id,data.customer.id,body.version);
    const operations = [update];
    if (body.isDefault === true) {
      operations.push(data.customerDb.prepare('UPDATE customer_addresses SET is_default=0, version=version+1, updated_at=? WHERE user_id=? AND id!=? AND is_default=1 AND EXISTS(SELECT 1 FROM customer_addresses WHERE id=? AND user_id=? AND last_mutation_id=?)')
        .bind(now,data.customer.id,params.id,params.id,data.customer.id,mutationId));
      operations.push(data.customerDb.prepare('UPDATE customer_addresses SET is_default=1 WHERE id=? AND user_id=? AND last_mutation_id=? AND version=?')
        .bind(params.id,data.customer.id,mutationId,body.version+1));
    }
    const results = await data.customerDb.batch(operations);
    return Number(results[0]?.meta?.changes) === 1 ? json(200, {ok: true, version: body.version + 1}) : json(409, {ok: false, message: 'This address changed. Reload and try again.'});
  } catch (caught) { return responseForError(caught, 'Update customer address'); }
}

export async function onRequestDelete({data, params, request}) {
  try {
    const version = Number(new URL(request.url).searchParams.get('version'));
    if (!Number.isInteger(version) || version < 1) return json(422, {ok: false, message: 'A valid address version is required.'});
    const result = await data.customerDb.prepare('DELETE FROM customer_addresses WHERE id = ? AND user_id = ? AND version = ?').bind(params.id, data.customer.id, version).run();
    return Number(result.meta?.changes) === 1 ? json(200, {ok: true}) : json(409, {ok: false, message: 'This address changed or no longer exists.'});
  } catch (caught) { return responseForError(caught, 'Delete customer address'); }
}
