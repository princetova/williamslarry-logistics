import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {LocalD1} from './helpers/local-d1.js';
import {createShipment, getPublicTracking} from '../functions/_lib/shipments.js';
import {
  acknowledgeAssignment, getAssignedDelivery,
  getStaffDashboardStats, reportDeliveryIssue, updateAssignedDeliveryStatus,
} from '../functions/_lib/dispatch.js';
import {assignShipment} from '../functions/_lib/staff.js';

const publicPages = ['index.html', 'about.html', 'services.html', 'contact.html', 'track-shipment.html'];
const here = dirname(fileURLToPath(import.meta.url));
const migrations = [1, 2, 3, 4, 5].map(number => resolve(here, `../migrations/000${number}_${[
  'create_shipment_tracking', 'add_staff_authorization', 'add_dispatch_workflow', 'add_admin_portal_monitoring',
  'customer_auth_portal',
][number - 1]}.sql`));
const owner = {id:'owner-synthetic',subject:'owner-subject',email:'owner@example.test',displayName:'Synthetic Owner',role:'Owner',active:true,version:1};
const worker = {id:'worker-synthetic',subject:'worker-subject',email:'worker@example.test',displayName:'Synthetic Worker',role:'Field Staff',active:true,version:1};
const shipmentInput = {
  senderName:'Synthetic Sender',senderPhone:'+2347000000001',receiverName:'Synthetic Receiver',receiverPhone:'+2347000000002',
  originAddress:'Private synthetic pickup address',originPublic:'Owerri, Imo State',
  destinationAddress:'Private synthetic destination address',destinationPublic:'Port Harcourt, Rivers State',
  itemDescription:'Private synthetic parcel details',publicItemSummary:'Sealed parcel',
  estimatedDeliveryDate:'2026-12-05',internalNotes:'Private synthetic dispatch notes',publicNote:'Shipment registered',
};

test('public portal selector is available on all five public pages and only links to protected portals', async () => {
  const site = await readFile(new URL('../public/scripts/site.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../public/styles/09-2026-final-ui.css', import.meta.url), 'utf8');
  assert.match(site, /href: '\/admin\/'[\s\S]*?title: 'Admin Portal'/);
  assert.match(site, /href: '\/staff\/'[\s\S]*?title: 'Staff Portal'/);
  assert.match(site, /title: 'Track without an account'[\s\S]*?guest: true/);
  assert.match(site, /status\?\.available/);
  assert.match(site, /portalPanel\.classList\.add\('is-sheet'\)/);
  assert.match(site, /aria-modal', 'true'/);
  assert.match(site, /portalScrim\.addEventListener/);
  assert.match(site, /status\?\.available[\s\S]*?href: '\/customer\/'/);
  assert.match(site, /aria-expanded/);
  assert.match(site, /ArrowDown/);
  assert.match(site, /Escape/);
  assert.match(css, /portal-popover\.is-sheet/);
  assert.match(css, /safe-area-inset-bottom/);
  assert.match(css, /prefers-reduced-motion:reduce[^}]*portal-option/s);
  for (const page of publicPages) {
    const html = await readFile(new URL(`../public/${page}`, import.meta.url), 'utf8');
    assert.match(html, /scripts\/site\.js/, page);
    assert.match(html, /site\.js\?v=4\.6\.2/, page);
  }
  const routes = JSON.parse(await readFile(new URL('../public/_routes.json', import.meta.url), 'utf8'));
  assert.ok(routes.include.includes('/admin/*'));
  assert.ok(routes.include.includes('/staff/*'));
});

test('public tracking interface uses the real customer-safe API and supports direct references', async () => {
  const html = await readFile(new URL('../public/track-shipment.html', import.meta.url), 'utf8');
  const script = await readFile(new URL('../public/scripts/tracking.js', import.meta.url), 'utf8');
  assert.match(html, /scripts\/tracking\.js/);
  assert.match(script, /api\/tracking\/\$\{encodeURIComponent\(normalized\)\}/);
  assert.match(script, /credentials: 'omit'/);
  assert.match(script, /cache: 'no-store'/);
  assert.match(script, /new URLSearchParams\(window\.location\.search\)\.get\('tracking'\)/);
  assert.match(script, /setInterval/);
  assert.match(script, /Retry-After/);
  assert.doesNotMatch(script, /phone|internalNotes|internalNote|operationalNote|senderName|receiverName/);
  assert.doesNotMatch(html, /Future integration will show|will require real operational data/);
});

