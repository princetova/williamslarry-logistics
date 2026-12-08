import assert from 'node:assert/strict';
import {test} from 'node:test';
import {resolve} from 'node:path';
import {LocalD1} from './helpers/local-d1.js';
import {getProfileImage, removeProfileImage, serveProfileImage, uploadProfileImage} from '../functions/_lib/profile-images.js';

const migrations = [1,2,3,4,5,6,7,8,9,10,11,12,13].map(number => {
  const names = ['create_shipment_tracking','add_staff_authorization','add_dispatch_workflow','add_admin_portal_monitoring','customer_auth_portal','operational_dispatch','vendor_fulfilment_core','add_operational_admin_role','fulfilment_financial_ledger','operational_notifications','executive_authority','staff_identity_corrections','profile_images'];
  return resolve('migrations', `${String(number).padStart(4, '0')}_${names[number - 1]}.sql`);
});

class MemoryR2 {
  constructor() { this.objects = new Map(); }
  async put(key, value, options) { this.objects.set(key, {body:value, httpMetadata:options.httpMetadata}); }
  async get(key) { const value=this.objects.get(key); return value ? {body:value.body, httpMetadata:value.httpMetadata} : null; }
  async delete(key) { this.objects.delete(key); }
}

function png() { const bytes=new Uint8Array(128); bytes.set([137,80,78,71,13,10,26,10],0); bytes.set([73,72,68,82],12); new DataView(bytes.buffer).setUint32(16,256); new DataView(bytes.buffer).setUint32(20,256); bytes.set([73,68,65,84],25); return bytes; }

test('profile images validate content, store private metadata and support replace/remove', async t => {
  const db=new LocalD1(migrations); t.after(()=>db.close()); const bucket=new MemoryR2(); const env={PROFILE_IMAGES:bucket};
  const form=new FormData(); form.append('photo',new Blob([png()],{type:'image/png'}),'portrait.png'); form.append('focalX','35'); form.append('focalY','65');
  const uploaded=await uploadProfileImage({env,db,request:new Request('https://example.test/api/profile/image',{method:'POST',body:form}),principalKind:'staff',principalId:'staff-1',actorKind:'staff',actorId:'staff-1',endpoint:'/api/staff/profile/image'});
  assert.equal(uploaded.profileImage.width,256); assert.equal(uploaded.profileImage.focalX,35); assert.match(uploaded.profileImage.imageUrl,/profile\/image/);
  const saved=await getProfileImage(db,'staff','staff-1','/api/staff/profile/image'); assert.equal(saved.byteSize,128); assert.equal(bucket.objects.size,1);
  const response=await serveProfileImage(env,db,'staff','staff-1'); assert.equal(response.status,200); assert.equal(response.headers.get('content-type'),'image/png');
  await removeProfileImage({env,db,principalKind:'staff',principalId:'staff-1',actorKind:'staff',actorId:'staff-1'}); assert.equal(await getProfileImage(db,'staff','staff-1','/api/staff/profile/image'),null); assert.equal(bucket.objects.size,0);
  assert.equal(db.rows("SELECT COUNT(*) AS count FROM profile_image_audit WHERE principal_id='staff-1'")[0].count,2);
});

test('profile images reject unsafe content and missing storage without writing metadata', async t => {
  const db=new LocalD1(migrations); t.after(()=>db.close()); const valid=new FormData(); valid.append('photo',new Blob([png()],{type:'image/png'}),'good.png'); const form=new FormData(); form.append('photo',new Blob([new Uint8Array(40)],{type:'image/png'}),'bad.png');
  await assert.rejects(()=>uploadProfileImage({env:{},db,request:new Request('https://example.test',{method:'POST',body:valid}),principalKind:'customer',principalId:'customer-1',actorKind:'customer',actorId:'customer-1',endpoint:'/api/customer/profile/image'}),/storage is not configured/);
  await assert.rejects(()=>uploadProfileImage({env:{PROFILE_IMAGES:new MemoryR2()},db,request:new Request('https://example.test',{method:'POST',body:form}),principalKind:'customer',principalId:'customer-1',actorKind:'customer',actorId:'customer-1',endpoint:'/api/customer/profile/image'}),/valid photograph/);
  assert.equal(db.rows('SELECT COUNT(*) AS count FROM profile_image_records')[0].count,0);
});
