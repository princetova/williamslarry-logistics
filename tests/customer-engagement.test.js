import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {onRequestGet as googleReviews} from '../functions/api/public/google-reviews.js';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('homepage uses a verified-profile review carousel with a safe pending-data fallback', () => {
  const html = read('public/index.html');
  assert.match(html, /id="google-reviews"/);
  assert.match(html, /maps\.app\.goo\.gl\/LWrSa688Eubwz62A6/);
  assert.match(html, /scripts\/google-reviews\.js/);
  assert.match(read('public/scripts/google-reviews.js'), /permission to republish/i);
  assert.match(read('public/scripts/google-review-testimonials.js'), /snapshotDate/);
  assert.match(read('public/scripts/google-reviews.js'), /permissionConfirmed !== true/);
  assert.match(read('public/scripts/google-reviews.js'), /setInterval\(\(\) => transitionTo\(\(currentIndex \+ 1\) % reviews\.length\), 5000\)/);
  assert.doesNotMatch(html, /data-reviews-toggle|reviews-pause|Manual snapshot/i);
  assert.doesNotMatch(read('public/scripts/google-reviews.js'), /data-reviews-toggle|reviews-pause|Manual snapshot/i);
  assert.doesNotMatch(read('public/scripts/google-reviews.js'), /addEventListener\(['"](?:mouseenter|focusin)/);
  assert.doesNotMatch(html, /data-review-(?:prev|next)/);
  assert.match(read('public/styles/engagement-refinement.css'), /review-slide--outgoing/);
  assert.match(read('public/scripts/google-reviews.js'), /synthetic-local-preview/);
});

test('public review feed stays truthful until an authorized server feed is configured', async () => {
  const pending = await googleReviews({env:{}});
  assert.equal(pending.status, 200);
  const pendingPayload = await pending.json();
  assert.equal(pendingPayload.available, false);
  assert.equal(pendingPayload.reviews.length, 0);
  assert.equal(pendingPayload.rating, 4.9);
  assert.equal(pendingPayload.reviewCount, 36);
  assert.equal(pendingPayload.snapshotDate, '2026-12-09');
  const configured = await googleReviews({env:{GOOGLE_REVIEWS_JSON: JSON.stringify({rating:4.9,reviewCount:36,reviews:[{reviewerName:'Synthetic reviewer',rating:5,text:'Synthetic test review',date:'2026-12-09'}]}),GOOGLE_REVIEW_URL:'https://www.google.com/maps'}});
  const configuredPayload = await configured.json();
  assert.equal(configuredPayload.available, true);
  assert.equal(configuredPayload.rating, 4.9);
  assert.equal(configuredPayload.reviewCount, 36);
  assert.equal(configuredPayload.reviews.length, 1);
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
