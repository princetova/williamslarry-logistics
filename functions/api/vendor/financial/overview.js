import {json, methodNotAllowed, responseForError} from '../../../_lib/http.js';
import {getFinancialOverview} from '../../../_lib/finance.js';
export async function onRequestGet({env,data}){try{return json(200,{ok:true,overview:await getFinancialOverview(env.SHIPMENTS_DB,{vendorId:data.vendor.vendorId})});}catch(caught){return responseForError(caught,'Get vendor financial overview');}}
export function onRequest(){return methodNotAllowed('GET');}
