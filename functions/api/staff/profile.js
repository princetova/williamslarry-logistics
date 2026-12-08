import {json, methodNotAllowed, responseForError} from '../../_lib/http.js';
import {requireShipmentsDatabase} from '../../_lib/shipments.js';
import {getProfileImage, removeProfileImage, uploadProfileImage} from '../../_lib/profile-images.js';
export async function onRequest({request, env, data}) { try { const actor=data.staff; const db=requireShipmentsDatabase(env); const endpoint='/api/staff/profile/image';
  if (request.method==='GET') return json(200,{ok:true,profileImage:await getProfileImage(db,'staff',actor.id,endpoint)});
  if (request.method==='POST') return json(200,{ok:true,...(await uploadProfileImage({env,db,request,principalKind:'staff',principalId:actor.id,actorKind:'staff',actorId:actor.id,endpoint}))});
  if (request.method==='DELETE') return json(200,{ok:true,...(await removeProfileImage({env,db,principalKind:'staff',principalId:actor.id,actorKind:'staff',actorId:actor.id}))});
  return methodNotAllowed('GET, POST or DELETE');
} catch(caught){return responseForError(caught,'Staff profile image');} }
