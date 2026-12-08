import {json, methodNotAllowed, responseForError} from '../../_lib/http.js';
import {listCeoOperations} from '../../_lib/ceo.js';

export async function onRequestGet({request, env}) { try { return json(200, {ok:true, operations:await listCeoOperations(env.SHIPMENTS_DB, new URL(request.url).searchParams)}); } catch (caught) { return responseForError(caught, 'Get C.E.O. operations'); } }
export function onRequest() { return methodNotAllowed('GET'); }
