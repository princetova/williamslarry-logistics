import {serveProfileImage} from '../../../_lib/profile-images.js';
import {requireShipmentsDatabase} from '../../../_lib/shipments.js';
export function onRequestGet({env,data}){return serveProfileImage(env,requireShipmentsDatabase(env),'executive',data.executive.id);}
