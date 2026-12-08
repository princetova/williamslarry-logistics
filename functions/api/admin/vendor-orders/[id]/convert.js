import {requirePermission} from '../../../../_lib/authorization.js';
import {json, methodNotAllowed, readJson, responseForError} from '../../../../_lib/http.js';
import {convertVendorOrder} from '../../../../_lib/vendor-orders.js';
export async function onRequestPost({request,env,params,data}) { try { requirePermission(data.staff,'shipments.create'); const body=await readJson(request,3_000); const result=await convertVendorOrder(env.SHIPMENTS_DB,params.id,body.expectedVersion,body,data.staff,request.headers.get('CF-Ray')); return json(201,{ok:true,trackingNumber:result.trackingNumber,order:result.order}); } catch(caught){return responseForError(caught,'Convert vendor order');} }
export function onRequest(){return methodNotAllowed('POST');}
