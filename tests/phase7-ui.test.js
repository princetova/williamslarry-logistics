import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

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

test('Phase 7 CEO visual shell uses an executive sidebar and genuine interactive charts', async () => {
  const html = await read('public/ceo/index.html');
  const script = await read('public/ceo/ceo.js');
  const css = await read('public/ceo/ceo.css');
  assert.match(html, /id="ceo-sidebar"/);
  assert.match(html, /id="sidebar-toggle"/);
  assert.match(html, /Interactive shipment volume line chart/);
  assert.match(script, /lineChart/);
  assert.match(script, /doughnutChart/);
  assert.match(script, /barChart/);
  assert.match(script, /chartPointEvents/);
  assert.match(css, /\.ceo-workspace\{display:grid/);
  assert.match(css, /\.donut-segment/);
  assert.match(css, /\.bar-column/);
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

test('profile-picture capability is additive, private and wired for every portal', async () => {
  const migration = await read('migrations/0013_profile_images.sql');
  const helper = await read('functions/_lib/profile-images.js');
  const script = await read('public/scripts/profile-picture.js');
  assert.match(migration, /PROFILE_IMAGES|profile_image_records/);
  assert.match(migration, /profile_image_audit_prevent_delete/);
  assert.match(helper, /PROFILE_IMAGES/);
  assert.match(helper, /2_000_000/);
  assert.match(helper, /image\/jpeg/);
  assert.match(helper, /private, no-store/);
  assert.match(script, /focalX/);
  assert.match(script, /focalY/);
  assert.match(script, /method:'DELETE'/);
  for (const file of ['public/admin/index.html', 'public/staff/index.html', 'public/ceo/index.html', 'public/vendor/vendor.js', 'public/customer/portal.js']) {
    assert.match(await read(file), /profile-picture\.js/);
  }
});

test('Phase 7 remaining portals load the tailored enterprise visual system', async () => {
  const admin = await read('public/admin/index.html');
  const staff = await read('public/staff/index.html');
  const vendor = await read('public/vendor/vendor.js');
  const customer = await read('public/customer/portal.js');
  const shared = await read('public/styles/phase7-portals.css');
  assert.match(admin, /phase7-portals\.css\?v=phase7/);
  assert.match(admin, /<body class="admin-page">/);
  assert.match(staff, /phase7-portals\.css\?v=phase7/);
  assert.match(staff, /<body class="staff-page">/);
  assert.match(vendor, /phase7-portals\.css\?v=phase7/);
  assert.match(vendor, /vendor-page/);
  assert.match(customer, /phase7-portals\.css\?v=phase7/);
  for (const selector of ['body.admin-page', 'body.staff-page', 'body.vendor-page', 'body.portal-page']) {
    assert.match(shared, new RegExp(selector.replace('.', '\\.'), 'i'), selector);
  }
  assert.match(shared, /--p7-blue:#007BFF/);
  assert.match(shared, /--p7-yellow:#FFEA00/);
  assert.match(shared, /prefers-reduced-motion:reduce/);
});

test('Phase 7 profile management uses an avatar menu and safe fallback data', async () => {
  const profile = await read('public/scripts/profile-picture.js');
  const adminScript = await read('public/admin/admin.js');
  const customer = await read('public/customer/portal.js');
  const preview = await read('tools/phase7-preview.mjs');
  for (const label of ['My profile', 'Change profile picture', 'Account settings', 'Security', 'Sign out']) assert.match(profile, new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(profile, /profile-account-menu/);
  assert.match(profile, /role', 'menuitem'/);
  assert.match(adminScript, /topInitials\.dataset\.initials/);
  assert.match(adminScript, /if\(!topInitials\.querySelector\('img'\)\)/);
  assert.match(customer, /payload\.customer \|\| payload\.user/);
  assert.match(customer, /statistics = data\.statistics \|\|/);
  assert.match(preview, /identified:true/);
  assert.match(preview, /api\/staff\/stats/);
  assert.match(preview, /customerDashboard/);
  assert.match(preview, /phase7_role/);
});

test('Phase 7 enforces the approved brand palette and persistent accessible themes', async () => {
  const brand = await read('public/styles/phase7-brand.css');
  const theme = await read('public/scripts/theme-toggle.js');
  for (const token of ['--wll-black:#000000', '--wll-blue:#007BFF', '--wll-yellow:#FFEA00', '--wll-white:#FFFFFF', 'html[data-theme="light"]', 'html[data-theme="dark"]', 'background-image:none!important', 'prefers-reduced-motion:reduce']) assert.match(brand, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  for (const token of ['localStorage', 'wll-theme-toggle', 'aria-pressed', 'wll:popup-open']) assert.match(theme, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  for (const file of ['public/ceo/index.html', 'public/admin/index.html', 'public/staff/index.html']) assert.match(await read(file), /phase7-brand\.css\?v=phase7/);
  assert.match(await read('public/vendor/index.html'), /phase7-brand\.css\?v=phase7/);
  assert.match(await read('public/vendor/vendor.js'), /phase7-brand\.css/);
  assert.match(await read('public/customer/portal.js'), /phase7-brand\.css/);
  assert.match(await read('public/scripts/portal-notifications.js'), /event\.key === 'Escape'/);
  assert.match(await read('public/scripts/profile-picture.js'), /wll:popup-open/);
});

test('Phase 7 acceptance pass keeps theme controls grouped and readable', async () => {
  const brand = await read('public/styles/phase7-brand.css');
  const theme = await read('public/scripts/theme-toggle.js');
  const notifications = await read('public/scripts/portal-notifications.js');
  assert.match(brand, /backdrop-filter:blur\(18px\)/);
  assert.match(brand, /html\[data-theme="light"\].*\.stat strong/s);
  assert.match(brand, /\.chart-tooltip\{background:var\(--wll-surface-raised\)/);
  assert.match(brand, /\.notification-bell,.customer-notification-bell/);
  assert.match(theme, /document\.querySelector\('\.top-actions'\) \|\|/);
  assert.match(theme, /setInterval\(\(\) => \{ mount\(\)/);
  assert.match(theme, /<svg aria-hidden="true"/);
  assert.match(notifications, /document\.querySelector\('\.top-actions'\) \|\| document\.querySelector\('\.ceo-account'/);
  assert.match(notifications, /const controlGroup = segment === 'ceo'/);
});

test('CEO operations prioritise clickable tracking references and consistent shipment metadata', async () => {
  const script = await read('public/ceo/ceo.js');
  const css = await read('public/ceo/ceo.css');
  assert.match(script, /trackingUrl/);
  assert.match(script, /navigator\.clipboard/);
  assert.match(script, /tracking-copy/);
  assert.match(script, /shipmentCard/);
  assert.match(script, /latestUpdate/);
  assert.match(script, /trackingNumber \|\| item\.details\?\.trackingNumber/);
  assert.match(css, /\.shipment-meta-grid/);
  assert.match(css, /\.tracking-link\{color:var\(--blue\);font-size:clamp\(20px/);
  assert.match(css, /\.ceo-content>\.view:not\(\[hidden\]\)\{display:grid/);
  assert.match(css, /@media\(max-width:680px\).*\.tracking-link\{font-size:clamp\(18px/s);
});
