import {json, responseForError} from '../../../../_lib/http.js';

export async function onRequestPost({data, params}) {
  try {
    const now = new Date().toISOString();
    const result = await data.customerDb.prepare('UPDATE customer_notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND user_id = ?').bind(now, params.id, data.customer.id).run();
    return Number(result.meta?.changes) === 1 ? json(200, {ok: true}) : json(404, {ok: false, message: 'Notification not found.'});
  } catch (caught) { return responseForError(caught, 'Read customer notification'); }
}
