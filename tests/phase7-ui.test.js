import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const exists = path => access(new URL(`../${path}`, import.meta.url)).then(() => true, () => false);

test('Phase 7 CEO shell exposes server-driven analytics and executive context', async () => {
  const html = await read('public/ceo/index.html');
  const script = await read('public/ceo/ceo.js');
  const css = await read('public/ceo/ceo.css');
  assert.match(html, /id="date-range"/);
  for (const id of ['volume-chart', 'delivery-chart', 'staff-chart', 'vendor-chart', 'volume-table', 'delivery-table', 'staff-table', 'vendor-table']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  assert.match(html, /class="profile-avatar"/);
  assert.match(script, /renderAnalytics/);
  assert.match(script, /accessible-chart-table/);
  assert.match(script, /activity-item/);
  assert.match(script, /Africa\/Lagos/);
  assert.match(script, /rangeQuery/);
  assert.match(await read('functions/_lib/ceo.js'), /selectedRangeOrders/);
  assert.match(css, /--black:#000/);
  assert.match(css, /prefers-reduced-motion:reduce/);
  assert.doesNotMatch(css, /radial-gradient/);
});

test('Phase 7 staff archive view is explicit and defaults to active accounts', async () => {
  const html = await read('public/admin/index.html');
  const script = await read('public/admin/admin.js');
  const shared = await read('public/styles/phase7-enterprise.css');
  assert.match(html, /id="staff-archive-toggle"/);
  assert.match(script, /archived:'true'/);
  assert.match(script, /st\.staff\.archive=!st\.staff\.archive/);
  assert.match(shared, /\.notification-bell svg/);
  assert.match(shared, /#FFEA00/i);
  assert.match(shared, /min-width:44px/);
});

test('Phase 7 portal cache busting is present without changing API/auth contracts', async () => {
  for (const file of ['public/admin/index.html', 'public/staff/index.html', 'public/vendor/index.html', 'public/ceo/index.html']) {
    assert.match(await read(file), /phase7-enterprise\.css\?v=phase7|notification-refinement\.js\?v=phase7/);
  }
  assert.match(await read('public/scripts/portal-notifications.js'), /data-icon="bell"/);
  assert.match(await read('public/scripts/portal-notifications.js'), /querySelector\('\.portal-notifications'\)/);
});

test('clean UI release keeps initials fallback and excludes unapproved profile storage', async () => {
  for (const file of ['public/admin/index.html', 'public/ceo/index.html', 'public/staff/index.html']) {
    assert.doesNotMatch(await read(file), /profile-picture\.js/);
  }
  for (const file of ['public/customer/portal.js', 'public/vendor/vendor.js']) {
    assert.doesNotMatch(await read(file), /profile-picture\.js/);
  }
  assert.equal(await exists('migrations/0013_profile_images.sql'), false);
  assert.match(await read('public/ceo/ceo.js'), /tracking-copy/);
  assert.match(await read('public/ceo/ceo.css'), /\.tracking-link\{color:var\(--blue\);font-size:clamp\(20px/);
});
