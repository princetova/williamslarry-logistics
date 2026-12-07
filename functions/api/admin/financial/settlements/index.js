import {json, methodNotAllowed, readJson, responseForError} from '../../../../_lib/http.js';
import {requirePermission} from '../../../../_lib/authorization.js';
import {listSettlements, prepareSettlement} from '../../../../_lib/finance.js';
import {requireShipmentsDatabase} from '../../../../_lib/shipments.js';
export async function onRequestGet({request,env,data}){try{requirePermission(data.staff,'finance.view');return json(200,{ok:true,...await listSettlements(requireShipmentsDatabase(env),new URL(request.url).searchParams)});}catch(caught){return responseForError(caught,'List settlements');}}
export async function onRequestPost({request,env,data}){try{return json(201,{ok:true,...await prepareSettlement(requireShipmentsDatabase(env),await readJson(request,4_000),data.staff,request.headers.get('CF-Ray'))});}catch(caught){return responseForError(caught,'Prepare settlement');}}
export function onRequest(){return methodNotAllowed('GET, POST');}
