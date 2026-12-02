import {customerShipment} from '../../../_lib/customer.js';
import {json, responseForError} from '../../../_lib/http.js';

export async function onRequestGet({params, data}) {
  try { return json(200, {ok: true, shipment: await customerShipment(data.customerDb, data.customer.id, params.trackingNumber)}); }
  catch (caught) { return responseForError(caught, 'Customer shipment'); }
}
