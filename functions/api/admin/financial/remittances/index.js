import {json, methodNotAllowed, readJson, responseForError} from '../../../../_lib/http.js';
import {requirePermission} from '../../../../_lib/authorization.js';
import {createRemittance, listRemittances} from '../../../../_lib/finance.js';
import {requireShipmentsDatabase} from '../../../../_lib/shipments.js';
export async function onRequestGet({request,env,data}){try{requirePermission(data.staff,'finance.view');return json(200,{ok:true,...await listRemittances(requireShipmentsDatabase(env),new URL(request.url).searchParams)});}catch(caught){return responseForError(caught,'List remittances');}}
export async function onRequestPost({request,env,data}){try{return json(201,{ok:true,...await createRemittance(requireShipmentsDatabase(env),await readJson(request,4_000),data.staff,request.headers.get('CF-Ray'))});}catch(caught){return responseForError(caught,'Create remittance');}}
export function onRequest(){return methodNotAllowed('GET, POST');}
