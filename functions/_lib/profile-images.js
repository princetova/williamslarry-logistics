import {HttpError} from './http.js';

const MAX_BYTES = 2_000_000;
const ALLOWED = new Map([['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp']]);
const HEX = bytes => [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');

function fail(message, status = 422) { throw new HttpError(status, message); }
function bucketOf(bucket) { if (!bucket || typeof bucket.put !== 'function' || typeof bucket.get !== 'function') fail('Profile image storage is not configured.', 503); return bucket; }
function number(value, fallback = 50) { const parsed = Number(value); return Number.isInteger(parsed) ? Math.max(0, Math.min(100, parsed)) : fallback; }

function dimensions(type, bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (type === 'image/png' && bytes.length >= 24) return {width: view.getUint32(16), height: view.getUint32(20)};
  if (type === 'image/webp' && bytes.length >= 30 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') {
    if (String.fromCharCode(...bytes.slice(12, 16)) === 'VP8X') return {width: 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16), height: 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16)};
  }
  if (type === 'image/jpeg' && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) { offset += 1; continue; }
      const marker = bytes[offset + 1]; const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
      if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker) && offset + 8 < bytes.length) return {height: (bytes[offset + 5] << 8) | bytes[offset + 6], width: (bytes[offset + 7] << 8) | bytes[offset + 8]};
      if (!length) break; offset += 2 + length;
    }
  }
  fail('The image dimensions could not be verified. Use a standard JPEG, PNG or WebP photograph.');
}

function verifyMagic(type, bytes) {
  if (type === 'image/png') return bytes.length > 24 && bytes.slice(0, 8).every((byte, i) => byte === [137,80,78,71,13,10,26,10][i]);
  if (type === 'image/jpeg') return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;
  return bytes.length > 30 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
}

function sanitizeImage(type, bytes) {
  if (type === 'image/jpeg') {
    const output = [0xff, 0xd8]; let offset = 2;
    while (offset + 3 < bytes.length) {
      if (bytes[offset] !== 0xff) { output.push(...bytes.slice(offset)); break; }
      const marker = bytes[offset + 1];
      if (marker === 0xda || marker === 0xd9) { output.push(...bytes.slice(offset)); break; }
      const length = (bytes[offset + 2] << 8) | bytes[offset + 3]; const end = offset + 2 + length;
      if (end > bytes.length || length < 2) { output.push(...bytes.slice(offset)); break; }
      if (marker !== 0xe1) output.push(...bytes.slice(offset, end));
      offset = end;
    }
    return new Uint8Array(output);
  }
  if (type === 'image/png') {
    const output = [...bytes.slice(0, 8)]; let offset = 8;
    while (offset + 12 <= bytes.length) {
      const length = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0); const end = offset + 12 + length;
      if (end > bytes.length) return bytes;
      const name = String.fromCharCode(...bytes.slice(offset + 4, offset + 8));
      if (!['tEXt', 'iTXt', 'zTXt', 'eXIf'].includes(name)) output.push(...bytes.slice(offset, end));
      offset = end; if (name === 'IEND') break;
    }
    return new Uint8Array(output);
  }
  return bytes;
}

function publicRecord(row, endpoint) {
  return row ? {contentType: row.content_type, byteSize: Number(row.byte_size), width: Number(row.width), height: Number(row.height), focalX: Number(row.focal_x), focalY: Number(row.focal_y), updatedAt: row.updated_at, imageUrl: endpoint} : null;
}

export async function getProfileImage(db, principalKind, principalId, endpoint) {
  const row = await db.prepare(`SELECT content_type, byte_size, width, height, focal_x, focal_y, updated_at, object_key FROM profile_image_records WHERE principal_kind = ? AND principal_id = ?`).bind(principalKind, principalId).first();
  return publicRecord(row, endpoint);
}

