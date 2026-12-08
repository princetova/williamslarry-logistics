import {json, methodNotAllowed, responseForError} from '../../../_lib/http.js';
import {getVendorOrder} from '../../../_lib/vendor-orders.js';
export async function onRequestGet({env,params,data}) { try { const order=await getVendorOrder(env.SHIPMENTS_DB,params.id,data.vendor.vendorId); if(!order) return json(404,{ok:false,message:'Order not found.'}); return json(200,{ok:true,order}); } catch(caught){return responseForError(caught,'Get vendor order');} }
export function onRequest(){return methodNotAllowed('GET');}
