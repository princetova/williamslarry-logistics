import assert from 'node:assert/strict';
import {test} from 'node:test';
import {onRequestPost} from '../functions/api/staff/identify.js';
import {hasStaffIdentification} from '../functions/_lib/staff-identification.js';

const staff = {id: 'rider-1', role: 'Field Staff', registrationNumber: 'WI/LA/26/001'};

async function request(value, identity = staff) {
  return onRequestPost({
    request: new Request('https://williamslarrylogistics.com/api/staff/identify', {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({registrationNumber: value}),
    }),
    data: {staff: identity},
  });
}

async function requestWithSecret(value) {
  return onRequestPost({
    request: new Request('https://williamslarrylogistics.com/api/staff/identify', {
      method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({registrationNumber: value}),
    }),
    env: {RATE_LIMIT_PEPPER: 'test-pepper-with-at-least-32-characters'}, data: {staff},
  });
}

test('staff registration identification binds the issued number to the authenticated identity', async () => {
  const response = await request('wi/la/26/001');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {ok: true, identified: true, registrationNumber: 'WI/LA/26/001'});
});

test('staff registration identification rejects another worker or an unknown number without lookup disclosure', async () => {
  const wrong = await request('WI/LA/26/002');
  assert.equal(wrong.status, 422);
  assert.match((await wrong.json()).message, /does not match/);
  const malformed = await request('WI/LA/26001');
  assert.equal(malformed.status, 422);
});

test('staff registration identification refuses an account without an issued number', async () => {
  const response = await request('WI/LA/26/001', {...staff, registrationNumber: null});
  assert.equal(response.status, 422);
});

test('successful registration confirmation issues a scoped HttpOnly 24-hour cookie', async () => {
  const response = await requestWithSecret('WI/LA/26/001');
  assert.equal(response.status, 200);
  const setCookie = response.headers.get('set-cookie');
  assert.match(setCookie, /^wll_staff_registration=.*HttpOnly/);
  assert.match(setCookie, /Max-Age=86400/);
  const cookie = setCookie.split(';', 1)[0];
  const identified = await hasStaffIdentification(new Request('https://williamslarrylogistics.com/api/staff/me', {headers: {cookie}}), {RATE_LIMIT_PEPPER: 'test-pepper-with-at-least-32-characters'}, staff);
  assert.equal(identified, true);
});
