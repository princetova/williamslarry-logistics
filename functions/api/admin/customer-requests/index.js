import {requirePermission} from '../../../_lib/authorization.js';
import {json, responseForError} from '../../../_lib/http.js';
import {hasGuestRequestTable} from '../../../_lib/guest-requests.js';

export async function onRequestGet({request, env, data}) {
  try {
    requirePermission(data.staff, 'shipments.read.all');
    if (!env.SHIPMENTS_DB) return json(503, {ok: false, message: 'Customer request services are unavailable.'});
    const params = new URL(request.url).searchParams;
    const limit = Math.min(50, Math.max(1, Number(params.get('limit') || 20)));
    const offset = Math.max(0, Number(params.get('offset') || 0));
    if (!Number.isInteger(limit) || !Number.isInteger(offset) || offset > 100_000) return json(422, {ok: false, message: 'Invalid pagination.'});
    const status = String(params.get('status') || 'Submitted');
    if (!['Notification pending','Submitted','Notification failed','Accepted','Declined','Converted'].includes(status)) return json(422, {ok: false, message: 'Invalid request status.'});
    const guestTable = await hasGuestRequestTable(env.SHIPMENTS_DB);
    const customerSelect = `SELECT id, 'customer' AS source, 'quote' AS formSource, request_reference AS requestReference, enquiry_reference AS enquiryReference,
      status, sender_name AS senderName, sender_email AS senderEmail, sender_phone AS senderPhone, receiver_name AS receiverName,
      receiver_email AS receiverEmail, receiver_phone AS receiverPhone, pickup_address AS pickupAddress,
      destination_address AS destinationAddress, service, items, notes, version, created_at AS createdAt,
      updated_at AS updatedAt, shipment_id AS shipmentId FROM customer_delivery_requests WHERE status = ?`;
    const guestSelect = `SELECT id, 'guest' AS source, form_source AS formSource, request_reference AS requestReference, enquiry_reference AS enquiryReference,
      status, sender_name AS senderName, sender_email AS senderEmail, sender_phone AS senderPhone, receiver_name AS receiverName,
      receiver_email AS receiverEmail, receiver_phone AS receiverPhone, pickup_address AS pickupAddress,
      destination_address AS destinationAddress, service, items, notes, version, created_at AS createdAt,
      updated_at AS updatedAt, shipment_id AS shipmentId FROM guest_delivery_requests WHERE status = ?`;
    const sql = guestTable
      ? `SELECT * FROM (${customerSelect} UNION ALL ${guestSelect}) requests ORDER BY createdAt ASC LIMIT ? OFFSET ?`
      : `${customerSelect} ORDER BY createdAt ASC LIMIT ? OFFSET ?`;
    const countSql = guestTable
      ? `SELECT (SELECT COUNT(*) FROM customer_delivery_requests WHERE status = ?) +
          (SELECT COUNT(*) FROM guest_delivery_requests WHERE status = ?) AS count`
      : 'SELECT COUNT(*) AS count FROM customer_delivery_requests WHERE status = ?';
    const count = await env.SHIPMENTS_DB.prepare(countSql)
      .bind(...(guestTable ? [status, status] : [status])).first();
    const result = await env.SHIPMENTS_DB.prepare(sql)
      .bind(...(guestTable ? [status, status, limit, offset] : [status, limit, offset])).all();
    const rows = result.results || [];
    return json(200, {ok: true, items: rows, total: Number(count?.count || 0), page: {limit, offset, hasMore: offset + rows.length < Number(count?.count || 0)}});
  } catch (caught) { return responseForError(caught, 'List customer requests'); }
}
