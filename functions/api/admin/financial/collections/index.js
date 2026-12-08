import {json, methodNotAllowed, responseForError} from '../../../../_lib/http.js';
import {requirePermission} from '../../../../_lib/authorization.js';
import {listCollections} from '../../../../_lib/finance.js';
import {requireShipmentsDatabase} from '../../../../_lib/shipments.js';
export async function onRequestGet({request,env,data}){try{requirePermission(data.staff,'finance.view');return json(200,{ok:true,...await listCollections(requireShipmentsDatabase(env),new URL(request.url).searchParams)});}catch(caught){return responseForError(caught,'List collections');}}
export function onRequest(){return methodNotAllowed('GET');}
