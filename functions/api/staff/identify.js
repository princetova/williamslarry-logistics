import {json, methodNotAllowed, readJson, HttpError} from '../../_lib/http.js';

const REGISTRATION_PATTERN = /^WI\/LA\/\d{2}\/\d{3}$/;

function normalize(value) {
  if (typeof value !== 'string') throw new HttpError(422, 'Registration number is required.');
  const cleaned = value.trim().toUpperCase();
  if (!REGISTRATION_PATTERN.test(cleaned)) throw new HttpError(422, 'Enter a valid registration number, for example WI/LA/26/001.');
  return cleaned;
}

export async function onRequestPost({request, data}) {
  try {
    const body = await readJson(request, 2_000);
    const submitted = normalize(body.registrationNumber);
    const expected = String(data.staff?.registrationNumber || '').toUpperCase();
    if (!expected || submitted !== expected) {
      throw new HttpError(422, 'That registration number does not match this authenticated staff identity.');
    }
    return json(200, {ok: true, identified: true, registrationNumber: expected});
  } catch (caught) {
    if (caught instanceof HttpError) return json(caught.status, {ok: false, message: caught.message});
    console.error('Staff registration identification failed');
    return json(500, {ok: false, message: 'Registration identification could not be completed.'});
  }
}

export function onRequest() {
  return methodNotAllowed('POST');
}
