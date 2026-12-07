import {requirePermission} from '../../../../_lib/authorization.js';
import {json, methodNotAllowed, readJson, responseForError} from '../../../../_lib/http.js';
import {approveVendorDispatch} from '../../../../_lib/vendor-orders.js';
export async function onRequestPost({request,env,params,data}) { try { requirePermission(data.staff,'shipments.create'); const body=await readJson(request,2_000); return json(200,{ok:true,order:await approveVendorDispatch(env.SHIPMENTS_DB,params.id,body.expectedVersion,data.staff)}); } catch(caught){return responseForError(caught,'Approve vendor dispatch');} }
export function onRequest(){return methodNotAllowed('POST');}
