import {customerShipments, parsePage} from '../../../_lib/customer.js';
import {json, responseForError} from '../../../_lib/http.js';

export async function onRequestGet({request, data}) {
  try { return json(200, {ok: true, ...(await customerShipments(data.customerDb, data.customer.id, parsePage(request.url)))}); }
  catch (caught) { return responseForError(caught, 'Customer shipments'); }
}
