import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {LocalD1, FakeKV} from './helpers/local-d1.js';
import {createShipment} from '../functions/_lib/shipments.js';
import {onRequestPost as registerShipment} from '../functions/api/admin/shipments/index.js';
import {customerDashboard, customerShipment, customerShipments} from '../functions/_lib/customer.js';
import {onRequestPost as claimShipment} from '../functions/api/customer/shipments/claim.js';
import {onRequestPost as submitCustomerRequest} from '../functions/api/customer/requests/index.js';
import {onRequestPost as reviewRequest} from '../functions/api/admin/customer-requests/[id]/status.js';
import {onRequestPost as convertRequest} from '../functions/api/admin/customer-requests/[id]/convert.js';
import {onRequest as customerMiddleware} from '../functions/api/customer/_middleware.js';
import {onRequestPost as createAddress} from '../functions/api/customer/addresses/index.js';
import {onRequestPatch as updateAddress} from '../functions/api/customer/addresses/[id].js';

const here = dirname(fileURLToPath(import.meta.url));
const migrations = [1,2,3,4,5].map(number => resolve(here, `../migrations/000${number}_${['create_shipment_tracking','add_staff_authorization','add_dispatch_workflow','add_admin_portal_monitoring','customer_auth_portal'][number-1]}.sql`));
const owner = {id:'owner-synthetic',subject:'owner-subject',email:'owner@example.test',displayName:'Synthetic Owner',role:'Owner',active:true,version:1};
const customer = {id:'customer-a',name:'Customer A',email:'customer-a@example.test',emailVerified:true};
const shipmentInput = {senderName:'Customer A',senderEmail:customer.email,senderPhone:'+2347000000001',receiverName:'Receiver B',receiverEmail:'receiver-b@example.test',receiverPhone:'+2347000000002',originAddress:'Private pickup address',originPublic:'Owerri, Imo State',destinationAddress:'Private dropoff address',destinationPublic:'Port Harcourt, Rivers State',itemDescription:'Private item description',publicItemSummary:'Sealed parcel',estimatedDeliveryDate:'2026-12-20',internalNotes:'Private dispatch notes',publicNote:'Registered'};
function seedAccount(db,user=customer){db.database.prepare(`INSERT INTO user(id,name,email,emailVerified,customerType,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?)`).run(user.id,user.name,user.email,user.emailVerified?1:0,'individual',Date.now(),Date.now());}
function seedOwner(db){db.database.prepare(`INSERT INTO staff_accounts(id,access_subject,email,display_name,role,active,version,created_at,updated_at,created_by_subject) VALUES(?,?,?,?,?,1,1,?,?,?)`).run(owner.id,owner.subject,owner.email,owner.displayName,owner.role,new Date().toISOString(),new Date().toISOString(),owner.subject);}

test('customer shipment list and detail require an explicit user link and omit private fields', async () => {
  const db = new LocalD1(migrations); seedAccount(db);
  const shipment = await createShipment(db,shipmentInput,owner);
  const visible = await customerShipment(db,customer.id,shipment.trackingNumber);
  assert.equal(visible.trackingNumber,shipment.trackingNumber);
  assert.equal(JSON.stringify(visible).includes('Private pickup address'),false);
  assert.equal(JSON.stringify(visible).includes('Private dispatch notes'),false);
  assert.equal(JSON.stringify(visible).includes('customer-a@example.test'),false);
  await assert.rejects(customerShipment(db,'customer-b',shipment.trackingNumber),error=>error.status===404);
  assert.equal((await customerShipments(db,'customer-b',{limit:20,offset:0})).items.length,0);
  const summary=await customerDashboard(db,'customer-b'); assert.equal(summary.statistics.activeDeliveries,0);
  db.close();
});

