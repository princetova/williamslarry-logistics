import {requireShipmentsDatabase} from '../../../../_lib/shipments.js';
import {json, readJson, responseForError} from '../../../../_lib/http.js';
import {listAdjustments, requestAdjustment} from '../../../../_lib/finance.js';
import {requirePermission} from '../../../../_lib/authorization.js';

export async function onRequestGet({request, env, data}) {
  try { requirePermission(data.staff, 'finance.view'); return json(200, {ok: true, ...(await listAdjustments(requireShipmentsDatabase(env), new URL(request.url).searchParams))}); }
  catch (caught) { return responseForError(caught, 'List financial adjustments'); }
}

export async function onRequestPost({request, env, data}) {
  try { return json(201, {ok: true, ...(await requestAdjustment(requireShipmentsDatabase(env), await readJson(request, 4_000), data.staff, request.headers.get('CF-Ray')))}); }
  catch (caught) { return responseForError(caught, 'Request financial adjustment'); }
}
