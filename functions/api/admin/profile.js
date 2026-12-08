import {json, methodNotAllowed, responseForError} from '../../_lib/http.js';
import {requireShipmentsDatabase} from '../../_lib/shipments.js';
import {getProfileImage, removeProfileImage, uploadProfileImage} from '../../_lib/profile-images.js';
function target(data) { const actor = data.staff; return {kind: actor?.kind === 'executive' ? 'executive' : 'staff', id: actor.id, actorKind: actor?.kind === 'executive' ? 'executive' : 'staff'}; }
export async function onRequest({request, env, data}) { try { const actor = target(data); const db = requireShipmentsDatabase(env); const endpoint = '/api/admin/profile/image';
  if (request.method === 'GET') return json(200, {ok:true, profileImage: await getProfileImage(db, actor.kind, actor.id, endpoint)});
  if (request.method === 'POST') return json(200, {ok:true, ...(await uploadProfileImage({env, db, request, principalKind:actor.kind, principalId:actor.id, actorKind:actor.actorKind, actorId:actor.id, endpoint}))});
  if (request.method === 'DELETE') return json(200, {ok:true, ...(await removeProfileImage({env, db, principalKind:actor.kind, principalId:actor.id, actorKind:actor.actorKind, actorId:actor.id}))});
  return methodNotAllowed('GET, POST or DELETE');
} catch (caught) { return responseForError(caught, 'Administrative profile image'); } }
