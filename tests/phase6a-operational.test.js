import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {LocalD1, FakeKV} from './helpers/local-d1.js';
import {createStaffAccount, listStaffAccounts} from '../functions/_lib/staff.js';
import {resolveStaffIdentity} from '../functions/_lib/authorization.js';
import {getPublicTracking} from '../functions/_lib/shipments.js';
import {onRequestPost as submitEnquiry} from '../functions/api/enquiry.js';
import {onRequestGet as listRequests} from '../functions/api/admin/customer-requests/index.js';
import {onRequestPost as reviewRequest} from '../functions/api/admin/customer-requests/[id]/status.js';
import {onRequestPost as convertRequest} from '../functions/api/admin/customer-requests/[id]/convert.js';

const here = resolve(fileURLToPath(new URL('.', import.meta.url)));
const migrationNames = [
  '0001_create_shipment_tracking.sql',
  '0002_add_staff_authorization.sql',
  '0003_add_dispatch_workflow.sql',
  '0004_add_admin_portal_monitoring.sql',
  '0005_customer_auth_portal.sql',
  '0006_operational_dispatch.sql',
];
const migrations = migrationNames.map(name => resolve(here, '../migrations', name));
const owner = {id: 'owner-6a', subject: 'owner-access-6a', email: 'owner@example.test', displayName: 'Owner Six A', role: 'Owner', active: true, version: 1};

function seedOwner(db) {
  const now = new Date().toISOString();
  db.database.prepare(`INSERT INTO staff_accounts(
    id, access_subject, email, display_name, role, active, version,
    created_at, updated_at, created_by_subject
  ) VALUES(?,?,?,?,?,1,1,?,?,?)`).run(
    owner.id, owner.subject, owner.email, owner.displayName, owner.role, now, now, owner.subject,
  );
}

function jsonRequest(url, method, body) {
  return new Request(url, {
    method,
    headers: {'content-type': 'application/json', origin: 'https://williamslarrylogistics.com'},
    body: JSON.stringify(body),
  });
}

test('Phase 6A allocates immutable Lagos-year staff registration numbers safely', async () => {
  const db = new LocalD1(migrations);
  seedOwner(db);
  try {
    const input = index => ({
      accessSubject: `field-access-${index}`,
      email: `field-${index}@example.test`,
      displayName: `Field Worker ${index}`,
      role: 'Field Staff',
    });
    const accounts = await Promise.all([1, 2, 3].map(index => createStaffAccount(db, input(index), owner)));
    const numbers = accounts.map(account => account.registrationNumber);
    assert.equal(new Set(numbers).size, 3);
    assert.ok(numbers.every(number => /^WI\/LA\/\d{2}\/\d{3}$/.test(number)));
    const listed = await listStaffAccounts(db, new URLSearchParams({q: numbers[0]}));
    assert.equal(listed.total, 1);
    assert.equal(listed.items[0].registrationNumber, numbers[0]);
    const resolved = await resolveStaffIdentity(db, {subject: 'field-access-1'});
    assert.equal(resolved.registrationNumber, numbers[0]);
    assert.throws(() => db.database.prepare('UPDATE staff_accounts SET registration_number = ? WHERE id = ?').run('WI/LA/26/999', accounts[0].id), /immutable|UNIQUE|constraint/i);
  } finally { db.close(); }
});

test('Phase 6A persists a guest enquiry and converts it once into a trackable shipment', async () => {
  const db = new LocalD1(migrations);
  seedOwner(db);
  const kv = new FakeKV();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({id: 'email-6a'}), {status: 200, headers: {'content-type': 'application/json'}});
  const env = {
    SHIPMENTS_DB: db, ENQUIRY_KV: kv, RESEND_API_KEY: 're_synthetic',
    EMAIL_FROM: 'Enquiries <enquiries@notify.williamslarrylogistics.com>',
    EMAIL_TO: 'info@example.test', EMAIL_ENABLED: 'true',
  };
  const fields = {
    sender: 'Guest Owner', sender_email: 'guest@example.test', sender_phone: '+2347000000001',
    pickup: 'No. 2A Aba Road, Umuahia', receiver: 'Owerri Receiver', receiver_email: '',
    receiver_phone: '+2347000000002', destination: 'Owerri, Imo State', items: 'One parcel',
    service: 'Express Delivery', notes: 'Synthetic Phase 6A test', source: 'quote',
  };
  try {
    const response = await submitEnquiry({
      request: jsonRequest('https://williamslarrylogistics.com/api/enquiry', 'POST', fields), env,
    });
    const payload = await response.json();
    assert.equal(response.status, 200);
    assert.equal(payload.channels.email, 'accepted');
    const requestRow = db.rows('SELECT id,status,version FROM guest_delivery_requests')[0];
    assert.equal(requestRow.status, 'Submitted');

    const listed = await listRequests({
      request: new Request('https://williamslarrylogistics.com/api/admin/customer-requests?status=Submitted'),
      env: {SHIPMENTS_DB: db}, data: {staff: owner},
    });
    const listPayload = await listed.json();
    assert.equal(listed.status, 200);
    assert.equal(listPayload.items[0].source, 'guest');
    assert.equal(listPayload.items[0].requestReference, payload.reference);

    const accepted = await reviewRequest({
      request: jsonRequest('https://williamslarrylogistics.com/api/admin/customer-requests/id/status', 'POST', {status: 'Accepted', expectedVersion: 2}),
      env: {SHIPMENTS_DB: db}, params: {id: requestRow.id}, data: {staff: owner},
    });
    assert.equal(accepted.status, 200);
    const converted = await convertRequest({
      request: jsonRequest('https://williamslarrylogistics.com/api/admin/customer-requests/id/convert', 'POST', {
        expectedVersion: 3, originPublic: 'Umuahia, Abia State', destinationPublic: 'Owerri, Imo State',
        publicItemSummary: 'Parcel', estimatedDeliveryDate: '2026-12-20', publicNote: 'Accepted for dispatch',
      }), env, params: {id: requestRow.id}, data: {staff: owner},
    });
    const convertedPayload = await converted.json();
    assert.equal(converted.status, 201);
    assert.match(convertedPayload.shipment.trackingNumber, /^WLL-/);
    const publicTracking = await getPublicTracking(db, convertedPayload.shipment.trackingNumber);
    assert.equal(publicTracking.currentStatus, 'Registered');
    assert.equal(db.rows("SELECT count(*) AS n FROM guest_delivery_request_history WHERE request_id=?", requestRow.id)[0].n, 4);
    assert.equal(db.rows("SELECT count(*) AS n FROM administrative_audit_records WHERE resource_type='guest_delivery_request' AND resource_id=?", requestRow.id)[0].n, 3);
  } finally {
    globalThis.fetch = originalFetch;
    db.close();
  }
});
