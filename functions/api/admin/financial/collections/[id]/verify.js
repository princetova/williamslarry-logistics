import {json, methodNotAllowed, readJson, responseForError} from '../../../../../_lib/http.js';
import {verifyCollection} from '../../../../../_lib/finance.js';
import {requireShipmentsDatabase} from '../../../../../_lib/shipments.js';
export async function onRequestPost({request,env,params,data}){try{const body=await readJson(request,2_000);return json(200,{ok:true,...await verifyCollection(requireShipmentsDatabase(env),params.id,body.expectedVersion,data.staff,request.headers.get('CF-Ray'))});}catch(caught){return responseForError(caught,'Verify collection');}}
export function onRequest(){return methodNotAllowed('POST');}
