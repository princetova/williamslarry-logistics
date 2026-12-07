import assert from 'node:assert/strict';
import {test} from 'node:test';
import {onRequestPost} from '../functions/api/staff/identify.js';

const staff = {id: 'rider-1', role: 'Field Staff', registrationNumber: 'WI/LA/26/001'};

async function request(value, identity = staff) {
  return onRequestPost({
    request: new Request('https://williamslarrylogistics.com/api/staff/identify', {
      method: 'POST', headers: {'content-type': 'application/json'},
      body: JSON.stringify({registrationNumber: value}),
    }), data: {staff: identity},
  });
}

test('registration identification binds the issued number to the authenticated worker', async () => {
  const response = await request('wi/la/26/001');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {ok: true, identified: true, registrationNumber: 'WI/LA/26/001'});
});

test('registration identification rejects mismatches and malformed values without lookup disclosure', async () => {
  const wrong = await request('WI/LA/26/002');
  assert.equal(wrong.status, 422);
  assert.match((await wrong.json()).message, /does not match/);
  assert.equal((await request('WI/LA/26001')).status, 422);
});

test('registration identification refuses an account without an issued number', async () => {
  assert.equal((await request('WI/LA/26/001', {...staff, registrationNumber: null})).status, 422);
});
