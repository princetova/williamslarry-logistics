import {requirePermission} from '../../../_lib/authorization.js';
import {json, responseForError} from '../../../_lib/http.js';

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
    const result = await env.SHIPMENTS_DB.prepare(`SELECT id, request_reference AS requestReference, enquiry_reference AS enquiryReference,
      status, sender_name AS senderName, sender_email AS senderEmail, sender_phone AS senderPhone, receiver_name AS receiverName,
      receiver_email AS receiverEmail, receiver_phone AS receiverPhone, pickup_address AS pickupAddress,
      destination_address AS destinationAddress, service, items, notes, version, created_at AS createdAt,
      updated_at AS updatedAt, shipment_id AS shipmentId FROM customer_delivery_requests
      WHERE status = ? ORDER BY created_at ASC LIMIT ? OFFSET ?`).bind(status, limit, offset).all();
    const rows = result.results || [];
    return json(200, {ok: true, items: rows, page: {limit, offset, hasMore: rows.length === limit}});
  } catch (caught) { return responseForError(caught, 'List customer requests'); }
}
