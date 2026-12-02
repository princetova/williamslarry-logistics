import {parsePage} from '../../../_lib/customer.js';
import {json, responseForError} from '../../../_lib/http.js';

export async function onRequestGet({request, data}) {
  try {
    const {limit, offset} = parsePage(request.url);
    const result = await data.customerDb.prepare(`SELECT id, notification_type AS type, shipment_id AS shipmentId, request_id AS requestId,
      title, public_message AS message, created_at AS createdAt, read_at AS readAt FROM customer_notifications
      WHERE user_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?`).bind(data.customer.id, limit, offset).all();
    return json(200, {ok: true, items: result.results || [], page: {limit, offset, hasMore: (result.results || []).length === limit}});
  } catch (caught) { return responseForError(caught, 'Customer notifications'); }
}
