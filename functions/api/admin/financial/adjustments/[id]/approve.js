import {requireShipmentsDatabase} from '../../../../../_lib/shipments.js';
import {json, readJson, responseForError} from '../../../../../_lib/http.js';
import {approveAdjustment} from '../../../../../_lib/finance.js';

export async function onRequestPost({request, env, params, data}) {
  try { const body = await readJson(request, 2_000); return json(200, {ok: true, ...(await approveAdjustment(requireShipmentsDatabase(env), params.id, body.expectedVersion, data.staff, request.headers.get('CF-Ray')))}); }
  catch (caught) { return responseForError(caught, 'Approve financial adjustment'); }
}
