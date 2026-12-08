import {json, methodNotAllowed, responseForError} from '../../../_lib/http.js';
import {requirePermission} from '../../../_lib/authorization.js';
import {getFinancialOverview} from '../../../_lib/finance.js';
import {requireShipmentsDatabase} from '../../../_lib/shipments.js';
export async function onRequestGet({request,env,data}) { try { requirePermission(data.staff,'finance.view'); const url=new URL(request.url); return json(200,{ok:true,overview:await getFinancialOverview(requireShipmentsDatabase(env),{from:url.searchParams.get('from'),to:url.searchParams.get('to')})}); } catch(caught){return responseForError(caught,'Get financial overview');} }
export function onRequest(){return methodNotAllowed('GET');}