test('staff portal calls only assignment-scoped endpoints and clears private state on authorization loss', async () => {
  const html = await readFile(new URL('../public/staff/index.html', import.meta.url), 'utf8');
  const script = await readFile(new URL('../public/staff/staff.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../public/staff/staff.css', import.meta.url), 'utf8');
  for (const endpoint of ['/api/staff/me','/api/staff/stats','/api/staff/deliveries','/acknowledge','/status','/issues']) assert.ok(script.includes(endpoint), endpoint);
  assert.match(script, /credentials: 'same-origin'/);
  assert.match(script, /cache: 'no-store'/);
  assert.match(script, /response\.status === 401 \|\| response\.status === 403/);
  assert.match(script, /function authLost/);
  assert.match(script, /state\.current = null/);
  assert.match(html, /name="viewport"/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /:focus-visible/);
  assert.doesNotMatch(script, /localStorage|sessionStorage|document\.cookie/);
});

test('admin tracking links and WhatsApp share are manual and contain no customer data', async () => {
  const script = await readFile(new URL('../public/admin/admin.js', import.meta.url), 'utf8');
  assert.match(script, /Copy customer link/);
  assert.match(script, /Share on WhatsApp/);
  assert.match(script, /track-shipment\.html/);
  assert.match(script, /window\.open\('https:\/\/wa\.me\/\?text=/);
  assert.match(script, /Tracking reference: \$\{ref\}/);
  assert.doesNotMatch(script, /senderPhone.*trackingUrl|receiverPhone.*trackingUrl|originAddress.*openWhatsAppShare/);
});

test('local D1 completes create, dispatch, worker progress, issue report and customer tracking workflow', async t => {
  const db = new LocalD1(migrations);
  t.after(() => db.close());
  for (const account of [owner, worker]) db.database.prepare(`INSERT INTO staff_accounts (
    id, access_subject, email, display_name, role, active, version,
    created_at, updated_at, created_by_subject
  ) VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?, 'seed')`)
    .run(account.id, account.subject, account.email, account.displayName, account.role, '2026-11-30T00:00:00.000Z', '2026-11-30T00:00:00.000Z');
  const created = await createShipment(db, shipmentInput, owner);
  const assigned = await assignShipment(db, created.trackingNumber, {staffId:worker.id,expectedVersion:created.version}, owner);
  let detail = await getAssignedDelivery(db, created.trackingNumber, worker);
  assert.equal(detail.assignment.acknowledgedAt, null);
  assert.equal(detail.delivery.phone, shipmentInput.receiverPhone);
  const accepted = await acknowledgeAssignment(db, created.trackingNumber, {expectedVersion:assigned.version}, worker);
  const pickedUp = await updateAssignedDeliveryStatus(db, created.trackingNumber, {
    status:'Picked up',expectedVersion:accepted.version,publicLocation:'Owerri, Imo State',publicNote:'Collected for delivery.',
  }, worker);
  const issueResult = await reportDeliveryIssue(db, created.trackingNumber, {
    type:'Delay',expectedVersion:pickedUp.version,publicLocation:'Owerri, Imo State',
    publicNote:'Delivery is delayed by road conditions.',operationalNote:'Synthetic private incident detail.',
  }, worker);
  const stats = await getStaffDashboardStats(db, worker);
  assert.equal(stats.reportedDeliveryIssues, 1);
  assert.ok(stats.recentActivity.some(item => item.type === 'issue'));
  const publicView = await getPublicTracking(db, created.trackingNumber);
  assert.equal(publicView.currentStatus, 'Delayed');
  assert.equal(publicView.history.at(-1).note, 'Delivery is delayed by road conditions.');
  const serialized = JSON.stringify(publicView);
  for (const privateValue of [shipmentInput.senderPhone, shipmentInput.receiverPhone, shipmentInput.originAddress,
    shipmentInput.destinationAddress, shipmentInput.itemDescription, shipmentInput.internalNotes,
    'Synthetic private incident detail.']) assert.equal(serialized.includes(privateValue), false);
  assert.equal(db.rows('SELECT COUNT(*) AS count FROM shipment_status_history')[0].count, 3);
  assert.equal(db.rows('SELECT COUNT(*) AS count FROM shipment_assignment_acknowledgements')[0].count, 1);
  assert.equal(db.rows('SELECT COUNT(*) AS count FROM administrative_audit_records')[0].count, 5);
  assert.equal(issueResult.currentStatus, 'Delayed');
});
