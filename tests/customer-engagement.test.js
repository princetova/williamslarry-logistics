import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('homepage uses a verified-profile review carousel with a safe pending-data fallback', () => {
  const html = read('public/index.html');
  assert.match(html, /id="google-reviews"/);
  assert.match(html, /maps\.app\.goo\.gl\/LWrSa688Eubwz62A6/);
  assert.match(html, /scripts\/google-reviews\.js/);
  assert.match(read('public/scripts/google-reviews.js'), /genuine customer reviews will appear here/i);
});

test('tracking refreshes safely and invites delivered customers to review', () => {
  const script = read('public/scripts/tracking.js');
  assert.match(script, /refreshEveryMs\s*=\s*20_000/);
  assert.match(script, /visibilitychange/);
  assert.match(script, /addEventListener\(['"]online['"]/);
  assert.match(script, /Delivered/);
  assert.match(script, /review-invitation/);
  assert.match(script, /wll-review-invited/);
});

test('notification bell and official logo replacements are present across portals', () => {
  const notifications = read('public/scripts/portal-notifications.js');
  assert.match(notifications, /<svg/);
  assert.doesNotMatch(notifications, /♢/);
  assert.match(notifications, /#ffea00/i);
  assert.match(read('public/admin/index.html'), /class="gate-mark"[^>]+logo-mark\.png/);
  assert.match(read('public/staff/index.html'), /class="worker-mark"[^>]+logo-mark\.png/);
  assert.match(read('public/customer/portal.js'), /customer-notification-bell/);
});