test('verified sender or receiver email may link a shipment; tracking number alone reveals no match', async () => {
  const db=new LocalD1(migrations);seedAccount(db);
  const shipment=await createShipment(db,shipmentInput,owner);
  const noMatch={id:'customer-c',name:'Customer C',email:'customer-c@example.test',emailVerified:true};seedAccount(db,noMatch);
  const call=async (user,tracking)=>claimShipment({request:new Request('https://williamslarrylogistics.com/api/customer/shipments/claim',{method:'POST',headers:{'content-type':'application/json',origin:'https://williamslarrylogistics.com'},body:JSON.stringify({trackingNumber:tracking})}),data:{customer:user,customerDb:db}});
  const linked=await call(customer,shipment.trackingNumber);const noLink=await call(noMatch,shipment.trackingNumber);
  assert.equal(linked.status,202);assert.deepEqual(await linked.json(),await noLink.json());
  assert.equal(db.rows('SELECT relationship FROM customer_shipment_links WHERE user_id=?',customer.id).length,1);
  assert.equal(db.rows('SELECT count(*) AS n FROM customer_shipment_links WHERE user_id=?',noMatch.id)[0].n,0);
  assert.equal(db.rows('SELECT count(*) AS n FROM customer_audit_records WHERE user_id=?',customer.id)[0].n,1);
  db.close();
});

