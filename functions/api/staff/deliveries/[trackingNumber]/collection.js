import {json, methodNotAllowed, readJson, responseForError} from '../../../../_lib/http.js';
import {requireShipmentsDatabase} from '../../../../_lib/shipments.js';
import {recordCollection, requireFinancialOperationsEnabled} from '../../../../_lib/finance.js';

export async function onRequestPost({request, env, params, data}) {
  try {
    requireFinancialOperationsEnabled(env);
    const db = requireShipmentsDatabase(env);
    const tracking = String(params.trackingNumber || '').trim().toUpperCase();
    const row = await db.prepare(`SELECT o.id,o.shipment_id,s.assigned_staff_id FROM shipments s JOIN vendor_orders o ON o.shipment_id=s.id WHERE s.tracking_number=?`).bind(tracking).first();
    if (!row) return json(404, {ok:false, message:'Assigned delivery not found.'});
    const body = await readJson(request, 8_000);
    return json(201, {ok:true, ...(await recordCollection(db, {...body, vendorOrderId: row.id}, data.staff, request.headers.get('CF-Ray')))});
  } catch (caught) { return responseForError(caught, 'Record rider collection'); }
}
export function onRequest() { return methodNotAllowed('POST'); }
