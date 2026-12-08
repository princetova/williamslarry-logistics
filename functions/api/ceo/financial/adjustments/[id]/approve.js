import {json, methodNotAllowed, readJson, responseForError} from '../../../../../_lib/http.js';
import {requireFinancialOperationsEnabled, approveAdjustment} from '../../../../../_lib/finance.js';
import {requireShipmentsDatabase} from '../../../../../_lib/shipments.js';

export async function onRequestPost({request, env, params, data}) {
  try {
    requireFinancialOperationsEnabled(env);
    const body = await readJson(request, 2_000);
    return json(200, {ok:true, ...(await approveAdjustment(requireShipmentsDatabase(env), params.id, body.expectedVersion, data.executive, request.headers.get('CF-Ray'))) });
  } catch (caught) { return responseForError(caught, 'Approve financial adjustment'); }
}

export function onRequest() { return methodNotAllowed('POST'); }
