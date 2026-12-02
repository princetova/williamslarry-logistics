import {customerDashboard} from '../../_lib/customer.js';
import {json, responseForError} from '../../_lib/http.js';

export async function onRequestGet({data}) {
  try { return json(200, {ok: true, ...(await customerDashboard(data.customerDb, data.customer.id))}); }
  catch (caught) { return responseForError(caught, 'Customer dashboard'); }
}
