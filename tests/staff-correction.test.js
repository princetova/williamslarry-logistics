import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {LocalD1} from './helpers/local-d1.js';
import {createStaffAccount, correctDuplicateStaffAccount} from '../functions/_lib/staff.js';
import {resolveStaffIdentity} from '../functions/_lib/authorization.js';
import {createShipment} from '../functions/_lib/shipments.js';

const migrations = readdirSync(resolve('migrations')).filter(name => /^\d{4}_.*\.sql$/.test(name))
  .sort().map(name => resolve('migrations', name));
const now = '2026-12-08T20:00:00.000Z';

function seed(db, id, subject, email, displayName, role, active, registration) {
  db.database.prepare(`INSERT INTO staff_accounts(
    id,access_subject,email,display_name,role,active,version,created_at,updated_at,created_by_subject,registration_number
  ) VALUES(?,?,?,?,?,?,1,?,?,?,?)`).run(id, subject, email, displayName, role, active ? 1 : 0, now, now, 'seed', registration);
  return {id, subject, email, displayName, role, active, version: 1};
}

test('duplicate correction preserves immutable identifiers and rebinds verified access', async t => {
  const db = new LocalD1(migrations); t.after(() => db.close());
  const owner = seed(db, 'owner', 'owner-subject', 'owner@example.test', 'Owner', 'Owner', true, null);
  const canonical = seed(db, 'benjamin-004', 'Staff', 'rstiches344@gmail.com', 'IHEANACHO BENJAMIN', 'Field Staff', false, 'WI/LA/26/004');
  const duplicate = seed(db, 'benjamin-005', '20ea7a65-f301-5ef0-a9ae-faf6170af005', 'rstitches344@gmail.com', 'IHEANACHO BENJAMIN', 'Field Staff', true, 'WI/LA/26/005');
  const shipment = await createShipment(db, {
    senderName: 'Sender', senderPhone: '+2347000000001', receiverName: 'Receiver', receiverPhone: '+2347000000002',
    originAddress: 'Private origin', originPublic: 'Umuahia, Abia State', destinationAddress: 'Private destination',
    destinationPublic: 'Owerri, Imo State', itemDescription: 'Parcel', publicItemSummary: 'One parcel',
  }, owner);
  db.database.prepare('UPDATE shipments SET assigned_staff_id=? WHERE id=?').run(duplicate.id, shipment.id);

  const corrected = await correctDuplicateStaffAccount(db, {
    canonicalStaffId: canonical.id, duplicateStaffId: duplicate.id,
    canonicalExpectedVersion: 1, duplicateExpectedVersion: 1,
    canonicalEmail: duplicate.email, verifiedAccessSubject: duplicate.subject,
    reason: 'Duplicate production registration correction',
  }, owner, {requestId: 'correction-ray'});
  assert.equal(corrected.canonical.registrationNumber, 'WI/LA/26/004');
  assert.equal(corrected.canonical.active, true);
  assert.equal(corrected.archivedDuplicate.registrationNumber, 'WI/LA/26/005');
  assert.equal(corrected.archivedDuplicate.active, false);
  assert.equal(corrected.movedShipmentIds.length, 1);
  assert.equal(db.rows('SELECT assigned_staff_id,assignment_acknowledged_by_staff_id FROM shipments WHERE id=?', shipment.id)[0].assigned_staff_id, canonical.id);
  assert.equal(db.rows('SELECT assigned_staff_id,assignment_acknowledged_by_staff_id FROM shipments WHERE id=?', shipment.id)[0].assignment_acknowledged_by_staff_id, null);
  const resolved = await resolveStaffIdentity(db, {subject: duplicate.subject});
  assert.equal(resolved.id, canonical.id);
  assert.equal(resolved.registrationNumber, 'WI/LA/26/004');
  assert.equal(db.rows("SELECT COUNT(*) AS n FROM staff_identity_aliases WHERE staff_id=? AND revoked_at IS NULL", canonical.id)[0].n, 1);
  assert.equal(db.rows("SELECT COUNT(*) AS n FROM administrative_audit_records WHERE action IN ('staff.identity_corrected','staff.duplicate_archived')")[0].n, 2);
});

