import {requirePermission} from '../../../../_lib/authorization.js';
import {json, readJson, responseForError} from '../../../../_lib/http.js';
import {getGuestRequest, hasGuestRequestTable} from '../../../../_lib/guest-requests.js';

export async function onRequestPost({request, env, params, data}) {
  try {
    requirePermission(data.staff, 'shipments.create');
    if (!env.SHIPMENTS_DB) return json(503, {ok: false, message: 'Customer request services are unavailable.'});
    const body = await readJson(request, 2_000);
    if (!['Accepted','Declined'].includes(body.status) || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 1) return json(422, {ok: false, message: 'Choose acceptance or decline and supply the current request version.'});
    const db = env.SHIPMENTS_DB; const now = new Date().toISOString(); const auditId = crypto.randomUUID();
    if (await hasGuestRequestTable(db)) {
      const guest = await getGuestRequest(db, params.id);
      if (guest) {
        const historyId = crypto.randomUUID();
        const results = await db.batch([
          db.prepare(`UPDATE guest_delivery_requests SET status = ?, version = version + 1, updated_at = ?
            WHERE id = ? AND status = 'Submitted' AND version = ?`)
            .bind(body.status, now, params.id, body.expectedVersion),
          db.prepare(`INSERT INTO guest_delivery_request_history
            (id, request_id, from_status, to_status, actor_type, staff_id, created_at)
            SELECT ?, id, 'Submitted', ?, 'staff', ?, ? FROM guest_delivery_requests
            WHERE id = ? AND status = ? AND version = ?`)
            .bind(historyId, body.status, data.staff.id, now, params.id, body.status, body.expectedVersion + 1),
          db.prepare(`INSERT INTO administrative_audit_records(
            id, actor_subject, actor_email, actor_staff_id, actor_role, action,
            resource_type, resource_id, request_id, details_json, created_at)
            SELECT ?, ?, ?, ?, ?, ?, 'guest_delivery_request', id, ?, ?, ?
            FROM guest_delivery_requests WHERE id = ? AND status = ? AND version = ?`)
            .bind(auditId, data.staff.subject, data.staff.email, data.staff.id, data.staff.role,
              `guest.delivery_request_${body.status.toLowerCase()}`, request.headers.get('CF-Ray'),
              JSON.stringify({status: body.status, version: body.expectedVersion + 1}), now,
              params.id, body.status, body.expectedVersion + 1),
        ]);
        if (Number(results[0]?.meta?.changes || 0) !== 1) return json(409, {ok: false, message: 'The request changed. Reload the request list before deciding.'});
        return json(200, {ok: true, source: 'guest', status: body.status, version: body.expectedVersion + 1});
      }
    }
    const results = await db.batch([
      db.prepare(`UPDATE customer_delivery_requests SET status = ?, version = version + 1, updated_at = ?
        WHERE id = ? AND status = 'Submitted' AND version = ?`).bind(body.status, now, params.id, body.expectedVersion),
      db.prepare(`INSERT INTO customer_delivery_request_history(id, request_id, from_status, to_status, actor_type, staff_id, created_at)
        SELECT ?, id, 'Submitted', ?, 'staff', ?, ? FROM customer_delivery_requests WHERE id = ? AND status = ? AND version = ?`)
        .bind(crypto.randomUUID(), body.status, data.staff.id, now, params.id, body.status, body.expectedVersion + 1),
      db.prepare(`INSERT INTO administrative_audit_records(id, actor_subject, actor_email, actor_staff_id, actor_role, action, resource_type, resource_id, request_id, details_json, created_at)
        SELECT ?, ?, ?, ?, ?, ?, 'customer_delivery_request', id, ?, ?, ? FROM customer_delivery_requests WHERE id = ? AND status = ? AND version = ?`)
        .bind(auditId, data.staff.subject, data.staff.email, data.staff.id, data.staff.role,
          `customer.delivery_request_${body.status.toLowerCase()}`, request.headers.get('CF-Ray'), JSON.stringify({status: body.status, version: body.expectedVersion + 1}), now, params.id, body.status, body.expectedVersion + 1),
      db.prepare(`INSERT OR IGNORE INTO customer_notifications(id,user_id,notification_type,request_id,title,public_message,event_key,created_at)
        SELECT ?, user_id, 'delivery_request', id, 'Delivery request updated', 'Your delivery request was ${body.status.toLowerCase()}.', 'delivery-request:' || id || ':' || ? || ':' || ?, ?
        FROM customer_delivery_requests WHERE id = ? AND status = ? AND version = ?`)
        .bind(crypto.randomUUID(), body.status, body.expectedVersion + 1, now, params.id, body.status, body.expectedVersion + 1),
    ]);
    if (Number(results[0]?.meta?.changes || 0) !== 1) return json(409, {ok: false, message: 'The request changed. Reload the request list before deciding.'});
    return json(200, {ok: true, status: body.status, version: body.expectedVersion + 1});
  } catch (caught) { return responseForError(caught, 'Review customer request'); }
}
