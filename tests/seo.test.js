import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const publicPages = ['index.html', 'about.html', 'services.html', 'contact.html', 'track-shipment.html'];
const servicePages = ['relocation-services.html', 'pickup-and-delivery.html', 'handling-and-assistance.html', 'packaging-and-preparation.html', 'special-logistics.html'];
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const tagContent = (html, selector) => { const match = html.match(selector); return match?.[1] || match?.[2] || ''; };

test('public pages expose distinct titles, descriptions and canonical URLs', () => {
  const seenTitles = new Set();
  for (const page of [...publicPages, ...servicePages]) {
    const html = read(page);
    const title = tagContent(html, /<title>([^<]+)<\/title>/i);
    const description = tagContent(html, /<meta[^>]+name="description"[^>]+content="([^"]+)"|<meta[^>]+content="([^"]+)"[^>]+name="description"/i);
    const canonical = tagContent(html, /<link[^>]+(?:rel="canonical"[^>]+href="([^"]+)"|href="([^"]+)"[^>]+rel="canonical")/i);
    assert.ok(title.length >= 20 && title.length <= 70, `${page} title should be descriptive`);
    assert.ok(!seenTitles.has(title), `${page} title must be unique`);
    seenTitles.add(title);
    assert.ok(description.length >= 50 && description.length <= 170, `${page} description should be search-friendly`);
    assert.match(canonical, /^https:\/\/williamslarrylogistics\.com\//, `${page} canonical must use the production origin`);
    if (servicePages.includes(page)) assert.equal(canonical, `https://williamslarrylogistics.com/${page.replace(/\.html$/, '')}`, `${page} canonical must match the clean deployed URL`);
  }
});

test('service pages contain accessible headings, image alt text, quote CTA and customer care', () => {
  for (const page of servicePages) {
    const html = read(page);
    assert.equal((html.match(/<h1\b/gi) || []).length, 1, `${page} has one H1`);
    assert.ok((html.match(/<h2\b/gi) || []).length >= 2, `${page} has supporting H2 headings`);
    assert.ok(html.includes('Request a delivery quote'), `${page} has a quote CTA`);
    assert.ok(html.includes('wa.me/message/KFHJJLJXSYVVE1'), `${page} has Customer Care`);
    for (const image of html.matchAll(/<img\b[^>]*>/gi)) if (!/src="assets\/logo-mark\.png"/.test(image[0])) assert.match(image[0], /\balt="[^"]+"/, `${page} images must have alt text`);
    assert.match(html, /application\/ld\+json/, `${page} has structured data`);
  }
});

test('crawl controls expose public pages and block private application routes', () => {
  const robots = read('robots.txt');
  for (const route of ['/admin', '/staff', '/customer', '/api/']) assert.ok(robots.includes(`Disallow: ${route}`), `${route} must be blocked in robots.txt`);
  const sitemap = read('sitemap.xml');
  for (const page of [...publicPages.map((p) => p === 'index.html' ? '' : p), ...servicePages.map((p) => p.replace(/\.html$/, ''))]) assert.ok(sitemap.includes(`https://williamslarrylogistics.com/${page}`), `${page} must be in sitemap.xml`);
  for (const privatePage of ['customer/index.html', 'customer/login/index.html', 'admin/index.html', 'staff/index.html']) assert.match(read(privatePage), /noindex,nofollow/i, `${privatePage} must remain non-indexable`);
});

test('service index links to dedicated service guides', () => {
  const html = read('services.html');
  for (const page of servicePages) assert.match(html, new RegExp(`href="${page}"`));
});

test('homepage defers background videos and avoids autoplay on small viewports', () => {
  const html = read('index.html');
  assert.equal((html.match(/<video\b[^>]*data-motion-video[^>]*preload="none"/gi) || []).length, 2);
  const siteScript = fs.readFileSync(path.join(root, 'scripts', 'site.js'), 'utf8');
  assert.match(siteScript, /max-width: 700px/);
  assert.match(siteScript, /mobileViewport\.matches/);
});

test('verified local business details are consistent and map-ready', () => {
  for (const page of [...publicPages, ...servicePages]) {
    const html = read(page);
    assert.match(html, /No\. 2A Aba Road, opposite Post Office/, `${page} includes the verified head-office address`);
    assert.match(html, /Mon–Sun · 8:00 AM–6:00 PM|Open daily · 8:00 AM–6:00 PM/, `${page} includes the verified opening hours`);
  }
  const contact = read('contact.html');
  assert.match(contact, /No\. 2A Aba Road, opposite Post Office/);
  assert.match(contact, /Umuahia, Abia State, Nigeria/);
  assert.match(contact, /(?:Mon–Sun|Open daily) · 8:00 AM–6:00 PM/);
  assert.match(contact, /tel:\+2349038704667/);
  assert.match(contact, /tel:\+2349117056556/);
  assert.match(contact, /maps\.app\.goo\.gl\/LWrSa688Eubwz62A6/);
  assert.match(contact, /FIND US ON GOOGLE MAPS/);
  const siteScript = fs.readFileSync(path.join(root, 'scripts', 'site.js'), 'utf8');
  assert.match(siteScript, /'@type': 'LocalBusiness'/);
  assert.match(siteScript, /hasMap: 'https:\/\/maps\.app\.goo\.gl\/LWrSa688Eubwz62A6'/);
  assert.match(siteScript, /No\. 2A Aba Road, opposite Post Office/);
  assert.match(siteScript, /williamslarry_logistics/);
  for (const page of servicePages) assert.match(read(page), /"@type":"LocalBusiness".*No\. 2A Aba Road/s, `${page} includes verified local business schema`);
});

