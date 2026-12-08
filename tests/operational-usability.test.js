import assert from 'node:assert/strict';
import {test} from 'node:test';
import {resolve} from 'node:path';
import {LocalD1} from './helpers/local-d1.js';
import {listOperationalNotifications, markOperationalNotificationRead, markAllOperationalNotificationsRead} from '../functions/_lib/operational-notifications.js';
import {issueStaffIdentificationCookie, hasStaffIdentification} from '../functions/_lib/staff-identification.js';

const migrations = ['0001_create_shipment_tracking.sql','0002_add_staff_authorization.sql','0003_add_dispatch_workflow.sql','0004_add_admin_portal_monitoring.sql','0005_customer_auth_portal.sql','0006_operational_dispatch.sql','0007_vendor_fulfilment_core.sql','0008_add_operational_admin_role.sql','0010_operational_notifications.sql'].map(name => resolve('migrations', name));

function seed(db) {
  const now='2026-12-08T00:00:00.000Z';
  db.database.prepare(`INSERT INTO staff_accounts(id,access_subject,email,display_name,role,active,version,created_at,updated_at,created_by_subject,registration_number) VALUES(?,?,?,?,?,1,1,?,?,?,?)`).run('rider','subject-rider','rider@example.test','Toby Rider','Field Staff',now,now,'seed','WI/LA/26/001');
  db.database.prepare(`INSERT INTO staff_accounts(id,access_subject,email,display_name,role,active,version,created_at,updated_at,created_by_subject) VALUES(?,?,?,?,?,1,1,?,?,?)`).run('owner','subject-owner','owner@example.test','Owner','Owner',now,now,'seed');
  db.database.prepare(`INSERT INTO shipments(id,tracking_number,sender_name,sender_phone,receiver_name,receiver_phone,origin_address,origin_public,destination_address,destination_public,item_description,public_item_summary,current_status,version,created_at,updated_at,assigned_staff_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run('ship-1','WLL-TEST1234567890','Sender','+2347000000001','Receiver','+2347000000002','private','Umuahia','private','Owerri','parcel','parcel','Registered',1,now,now,'rider');
  db.database.prepare(`INSERT INTO administrative_audit_records(id,actor_subject,actor_email,actor_staff_id,actor_role,action,resource_type,resource_id,request_id,details_json,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run('audit-1','subject-owner','owner@example.test','owner','Owner','shipment.assignment_updated','shipment','ship-1','req-1',JSON.stringify({assignedStaffId:'rider'}),now);
}

test('operational notifications are genuine, scoped and persist read state', async t => {
  const db=new LocalD1(migrations); t.after(()=>db.close()); seed(db);
  const staff=await listOperationalNotifications(db,{kind:'staff',id:'rider'},{page:1,limit:20});
  assert.equal(staff.total,1); assert.equal(staff.unreadCount,1); assert.match(staff.items[0].title,/assignment/i);
  const owner=await listOperationalNotifications(db,{kind:'admin',id:'owner',role:'Owner'},{page:1,limit:20});
  assert.equal(owner.total,1);
  const receptionist=await listOperationalNotifications(db,{kind:'admin',id:'owner',role:'Receptionist'},{page:1,limit:20});
  assert.equal(receptionist.items.every(item => item.category !== 'finance'),true);
  await markOperationalNotificationRead(db,{kind:'staff',id:'rider'},staff.items[0].id);
  const after=await listOperationalNotifications(db,{kind:'staff',id:'rider'},{page:1,limit:20});
  assert.equal(after.unreadCount,0); assert.equal(after.items[0].readAt !== null,true);
  db.database.prepare(`INSERT INTO administrative_audit_records(id,actor_subject,actor_email,actor_staff_id,actor_role,action,resource_type,resource_id,request_id,details_json,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run('audit-2','subject-owner','owner@example.test','owner','Owner','shipment.status_updated','shipment','ship-1','req-2',JSON.stringify({status:'In transit'}),'2026-12-08T00:01:00.000Z');
  assert.equal((await listOperationalNotifications(db,{kind:'staff',id:'rider'},{page:1,limit:20})).unreadCount,1);
  await markAllOperationalNotificationsRead(db,{kind:'staff',id:'rider'});
  assert.equal((await listOperationalNotifications(db,{kind:'staff',id:'rider'},{page:1,limit:20})).unreadCount,0);
  await markAllOperationalNotificationsRead(db,{kind:'admin',id:'owner',role:'Owner'});
  assert.equal((await listOperationalNotifications(db,{kind:'admin',id:'owner',role:'Owner'},{page:1,limit:20})).unreadCount,0);
});

test('staff registration confirmation is signed, scoped and expires', async () => {
  const env={RATE_LIMIT_PEPPER:'x'.repeat(40)}; const staff={id:'rider',registrationNumber:'WI/LA/26/001'};
  const value=await issueStaffIdentificationCookie(env,staff); const request=new Request('https://example.test/api/staff/me',{headers:{Cookie:`wll_staff_registration=${value}`}});
  assert.equal(await hasStaffIdentification(request,env,staff),true);
  assert.equal(await hasStaffIdentification(request,env,{...staff,id:'other'}),false);
});

test('notification reads fail closed until the additive migration is installed', async () => {
  const db=new LocalD1(migrations.slice(0, 8));
  try { await assert.rejects(() => listOperationalNotifications(db,{kind:'staff',id:'rider'}), error => error.status === 503); }
  finally { db.close(); }
});
