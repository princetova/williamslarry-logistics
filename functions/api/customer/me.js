import {json, methodNotAllowed, responseForError} from '../../_lib/http.js';

export function onRequestGet({data}) {
  return json(200, {ok: true, customer: {id: data.customer.id, name: data.customer.name, email: data.customer.email, emailVerified: data.customer.emailVerified}});
}
export function onRequest() { return methodNotAllowed('GET'); }
