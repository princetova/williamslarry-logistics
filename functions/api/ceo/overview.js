import {json, methodNotAllowed, responseForError} from '../../_lib/http.js';
import {getCeoOverview} from '../../_lib/ceo.js';

export async function onRequestGet({env,request}) { try { const url=new URL(request.url); return json(200, {ok:true, overview:await getCeoOverview(env.SHIPMENTS_DB,{from:url.searchParams.get('from'),to:url.searchParams.get('to')})}); } catch (caught) { return responseForError(caught, 'Get C.E.O. overview'); } }
export function onRequest() { return methodNotAllowed('GET'); }
