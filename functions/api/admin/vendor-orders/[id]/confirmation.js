import {requirePermission} from '../../../../_lib/authorization.js';
import {json, methodNotAllowed, readJson, responseForError} from '../../../../_lib/http.js';
import {prepareCustomerConfirmation} from '../../../../_lib/vendor-orders.js';
export async function onRequestPost({request,env,params,data}) { try { requirePermission(data.staff,'shipments.status.all'); const result=await prepareCustomerConfirmation(env.SHIPMENTS_DB,params.id,await readJson(request,3_000),data.staff,new URL(request.url).origin); return json(200,{ok:true,order:result.order,confirmation:{channel:'whatsapp_click_to_chat',sent:false,manualSendRequired:true,message:result.confirmation.text,confirmationUrl:result.confirmation.link,whatsappUrl:result.confirmation.whatsappUrl}}); } catch(caught){return responseForError(caught,'Prepare vendor confirmation');} }
export function onRequest(){return methodNotAllowed('POST');}