export async function serveProfileImage(env, db, principalKind, principalId) {
  const row = await db.prepare('SELECT object_key, content_type, byte_size, checksum_sha256 FROM profile_image_records WHERE principal_kind = ? AND principal_id = ?').bind(principalKind, principalId).first();
  if (!row) return new Response('Not found', {status: 404});
  const object = await bucketOf(env.PROFILE_IMAGES).get(row.object_key);
  if (!object) return new Response('Not found', {status: 404});
  const headers = new Headers({'content-type': row.content_type, 'content-length': String(row.byte_size), 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; img-src 'self' data:"});
  if (object.httpMetadata?.contentDisposition) headers.set('content-disposition', object.httpMetadata.contentDisposition);
  return new Response(object.body, {headers});
}

export async function uploadProfileImage({env, db, request, principalKind, principalId, actorKind, actorId, endpoint}) {
  const form = await request.formData().catch(() => null);
  const file = form?.get('photo');
  if (!file || typeof file.arrayBuffer !== 'function') fail('Choose a photograph before saving.');
  if (file.size > MAX_BYTES) fail('Photographs must be 2 MB or smaller.');
  const type = String(file.type || '').toLowerCase();
  if (!ALLOWED.has(type)) fail('Use a JPEG, PNG or WebP photograph.');
  const array = await file.arrayBuffer(); const bytes = new Uint8Array(array);
  if (!verifyMagic(type, bytes)) fail('The uploaded content is not a valid photograph.');
  const sanitized = sanitizeImage(type, bytes); const {width, height} = dimensions(type, sanitized);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 128 || height < 128 || width > 6000 || height > 6000) fail('Photographs must be between 128 and 6000 pixels per side.');
  const focalX = number(form.get('focalX')); const focalY = number(form.get('focalY')); const now = new Date().toISOString();
  if (sanitized.byteLength > MAX_BYTES) fail('The optimized photograph is larger than 2 MB.');
  const checksum = HEX(await crypto.subtle.digest('SHA-256', sanitized)); const bucket = bucketOf(env.PROFILE_IMAGES);
  const previous = await db.prepare('SELECT id, object_key FROM profile_image_records WHERE principal_kind = ? AND principal_id = ?').bind(principalKind, principalId).first();
  const key = `profiles/${principalKind}/${principalId}/${crypto.randomUUID()}.${ALLOWED.get(type)}`;
  await bucket.put(key, sanitized, {httpMetadata: {contentType: type, contentDisposition: 'inline'}, customMetadata: {checksum, principalKind, principalId}});
  try {
    await db.batch([
      db.prepare(`INSERT INTO profile_image_records(id, principal_kind, principal_id, object_key, content_type, byte_size, width, height, focal_x, focal_y, checksum_sha256, created_at, updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(principal_kind, principal_id) DO UPDATE SET object_key=excluded.object_key, content_type=excluded.content_type, byte_size=excluded.byte_size, width=excluded.width, height=excluded.height, focal_x=excluded.focal_x, focal_y=excluded.focal_y, checksum_sha256=excluded.checksum_sha256, updated_at=excluded.updated_at`).bind(crypto.randomUUID(), principalKind, principalId, key, type, sanitized.byteLength, width, height, focalX, focalY, checksum, now, now),
      db.prepare('INSERT INTO profile_image_audit(id, principal_kind, principal_id, actor_kind, actor_id, action, object_key, created_at) VALUES(?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(), principalKind, principalId, actorKind, actorId, previous ? 'profile_image.replaced' : 'profile_image.uploaded', key, now),
    ]);
  } catch (error) { await bucket.delete(key).catch(() => {}); throw error; }
  if (previous?.object_key && previous.object_key !== key) await bucket.delete(previous.object_key).catch(() => {});
  return {profileImage: {contentType: type, byteSize: sanitized.byteLength, width, height, focalX, focalY, updatedAt: now, imageUrl: endpoint}};
}

export async function removeProfileImage({env, db, principalKind, principalId, actorKind, actorId}) {
  const previous = await db.prepare('SELECT object_key FROM profile_image_records WHERE principal_kind = ? AND principal_id = ?').bind(principalKind, principalId).first();
  if (!previous) return {profileImage: null};
  const now = new Date().toISOString();
  await db.batch([
    db.prepare('DELETE FROM profile_image_records WHERE principal_kind = ? AND principal_id = ?').bind(principalKind, principalId),
    db.prepare('INSERT INTO profile_image_audit(id, principal_kind, principal_id, actor_kind, actor_id, action, object_key, created_at) VALUES(?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(), principalKind, principalId, actorKind, actorId, 'profile_image.removed', previous.object_key, now),
  ]);
  await bucketOf(env.PROFILE_IMAGES).delete(previous.object_key).catch(() => {});
  return {profileImage: null};
}
