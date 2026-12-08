import {requireShipmentsDatabase} from '../../../../../_lib/shipments.js';
import {json, readJson, responseForError} from '../../../../../_lib/http.js';
import {applyAdjustment} from '../../../../../_lib/finance.js';

export async function onRequestPost({request, env, params, data}) {
  try { const body = await readJson(request, 2_000); return json(200, {ok: true, ...(await applyAdjustment(requireShipmentsDatabase(env), params.id, body.expectedVersion, data.staff, request.headers.get('CF-Ray')))}); }
  catch (caught) { return responseForError(caught, 'Apply financial adjustment'); }
}
