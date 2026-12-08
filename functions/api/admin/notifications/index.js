import {json, methodNotAllowed, responseForError} from '../../../_lib/http.js';
import {listOperationalNotifications} from '../../../_lib/operational-notifications.js';
export async function onRequestGet({env, data, request}) { try { const u = new URL(request.url); return json(200, {ok:true, ...(await listOperationalNotifications(env.SHIPMENTS_DB, {kind:'admin', id:data.staff.id, role:data.staff.role}, {page:u.searchParams.get('page'), limit:u.searchParams.get('limit')}))}); } catch (caught) { return responseForError(caught, 'List notifications'); } }
export function onRequest() { return methodNotAllowed('GET'); }
