import {archiveStaffAccount} from '../../../../_lib/staff.js';
import {json, methodNotAllowed, readJson, responseForError} from '../../../../_lib/http.js';
import {requireShipmentsDatabase} from '../../../../_lib/shipments.js';

export async function onRequestPost({request, env, params, data}) {
  try {
    const account = await archiveStaffAccount(
      requireShipmentsDatabase(env), params.staffId, await readJson(request), data.staff,
      {requestId: request.headers.get('CF-Ray')},
    );
    return json(200, {ok: true, staff: account});
  } catch (caught) {
    return responseForError(caught, 'Archive staff account');
  }
}

export function onRequest() { return methodNotAllowed('POST'); }
