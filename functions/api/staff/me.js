import {publicStaff} from '../../_lib/authorization.js';
import {json, methodNotAllowed} from '../../_lib/http.js';
import {hasStaffIdentification} from '../../_lib/staff-identification.js';

export function onRequestGet({request, env, data}) {
  if (!env) return json(200, {ok: true, identified: false, staff: publicStaff(data.staff)});
  return hasStaffIdentification(request, env, data.staff).then(identified => json(200, {ok: true, identified, staff: publicStaff(data.staff)}));
}

export function onRequest() {
  return methodNotAllowed('GET');
}
