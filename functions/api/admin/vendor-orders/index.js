import {requirePermission} from '../../../_lib/authorization.js';
import {json, methodNotAllowed, responseForError} from '../../../_lib/http.js';
import {listAdminVendorOrders} from '../../../_lib/vendor-orders.js';
export async function onRequestGet({request,env,data}) { try { requirePermission(data.staff,'shipments.read.all'); return json(200,{ok:true,...await listAdminVendorOrders(env.SHIPMENTS_DB,new URL(request.url).searchParams)}); } catch(caught){return responseForError(caught,'List vendor orders');} }
export function onRequest(){return methodNotAllowed('GET');}
