import {json, methodNotAllowed, readJson, responseForError} from '../../../../../_lib/http.js';
import {recordSettlementTransfer} from '../../../../../_lib/finance.js';
import {requireShipmentsDatabase} from '../../../../../_lib/shipments.js';
export async function onRequestPost({request,env,params,data}){try{return json(200,{ok:true,...await recordSettlementTransfer(requireShipmentsDatabase(env),params.id,await readJson(request,3_000),data.staff,request.headers.get('CF-Ray'))});}catch(caught){return responseForError(caught,'Record settlement transfer');}}
export function onRequest(){return methodNotAllowed('POST');}
