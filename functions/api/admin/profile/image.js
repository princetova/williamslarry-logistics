import {serveProfileImage} from '../../../_lib/profile-images.js';
import {requireShipmentsDatabase} from '../../../_lib/shipments.js';
export function onRequestGet({env, data}) { const actor=data.staff; return serveProfileImage(env, requireShipmentsDatabase(env), actor?.kind === 'executive' ? 'executive' : 'staff', actor.id); }
