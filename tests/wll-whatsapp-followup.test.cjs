'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const source = readFileSync('public/scripts/wll-whatsapp-followup.js', 'utf8');
const context = { setTimeout, clearTimeout, console };
vm.createContext(context);
vm.runInContext(source, context);
const api = context.WLLWhatsAppFollowup;
const ref = 'WL-8FB305AE06';
function form(fields) { return { get: name => fields[name] ?? null }; }
const data = form({sender:'Williams Larry Test', sender_phone:'07072055517',service:'Furniture Arrangement', pickup:'private location'});

test('uses BOSS phone number, not test customer, and preserves enquiry reference', () => {
  const result = api.buildWhatsAppUrl({ reference: ref, formData: data });
  const url = new URL(result);
  assert.equal(url.origin, 'https://wa.me');
  assert.equal(url.pathname, '/2349038704667');
  assert.match(url.searchParams.get('text'), /Enquiry reference: WL-8FB305AE06/);
  assert.match(url.searchParams.get('text'), /Full name: Williams Larry Test/);
  assert.match(url.searchParams.get('text'), /Phone: 07072055517/);
  assert.match(url.searchParams.get('text'), /Pickup address: private location/);
});

test('contact enquiry is identified and special characters are safely URL encoded', () => {
  const url = new URL(api.buildWhatsAppUrl({reference:ref,source:'contact',formData:form({sender:'A & B',service:'Bulk Delivery'})}));
  assert.match(url.searchParams.get('text'), /contact enquiry/);
  assert.match(url.searchParams.get('text'), /A & B/);
  assert.ok(url.href.includes('A%20%26%20B'));
});

test('includes the complete accepted quote and omits fields that were not supplied', () => {
  const url = new URL(api.buildWhatsAppUrl({
    reference: ref,
    submittedAt: '2026-12-08T10:00:00.000Z',
    formData: form({
      sender: 'Ada & Co', sender_phone: '+234 903 000 0000', sender_email: 'ada@example.test',
      sender_whatsapp: '+234 903 000 0000', pickup: '12 Long Pickup Road', sender_state: 'Abia', sender_city: 'Umuahia',
      receiver: 'John Receiver', receiver_phone: '+234 801 000 0000', receiver_email: 'john@example.test',
      destination: '99 Delivery Avenue', receiver_state: 'Imo', receiver_city: 'Owerri',
      items: '2 sealed cartons', service: 'Express Delivery', preferred_collection_date: '2026-12-09',
      preferred_delivery_date: '2026-12-10', weight: '12 kg', dimensions: '40 x 30 x 20 cm',
      handling_requirements: 'Keep upright', additional_services: 'Protective packaging',
      delivery_speed: 'Express', notes: 'Call before arrival',
    }),
  }));
  const text = url.searchParams.get('text');
  assert.match(text, /Enquiry reference: WL-8FB305AE06/);
  assert.match(text, /Submitted \(UTC\): 2026-12-08T10:00:00\.000Z/);
  assert.match(text, /Pickup address: 12 Long Pickup Road/);
  assert.match(text, /Delivery address: 99 Delivery Avenue/);
  assert.match(text, /Weight: 12 kg/);
  assert.match(text, /Special instructions \/ comments: Call before arrival/);
  assert.doesNotMatch(text, /Landmark \/ collection instructions:/);
  assert.doesNotMatch(text, /undefined|null/);
});

test('rejects unverified references instead of fabricating success', () => {
  assert.throws(() => api.buildWhatsAppUrl({reference:'TEST',formData:data}), /verified/);
});

test('does nothing when email is not accepted', () => {
  const node = {appendChild(){throw Error('must not append');}};
  assert.equal(api.onEmailAccepted({payload:{ok:true,reference:ref,channels:{email:'failed',whatsapp:'accepted'}},formData:data,result:node}), false);
  assert.equal(api.onEmailAccepted({payload:{ok:false,reference:ref,channels:{email:'accepted'}},formData:data,result:node}), false);
});

test('after email acceptance, shows fallback link and schedules same-tab WhatsApp navigation', () => {
  const links = [];
  const para = {textContent:''};
  const fakeLink = {isConnected:true,setAttribute(){},hidden:true};
  const result = {
    ownerDocument:{createElement(tag){assert.equal(tag,'a');return fakeLink;}},
    querySelector(selector) { return selector==='p' ? para : links[0] || null; },
    appendChild(el){links.push(el);}
  };
  let callback; let delay;
  const browserWindow = {
    setTimeout(fn,ms){callback=fn;delay=ms;return 1;},
    clearTimeout(){},
    location:{assign(url){ this.assigned = url; }}
  };
  const success = {ok:true,reference:ref,channels:{email:'accepted',whatsapp:'not_configured'}};
  assert.equal(api.onEmailAccepted({payload:success,formData:data,source:'quote',result,browserWindow}),true);
  assert.equal(links.length,1);
  assert.equal(delay,900);
  assert.match(para.textContent, /submitted delivery details will be included in WhatsApp/i);
  assert.match(fakeLink.href, /^https:\/\/wa.me\/2349038704667\?/);
  callback();
  assert.equal(browserWindow.location.assigned, fakeLink.href);
});