test('duplicate staff submissions fail before consuming a registration number', async t => {
  const db = new LocalD1(migrations); t.after(() => db.close());
  const owner = seed(db, 'owner', 'owner-subject', 'owner@example.test', 'Owner', 'Owner', true, null);
  seed(db, 'existing', 'existing-subject', 'existing@example.test', 'Existing', 'Field Staff', false, 'WI/LA/26/004');
  const before = db.rows('SELECT next_number FROM staff_registration_sequences WHERE year=2026')[0]?.next_number;
  await assert.rejects(() => createStaffAccount(db, {
    accessSubject: 'new-subject', email: 'existing@example.test', displayName: 'Existing', role: 'Field Staff',
  }, owner), caught => caught.status === 409 && /reactivate|correct/i.test(caught.message));
  const after = db.rows('SELECT next_number FROM staff_registration_sequences WHERE year=2026')[0]?.next_number;
  assert.equal(after, before);
});

test('new staff skips permanently issued archived registration numbers', async t => {
  const db = new LocalD1(migrations); t.after(() => db.close());
  const owner = seed(db, 'owner', 'owner-subject', 'owner@example.test', 'Owner', 'Owner', true, null);
  seed(db, 'archived', 'archived-subject', 'archived@example.test', 'Archived Worker', 'Field Staff', false, 'WI/LA/26/005');
  db.database.prepare(`UPDATE staff_accounts SET archived_at=?, archived_original_email=? WHERE id=?`)
    .run(now, 'archived@example.test', 'archived');
  db.database.prepare('INSERT OR REPLACE INTO staff_registration_sequences(year,next_number) VALUES(2026,5)').run();
  const created = await createStaffAccount(db, {
    accessSubject: 'new-worker-subject', email: 'new-worker@example.test',
    displayName: 'New Worker', role: 'Field Staff',
  }, owner);
  assert.equal(created.registrationNumber, 'WI/LA/26/006');
  assert.equal(db.rows('SELECT next_number FROM staff_registration_sequences WHERE year=2026')[0].next_number, 7);
});

test('staff conflicts identify email, Access identity and archived identity separately', async t => {
  const db = new LocalD1(migrations); t.after(() => db.close());
  const owner = seed(db, 'owner', 'owner-subject', 'owner@example.test', 'Owner', 'Owner', true, null);
  seed(db, 'existing', 'existing-subject', 'existing@example.test', 'Existing', 'Field Staff', true, 'WI/LA/26/004');
  await assert.rejects(() => createStaffAccount(db, {
    accessSubject: 'new-subject', email: 'existing@example.test', displayName: 'New', role: 'Field Staff',
  }, owner), caught => caught.status === 409 && /email is already assigned/i.test(caught.message));
  await assert.rejects(() => createStaffAccount(db, {
    accessSubject: 'existing-subject', email: 'new@example.test', displayName: 'New', role: 'Field Staff',
  }, owner), caught => caught.status === 409 && /Access identity is already assigned/i.test(caught.message));
  seed(db, 'archived-identity', 'archived-identity-subject', 'archived-identity@example.test', 'Archived', 'Field Staff', false, 'WI/LA/26/005');
  db.database.prepare(`UPDATE staff_accounts SET archived_at=?, archived_original_email=? WHERE id=?`)
    .run(now, 'old-archived@example.test', 'archived-identity');
  await assert.rejects(() => createStaffAccount(db, {
    accessSubject: 'new-archived-subject', email: 'old-archived@example.test', displayName: 'New', role: 'Field Staff',
  }, owner), caught => caught.status === 409 && /archived or corrected/i.test(caught.message));
});
