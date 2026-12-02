import {parsePage} from '../../../_lib/customer.js';
import {json, readJson, responseForError} from '../../../_lib/http.js';

export async function onRequestGet({request, data}) {
  try {
    const {limit, offset} = parsePage(request.url);
    const result = await data.customerDb.prepare(`SELECT id, label, contact_name AS contactName, phone, address_line AS addressLine,
      city, region, postal_code AS postalCode, country, is_default AS isDefault, version, created_at AS createdAt
      FROM customer_addresses WHERE user_id = ? ORDER BY is_default DESC, updated_at DESC LIMIT ? OFFSET ?`)
      .bind(data.customer.id, limit, offset).all();
    return json(200, {ok: true, items: (result.results || []).map(row => ({...row, isDefault: Boolean(row.isDefault)})), page: {limit, offset, hasMore: (result.results || []).length === limit}});
  } catch (caught) { return responseForError(caught, 'Customer addresses'); }
}

export async function onRequestPost({request, data}) {
  try {
    const body = await readJson(request, 8_000);
    const fields = ['label','contactName','phone','addressLine','city','region','country'];
    const max = {label:40,contactName:90,phone:24,addressLine:300,city:80,region:80,country:80};
    for (const key of fields) if (typeof body[key] !== 'string' || !body[key].trim() || body[key].trim().length > max[key]) return json(422, {ok: false, message: `Check the ${key} field.`});
    if (typeof body.postalCode !== 'string' || body.postalCode.length > 20) return json(422, {ok: false, message: 'Check the postal code.'});
    const isDefault = body.isDefault === true ? 1 : 0;
    const id = crypto.randomUUID(); const now = new Date().toISOString();
    const statements = [];
    if (isDefault) statements.push(data.customerDb.prepare('UPDATE customer_addresses SET is_default = 0, version = version + 1, updated_at = ? WHERE user_id = ?').bind(now, data.customer.id));
    statements.push(data.customerDb.prepare(`INSERT INTO customer_addresses(id, user_id, label, contact_name, phone, address_line, city, region, postal_code, country, is_default, version, created_at, updated_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`)
      .bind(id, data.customer.id, body.label.trim(), body.contactName.trim(), body.phone.trim(), body.addressLine.trim(), body.city.trim(), body.region.trim(), body.postalCode.trim(), body.country.trim(), isDefault, now, now));
    await data.customerDb.batch(statements);
    return json(201, {ok: true, id});
  } catch (caught) { return responseForError(caught, 'Create customer address'); }
}
