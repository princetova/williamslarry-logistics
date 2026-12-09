import assert from 'node:assert/strict';
import {test} from 'node:test';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {LocalD1} from './helpers/local-d1.js';
import {permissionsForRole, STAFF_ROLES} from '../functions/_lib/authorization.js';
import {createStaffAccount, listStaffAccounts, updateStaffAccount} from '../functions/_lib/staff.js';

const migrationNames = [
  '0001_create_shipment_tracking.sql',
  '0002_add_staff_authorization.sql',
  '0003_add_dispatch_workflow.sql',
  '0004_add_admin_portal_monitoring.sql',
  '0005_customer_auth_portal.sql',
  '0006_operational_dispatch.sql',
  '0007_vendor_fulfilment_core.sql',
  '0008_add_operational_admin_role.sql',
  '0012_staff_identity_corrections.sql',
].map(name => resolve('migrations', name));

function seed(db, id, role) {
  const now = '2026-12-07T00:00:00.000Z';
  db.database.prepare(`INSERT INTO staff_accounts(
    id,access_subject,email,display_name,role,active,version,created_at,updated_at,created_by_subject
  ) VALUES(?,?,?,?,?,1,1,?,?,?)`).run(id, `subject-${id}`, `${id}@example.test`, `Synthetic ${role}`, role, now, now, 'seed');
}

test('migration 0008 preserves existing staff rows and permits the distinct Admin role', async t => {
  const db = new LocalD1(migrationNames.map(name => resolve('migrations', name)));
  t.after(() => db.close());
  seed(db, 'owner', 'Owner');
  seed(db, 'reception', 'Receptionist');
  seed(db, 'admin', 'Admin');
  assert.deepEqual(STAFF_ROLES, ['Owner', 'Admin', 'Receptionist', 'Field Staff']);
  assert.ok(permissionsForRole('Admin').includes('staff.manage.operational'));
  assert.ok(permissionsForRole('Admin').includes('finance.prepare'));
  assert.equal(permissionsForRole('Admin').includes('staff.manage'), false);
  const listed = await listStaffAccounts(db, new URLSearchParams('role=Admin'));
  assert.equal(listed.total, 1);
  assert.equal(listed.items[0].role, 'Admin');
  assert.equal(db.rows("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='trigger' AND name IN ('staff_access_subject_prevent_update','staff_registration_number_prevent_update')")[0].count, 2);
});

test('ordinary staff directory omits archived accounts while the archive filter remains explicit', async t => {
  const db = new LocalD1(migrationNames);
  t.after(() => db.close());
  seed(db, 'active-field', 'Field Staff');
  seed(db, 'archived-field', 'Field Staff');
  db.database.prepare(`UPDATE staff_accounts SET active=0, archived_at=?, archived_original_email=? WHERE id=?`)
    .run('2026-12-07T01:00:00.000Z', 'archived-field@example.test', 'archived-field');
  const ordinary = await listStaffAccounts(db, new URLSearchParams());
  assert.deepEqual(ordinary.items.map(item => item.id), ['active-field']);
  const archive = await listStaffAccounts(db, new URLSearchParams('archived=true'));
  assert.deepEqual(archive.items.map(item => item.id), ['archived-field']);
});

test('operational Admins manage ordinary Field Staff but cannot elevate or manage Owners', async t => {
  const db = new LocalD1(migrationNames);
  t.after(() => db.close());
  const admin = {id:'admin', subject:'subject-admin', email:'admin@example.test', role:'Admin'};
  seed(db, 'admin', 'Admin');
  const rider = await createStaffAccount(db, {accessSubject:'subject-rider', email:'rider@example.test', displayName:'Rider', role:'Field Staff'}, admin);
  assert.equal(rider.role, 'Field Staff');
  const updated = await updateStaffAccount(db, rider.id, {expectedVersion:1, active:false}, admin);
  assert.equal(updated.active, false);
  await assert.rejects(() => createStaffAccount(db, {accessSubject:'subject-reception', email:'reception@example.test', displayName:'Reception', role:'Receptionist'}, admin), /Operational Admins/);
  seed(db, 'owner', 'Owner');
  await assert.rejects(() => updateStaffAccount(db, 'owner', {expectedVersion:1, active:false}, admin), /Operational Admins/);
  assert.equal(db.rows("SELECT COUNT(*) AS count FROM administrative_audit_records WHERE actor_role='Admin' AND action IN ('staff.created','staff.updated')")[0].count, 2);
});

