import {requirePermission, requireRole} from '../../../_lib/authorization.js';
import {json, methodNotAllowed, readJson, responseForError} from '../../../_lib/http.js';

function field(value, name, max) { const result=String(value ?? '').trim(); if(!result || result.length>max) throw new Error(`${name} is required and must be within ${max} characters.`); return result; }

export async function onRequestGet({request, env, data}) {
  try {
    requirePermission(data.staff, 'shipments.read.all'); const params=new URL(request.url).searchParams; const limit=Math.min(50,Math.max(1,Number(params.get('limit')||20))); const offset=Math.max(0,Number(params.get('offset')||0)); const status=String(params.get('status')||'').trim();
    const where=status?' WHERE status = ?':''; const binds=status?[status]:[]; const rows=await env.SHIPMENTS_DB.prepare(`SELECT id,business_name AS businessName,contact_person AS contactPerson,email,phone,whatsapp,status,version,created_at AS createdAt,updated_at AS updatedAt FROM vendor_accounts${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).bind(...binds,limit,offset).all(); const count=await env.SHIPMENTS_DB.prepare(`SELECT COUNT(*) AS count FROM vendor_accounts${where}`).bind(...binds).first(); return json(200,{ok:true,items:rows.results||[],total:Number(count?.count||0),page:{limit,offset,hasMore:offset+(rows.results||[]).length<Number(count?.count||0)}});
  } catch(caught){return responseForError(caught,'List vendors');}
}

export async function onRequestPost({request,env,data}) {
  try {
    requireRole(data.staff,['Owner']); const body=await readJson(request,8_000); const businessName=field(body.businessName,'Business name',160); const contactPerson=field(body.contactPerson,'Contact person',120); const email=field(body.email,'Email',254).toLowerCase(); const phone=field(body.phone,'Telephone',24); const whatsapp=String(body.whatsapp||'').trim().slice(0,24); const businessAddress=field(body.businessAddress,'Business address',300); const pickupAddress=field(body.pickupAddress,'Pickup address',300); if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid vendor email.'); const id=crypto.randomUUID(); const now=new Date().toISOString(); await env.SHIPMENTS_DB.batch([env.SHIPMENTS_DB.prepare(`INSERT INTO vendor_accounts(id,business_name,contact_person,email,phone,whatsapp,business_address,pickup_address,status,version,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,'Pending',1,?,?)`).bind(id,businessName,contactPerson,email,phone,whatsapp,businessAddress,pickupAddress,now,now),env.SHIPMENTS_DB.prepare(`INSERT INTO administrative_audit_records(id,actor_subject,actor_email,actor_staff_id,actor_role,action,resource_type,resource_id,request_id,details_json,created_at) VALUES(?,?,?,?,?,'vendor.created','vendor_account',?,?,?,?)`).bind(crypto.randomUUID(),data.staff.subject,data.staff.email,data.staff.id,data.staff.role,id,request.headers.get('CF-Ray'),JSON.stringify({businessName}),now)]); return json(201,{ok:true,vendor:{id,businessName,contactPerson,email,phone,whatsapp,businessAddress,pickupAddress,status:'Pending',version:1,createdAt:now,updatedAt:now}});
  } catch(caught){return responseForError(caught,'Create vendor');}
}
export function onRequest(){return methodNotAllowed('GET, POST');}
