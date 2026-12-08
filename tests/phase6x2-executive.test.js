import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {LocalD1} from './helpers/local-d1.js';
import {resolveCeoIdentity} from '../functions/_lib/ceo-auth.js';
import {resolveAdminActor} from '../functions/_lib/admin-identity.js';
import {createStaffAccount} from '../functions/_lib/staff.js';
import {requireRole, hasPermission} from '../functions/_lib/authorization.js';
import {financialOperationsEnabled, requireFinancialOperationsEnabled} from '../functions/_lib/finance.js';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)), 'migrations');
const migrations = readdirSync(root).filter(name => /^\d{4}_.*\.sql$/.test(name)).sort().map(name => resolve(root, name));

function seedExecutive(db, subject = 'ceo-subject') {
  db.database.prepare(`INSERT INTO executive_identities
    (id,access_subject,email,display_name,role,active,version,created_at,updated_at,created_by_subject)
    VALUES(?,?,?,?, 'CEO',1,1,?,?,?)`)
    .run('exec-1', subject, 'williamslarrychristy@gmail.com', 'WILLIAMS OKORO ONYEDIKACHI', '2026-12-08T00:00:00.000Z', '2026-12-08T00:00:00.000Z', 'owner-subject');
}

test('executive mode maps only the immutable Access subject to the CEO identity', async t => {
  const db = new LocalD1(migrations); t.after(() => db.close()); seedExecutive(db);
  const identity = await resolveCeoIdentity(db, {subject:'ceo-subject', email:'williamslarrychristy@gmail.com'}, {CEO_AUTH_MODE:'executive'});
  assert.deepEqual({kind:identity.kind, id:identity.id, role:identity.role, displayName:identity.displayName}, {kind:'executive', id:'exec-1', role:'CEO', displayName:'WILLIAMS OKORO ONYEDIKACHI'});
  await assert.rejects(() => resolveCeoIdentity(db, {subject:'owner-subject'}, {CEO_AUTH_MODE:'executive'}), /not been activated/);
});

test('legacy Owner CEO mode remains available until the executive model is explicitly enabled', async t => {
  const db = new LocalD1(migrations); t.after(() => db.close());
  db.database.prepare(`INSERT INTO staff_accounts
    (id,access_subject,email,display_name,role,active,version,created_at,updated_at,created_by_subject)
    VALUES(?,?,?,?, 'Owner',1,1,?,?,?)`)
    .run('owner-1', 'owner-subject', 'princetova2009@gmail.com', 'TOBY-DIALA PRINCETOVA', '2026-12-08T00:00:00.000Z', '2026-12-08T00:00:00.000Z', 'bootstrap');
  const identity = await resolveCeoIdentity(db, {subject:'owner-subject'}, {});
  assert.equal(identity.kind, 'staff');
  assert.equal(identity.role, 'Owner');
});

test('executive identity subject and row cannot be deleted or reassigned', async t => {
  const db = new LocalD1(migrations); t.after(() => db.close()); seedExecutive(db);
  assert.throws(() => db.database.prepare('UPDATE executive_identities SET access_subject=? WHERE id=?').run('other', 'exec-1'), /immutable/);
  assert.throws(() => db.database.prepare('DELETE FROM executive_identities WHERE id=?').run('exec-1'), /not deletable/);
});

test('financial operations remain fail-closed until explicitly enabled', () => {
  assert.equal(financialOperationsEnabled({}), false);
  assert.equal(financialOperationsEnabled({FINANCIAL_OPERATIONS_ENABLED: 'TRUE'}), true);
  assert.throws(() => requireFinancialOperationsEnabled({}), /disabled pending authenticated business acceptance/);
  assert.doesNotThrow(() => requireFinancialOperationsEnabled({FINANCIAL_OPERATIONS_ENABLED: 'true'}));
});

test('executive CEO actor has operational Owner authority without becoming a staff Owner', async t => {
  const db = new LocalD1(migrations); t.after(() => db.close()); seedExecutive(db);
  const actor = await resolveCeoIdentity(db, {subject:'ceo-subject'}, {CEO_AUTH_MODE:'executive'});
  requireRole(actor, ['Owner', 'Admin', 'Receptionist']);
  assert.equal(hasPermission(actor, 'staff.manage'), true);
  const admin = await createStaffAccount(db, {
    accessSubject: 'admin-subject', email: 'admin@example.test', displayName: 'Operational Admin', role: 'Admin',
  }, actor);
  assert.equal(admin.role, 'Admin');
  await assert.rejects(() => createStaffAccount(db, {
    accessSubject: 'owner-subject', email: 'owner@example.test', displayName: 'Second Owner', role: 'Owner',
  }, actor), /separately reviewed bootstrap/);
  assert.equal(db.rows("SELECT COUNT(*) AS count FROM staff_accounts WHERE role='Owner'")[0].count, 0);
  assert.equal(db.rows("SELECT COUNT(*) AS count FROM administrative_audit_records WHERE actor_role='CEO' AND action='staff.created'")[0].count, 1);
});

test('Admin middleware resolves the executive identity for the Operations Centre', async t => {
  const db = new LocalD1(migrations); t.after(() => db.close()); seedExecutive(db);
  const actor = await resolveAdminActor(db, {subject:'ceo-subject'}, {CEO_AUTH_MODE:'executive'});
  assert.equal(actor.kind, 'executive');
  assert.equal(actor.role, 'CEO');
  assert.equal(actor.subject, 'ceo-subject');
});