test('Admin Portal exposes Admin registration while keeping Owner bootstrap-only', () => {
  const html = readFileSync(resolve('public/admin/index.html'), 'utf8');
  const script = readFileSync(resolve('public/admin/admin.js'), 'utf8');
  assert.ok((html.match(/<option value="Admin">Admin<\/option>/g) || []).length >= 2);
  assert.match(html, /data-staff-management/);
  assert.match(script, /ownerOrAdmin/);
  assert.match(script, /async function loadStaff\(run\)\{if\(!ownerOrAdmin\(\)\)return;/);
  assert.match(script, /option\.hidden=!owner\(\)&&option\.value!==['"]Field Staff['"]/);
  assert.match(script, /\['Owner','CEO'\]\.includes\(st\.user\?\.role\)/);
  assert.match(script, /\['Owner','Admin','Receptionist','CEO'\]\.includes\(data\.staff\?\.role\)/);
  assert.match(html, /data-view="vendors"/);
  assert.match(script, /\/api\/admin\/vendors/);
});

test('migration 0008 preserves existing shipment foreign keys and immutable staff triggers', async t => {
  const db = new LocalD1(migrationNames.slice(0, 7).map(name => resolve('migrations', name)));
  t.after(() => db.close());
  seed(db, 'owner', 'Owner');
  db.database.prepare(`INSERT INTO shipments(
    id,tracking_number,sender_name,sender_phone,receiver_name,receiver_phone,
    origin_address,origin_public,destination_address,destination_public,
    item_description,public_item_summary,current_status,version,created_at,updated_at,assigned_staff_id
  ) VALUES('shipment-1','WL-26-000001','Sender','+2347000000001','Receiver','+2347000000002',
    'Private origin','Umuahia','Private destination','Owerri','Parcel','Parcel','Registered',1,?,?,?)`)
    .run('2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z', 'owner');
  db.database.exec(readFileSync(resolve('migrations', '0008_add_operational_admin_role.sql'), 'utf8'));
  assert.equal(db.rows("SELECT assigned_staff_id FROM shipments WHERE id='shipment-1'")[0].assigned_staff_id, 'owner');
  assert.deepEqual(db.rows('PRAGMA foreign_key_check'), []);
  assert.throws(() => db.database.prepare("UPDATE staff_accounts SET access_subject='changed' WHERE id='owner'").run(), /immutable/);
});

test('operational Admins manage ordinary Field Staff but cannot elevate or manage Owners', async t => {
  const db = new LocalD1(migrationNames);
  t.after(() => db.close());
  const admin = {id:'admin', subject:'subject-admin', email:'admin@example.test', role:'Admin'};
  seed(db, 'admin', 'Admin');
  const rider = await createStaffAccount(db, {accessSubject:'subject-rider', email:'rider@example.test', displayName:'Rider', role:'Field Staff'}, admin);
  assert.equal(rider.role, 'Field Staff');
  const updated = await updateStaffAccount(db, rider.id, {expectedVersion:1, active:false}, admin);
  assert.equal(updated.active, false);
  await assert.rejects(() => createStaffAccount(db, {accessSubject:'subject-reception', email:'reception@example.test', displayName:'Reception', role:'Receptionist'}, admin), /Operational Admins/);
  seed(db, 'owner', 'Owner');
  await assert.rejects(() => updateStaffAccount(db, 'owner', {expectedVersion:1, active:false}, admin), /Operational Admins/);
  assert.equal(db.rows("SELECT COUNT(*) AS count FROM administrative_audit_records WHERE actor_role='Admin' AND action IN ('staff.created','staff.updated')")[0].count, 2);
});
