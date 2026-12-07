import {json, methodNotAllowed, readJson, responseForError} from '../../../_lib/http.js';
import {createVendorOrder, listVendorOrders} from '../../../_lib/vendor-orders.js';
export async function onRequestGet({request,env,data}) { try { return json(200,{ok:true,...await listVendorOrders(env.SHIPMENTS_DB,data.vendor.vendorId,new URL(request.url).searchParams)}); } catch(caught){return responseForError(caught,'List vendor orders');} }
export async function onRequestPost({request,env,data}) { try { const result=await createVendorOrder(env.SHIPMENTS_DB,data.vendor,await readJson(request,20_000)); return json(result.created?201:200,{ok:true,created:result.created,order:result.order}); } catch(caught){return responseForError(caught,'Create vendor order');} }
export function onRequest(){return methodNotAllowed('GET, POST');}
