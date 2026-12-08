import {json, methodNotAllowed, responseForError} from '../../_lib/http.js';
import {listCeoActivity} from '../../_lib/ceo.js';

export async function onRequestGet({request, env}) { try { return json(200, {ok:true, activity:await listCeoActivity(env.SHIPMENTS_DB, new URL(request.url).searchParams)}); } catch (caught) { return responseForError(caught, 'Get C.E.O. activity'); } }
export function onRequest() { return methodNotAllowed('GET'); }
