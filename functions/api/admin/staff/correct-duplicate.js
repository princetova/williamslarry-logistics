import {correctDuplicateStaffAccount} from '../../../_lib/staff.js';
import {json, methodNotAllowed, readJson, responseForError} from '../../../_lib/http.js';
import {requireShipmentsDatabase} from '../../../_lib/shipments.js';

export async function onRequestPost({request, env, data}) {
  try {
    const result = await correctDuplicateStaffAccount(
      requireShipmentsDatabase(env), await readJson(request), data.staff,
      {requestId: request.headers.get('CF-Ray')},
    );
    return json(200, {ok: true, ...result});
  } catch (caught) {
    return responseForError(caught, 'Correct duplicate staff account');
  }
}

export function onRequest() { return methodNotAllowed('POST'); }