test('customer shipment claims are idempotent and send one association email only after a new verified link', async () => {
  const db=new LocalD1(migrations);seedOwner(db);
  const shipment=await createShipment(db,shipmentInput,owner);
  seedAccount(db);
  const emails=[];const originalFetch=globalThis.fetch;
  globalThis.fetch=async(url,options)=>{emails.push(JSON.parse(options.body));return new Response(JSON.stringify({id:`local-${emails.length}`}),{status:200,headers:{'content-type':'application/json'}});};
  const scheduled=[];const env={SHIPMENTS_DB:db,CUSTOMER_PORTAL_ENABLED:'true',CUSTOMER_AUTH_BASE_URL:'https://williamslarrylogistics.com',CUSTOMER_ALLOWED_HOSTS:'williamslarrylogistics.com',CUSTOMER_AUTH_SECRET:'synthetic-customer-auth-secret-at-least-32-chars',RESEND_API_KEY:'re_synthetic',EMAIL_FROM:'WilliamsLarry <enquiries@notify.williamslarrylogistics.com>',EMAIL_ENABLED:'true'};
  const call=()=>claimShipment({request:new Request('https://williamslarrylogistics.com/api/customer/shipments/claim',{method:'POST',headers:{'content-type':'application/json',origin:'https://williamslarrylogistics.com'},body:JSON.stringify({trackingNumber:shipment.trackingNumber})}),env,data:{customer,customerDb:db},waitUntil:promise=>scheduled.push(promise)});
  try{
    const first=await call();const second=await call();await Promise.all(scheduled);
    assert.equal(first.status,202);assert.deepEqual(await first.json(),await second.json());
    assert.equal(db.rows('SELECT count(*) AS n FROM customer_shipment_links WHERE user_id=? AND shipment_id=?',customer.id,shipment.id)[0].n,1);
    assert.equal(db.rows("SELECT count(*) AS n FROM customer_audit_records WHERE user_id=? AND action='customer.shipment_linked' AND resource_id=?",customer.id,shipment.id)[0].n,1);
    assert.equal(emails.length,1);assert.deepEqual(emails[0].to,[customer.email]);assert.match(emails[0].subject,/linked/i);assert.match(emails[0].html,/#007bff/i);
  }finally{globalThis.fetch=originalFetch;db.close();}
});

test('migration 0005 preserves representative shipment and audit data from migrations 0001–0004', async()=>{
  const db=new LocalD1(migrations.slice(0,4));seedOwner(db);
  const now=new Date().toISOString();const shipmentId='synthetic-existing-shipment';
  db.database.prepare(`INSERT INTO shipments(id,tracking_number,sender_name,sender_phone,receiver_name,receiver_phone,origin_address,origin_public,destination_address,destination_public,item_description,public_item_summary,current_status,estimated_delivery_date,internal_notes,version,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(shipmentId,'WLL-0123456789ABCDEF','Legacy Sender','+2347000000001','Legacy Receiver','+2347000000002','Private origin','Owerri','Private destination','Lagos','Existing item','Parcel','In transit','2026-12-20','Private operations note',2,now,now);
  db.database.prepare(`INSERT INTO shipment_status_history(id,shipment_id,status,public_location,public_note,internal_note,occurred_at,created_at,created_by_subject,created_by_email) VALUES(?,?,?,?,?,?,?,?,?,?)`)
    .run('synthetic-existing-history',shipmentId,'In transit','Owerri','Departed','Do not expose',now,now,owner.subject,owner.email);
  db.database.prepare(`INSERT INTO administrative_audit_records(id,actor_subject,actor_email,action,resource_type,resource_id,created_at) VALUES(?,?,?,?,?,?,?)`)
    .run('synthetic-existing-audit',owner.subject,owner.email,'shipment.status_updated','shipment',shipmentId,now);
  const originalRows=db.rows('SELECT tracking_number,current_status,created_at FROM shipments');
  const migration=await readFile(resolve(here,'../migrations/0005_customer_auth_portal.sql'),'utf8');
  db.database.exec(migration);
  assert.deepEqual(db.rows('SELECT tracking_number,current_status,created_at FROM shipments'),originalRows);
  assert.equal(db.rows('SELECT sender_email,receiver_email FROM shipments WHERE id=?',shipmentId)[0].sender_email,'');
  assert.equal(db.rows('SELECT count(*) AS n FROM shipment_status_history WHERE shipment_id=?',shipmentId)[0].n,1);
  assert.equal(db.rows('SELECT count(*) AS n FROM administrative_audit_records WHERE resource_id=?',shipmentId)[0].n,1);
  assert.equal(db.rows('SELECT count(*) AS n FROM staff_accounts WHERE role=\'Owner\' AND active=1')[0].n,1);
  db.close();
});

test('delivery request requires accepted email notification, stays pending company review, then converts atomically', async () => {
  const db=new LocalD1(migrations);seedAccount(db);seedOwner(db);
  const kv=new FakeKV();
  const input={sender:customer.name,sender_email:customer.email,sender_phone:'+2347000000001',pickup:'Private pickup address',receiver:'Receiver B',receiver_email:'receiver-b@example.test',receiver_phone:'+2347000000002',destination:'Private destination address',items:'One wrapped item',service:'Economy Delivery',notes:'Keep dry',idempotencyKey:'request-key-00000001'};
  const messages=[];const originalFetch=globalThis.fetch;globalThis.fetch=async(_url,options)=>{messages.push(JSON.parse(options.body));return new Response(JSON.stringify({id:`email-test-${messages.length}`}),{status:200,headers:{'content-type':'application/json'}});};
  const env={SHIPMENTS_DB:db,ENQUIRY_KV:kv,RESEND_API_KEY:'re_synthetic',EMAIL_FROM:'Enquiries <enquiries@notify.williamslarrylogistics.com>',EMAIL_TO:'info@example.test',EMAIL_ENABLED:'true',CUSTOMER_PORTAL_ENABLED:'true',CUSTOMER_AUTH_BASE_URL:'https://williamslarrylogistics.com',CUSTOMER_ALLOWED_HOSTS:'williamslarrylogistics.com',CUSTOMER_AUTH_SECRET:'synthetic-customer-auth-secret-at-least-32-chars'};
  try{
    const request=await submitCustomerRequest({request:new Request('https://williamslarrylogistics.com/api/customer/requests',{method:'POST',headers:{'content-type':'application/json',origin:'https://williamslarrylogistics.com'},body:JSON.stringify(input)}),env,data:{customer,customerDb:db}});
    const payload=await request.json();assert.equal(request.status,201);assert.equal(payload.channels.email,'accepted');assert.equal(payload.channels.customerAcknowledgement,'accepted');assert.equal(messages.length,2);assert.deepEqual(messages[1].to,[customer.email]);assert.match(messages[1].subject,/request/i);assert.equal(payload.request.status,'Submitted');
    assert.equal(db.rows('SELECT count(*) AS n FROM shipments')[0].n,0);
    assert.equal(db.rows("SELECT count(*) AS n FROM customer_notifications WHERE notification_type='delivery_request'")[0].n,1);
    const reviewed=await reviewRequest({request:new Request('https://williamslarrylogistics.com/api/admin/customer-requests/id/status',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({status:'Accepted',expectedVersion:2})}),env:{SHIPMENTS_DB:db},params:{id:payload.request.id},data:{staff:owner}});
    assert.equal(reviewed.status,200);assert.equal(db.rows("SELECT count(*) AS n FROM customer_delivery_requests WHERE status='Accepted'")[0].n,1);
    const conversion=await convertRequest({request:new Request('https://williamslarrylogistics.com/api/admin/customer-requests/id/convert',{method:'POST',headers:{'content-type':'application/json','CF-Ray':'synthetic-ray'},body:JSON.stringify({expectedVersion:3,originPublic:'Owerri',destinationPublic:'Port Harcourt',publicItemSummary:'Parcel',estimatedDeliveryDate:'2026-12-20'})}),env,params:{id:payload.request.id},data:{staff:owner}});
    const converted=await conversion.json();assert.equal(conversion.status,201);assert.match(converted.shipment.trackingNumber,/^WLL-/);
    assert.equal(db.rows('SELECT count(*) AS n FROM shipments')[0].n,1);
    assert.equal(db.rows('SELECT count(*) AS n FROM shipment_status_history')[0].n,1);
    assert.equal(db.rows("SELECT count(*) AS n FROM customer_shipment_links WHERE relationship='requester'")[0].n,1);
    assert.equal(db.rows("SELECT count(*) AS n FROM administrative_audit_records WHERE action='customer.delivery_request_converted'")[0].n,1);
    const transitions=db.rows('SELECT from_status,to_status FROM customer_delivery_request_history WHERE request_id=? ORDER BY rowid',payload.request.id);
    assert.deepEqual(transitions.map(item=>[item.from_status,item.to_status]),[[null,'Notification pending'],['Notification pending','Submitted'],['Submitted','Accepted'],['Accepted','Converted']]);
    assert.equal(db.rows("SELECT count(*) AS n FROM customer_audit_records WHERE resource_id=? AND action='customer.delivery_request_created'",payload.request.id)[0].n,1);
    assert.equal(messages.length,3);assert.deepEqual(messages[2].to,[customer.email]);assert.match(messages[2].subject,/shipment/i);
  }finally{globalThis.fetch=originalFetch;db.close();}
});

test('customer API middleware fails closed when D1 or configured auth is unavailable', async()=>{
  let called=false;
  const response=await customerMiddleware({request:new Request('https://williamslarrylogistics.com/api/customer/me'),env:{},data:{},next:async()=>{called=true;return new Response('unexpected');}});
  assert.equal(response.status,503);assert.equal(called,false);
});

test('customer delivery requests reuse existing service and contact validation before persistence', async()=>{
  const db=new LocalD1(migrations);seedAccount(db);const kv=new FakeKV();
  const originalFetch=globalThis.fetch;let providerCalls=0;globalThis.fetch=async()=>{providerCalls+=1;return new Response('{}',{status:200});};
  try {
    const input={sender:customer.name,sender_email:customer.email,sender_phone:'not-a-phone',pickup:'Pickup',receiver:'Receiver',receiver_phone:'+2347000000002',destination:'Destination',items:'Parcel',service:'Invented service',idempotencyKey:'request-key-00000002'};
    const response=await submitCustomerRequest({request:new Request('https://williamslarrylogistics.com/api/customer/requests',{method:'POST',headers:{'content-type':'application/json',origin:'https://williamslarrylogistics.com'},body:JSON.stringify(input)}),env:{ENQUIRY_KV:kv,RESEND_API_KEY:'re_synthetic',EMAIL_FROM:'Enquiries <enquiries@notify.williamslarrylogistics.com>',EMAIL_TO:'info@example.test',EMAIL_ENABLED:'true'},data:{customer,customerDb:db}});
    assert.equal(response.status,422);
    assert.equal(db.rows('SELECT COUNT(*) AS n FROM customer_delivery_requests')[0].n,0);
    assert.equal(providerCalls,0);
  } finally {globalThis.fetch=originalFetch;db.close();}
});

test('stale customer address updates cannot clear another address default', async()=>{
  const db=new LocalD1(migrations);seedAccount(db);
  const add=async(label,isDefault)=>createAddress({request:new Request('https://williamslarrylogistics.com/api/customer/addresses',{method:'POST',headers:{'content-type':'application/json',origin:'https://williamslarrylogistics.com'},body:JSON.stringify({label,contactName:customer.name,phone:'+2347000000001',addressLine:`${label} private address`,city:'Owerri',region:'Imo',postalCode:'',country:'Nigeria',isDefault})}),data:{customer,customerDb:db}});
  const first=await add('Home',true);const firstId=(await first.json()).id;
  const second=await add('Office',false);const secondId=(await second.json()).id;
  const patch=body=>updateAddress({request:new Request('https://williamslarrylogistics.com/api/customer/addresses/id',{method:'PATCH',headers:{'content-type':'application/json',origin:'https://williamslarrylogistics.com'},body:JSON.stringify(body)}),data:{customer,customerDb:db},params:{id:secondId}});
  const updated=await patch({label:'Office',contactName:customer.name,phone:'+2347000000001',addressLine:'Office private address',city:'Owerri',region:'Imo',postalCode:'',country:'Nigeria',isDefault:false,version:1});
  assert.equal(updated.status,200);
  const stale=await patch({label:'Office stale',contactName:customer.name,phone:'+2347000000001',addressLine:'Office private address',city:'Owerri',region:'Imo',postalCode:'',country:'Nigeria',isDefault:true,version:1});
  assert.equal(stale.status,409);
  assert.equal(db.rows('SELECT is_default FROM customer_addresses WHERE id=?',firstId)[0].is_default,1);
  assert.equal(db.rows('SELECT is_default FROM customer_addresses WHERE id=?',secondId)[0].is_default,0);
  db.close();
});

test('customer login and portal are included in protected Pages routing and use the existing WhatsApp helper after accepted email',async()=>{
  const routes=JSON.parse(await readFile(new URL('../public/_routes.json',import.meta.url),'utf8'));
  assert(routes.include.includes('/customer/*'));
  const portal=await readFile(new URL('../public/customer/portal.js',import.meta.url),'utf8');
  assert.match(portal,/result\.channels\?\.email!=='accepted'/);
  assert.match(portal,/WLLWhatsAppFollowup\?\.onEmailAccepted/);
  assert.match(portal,/api\('\/requests'\)/);
});

test('customer sign-out sends a valid JSON body and redirects only after the server confirms logout', async()=>{
  const portal=await readFile(new URL('../public/customer/portal.js',import.meta.url),'utf8');
  const signOut=portal.slice(portal.indexOf("$('#signout-button').addEventListener"),portal.indexOf('async function me()'));
  assert.match(signOut,/body:\s*JSON\.stringify\(\{\}\)/);
  assert.match(signOut,/if \(!response\.ok\) throw/);
  assert.match(signOut,/location\.assign\('\/customer\/login\/'\)/);
  assert.match(signOut,/We could not confirm sign-out/);
});
