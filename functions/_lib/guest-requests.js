import {HttpError} from './http.js';

function requestFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    requestReference: row.request_reference,
    enquiryReference: row.enquiry_reference,
    status: row.status,
    version: Number(row.version),
    channels: {
      email: row.notification_email_status,
      whatsapp: row.notification_whatsapp_status,
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function hasGuestRequestTable(db) {
  try {
    const row = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'guest_delivery_requests'").first();
    return row?.name === 'guest_delivery_requests';
  } catch {
    return false;
  }
}

export async function getGuestRequest(db, id) {
  return await db.prepare('SELECT * FROM guest_delivery_requests WHERE id = ?').bind(id).first();
}

export async function findGuestRequestByIdempotency(db, idempotencyKey) {
  return requestFromRow(await db.prepare(`SELECT id, request_reference, enquiry_reference,
    status, notification_email_status, notification_whatsapp_status, version,
    created_at, updated_at FROM guest_delivery_requests WHERE idempotency_key = ?`)
    .bind(idempotencyKey).first());
}

export async function createGuestRequest(db, fields, reference, idempotencyKey) {
  const existing = await findGuestRequestByIdempotency(db, idempotencyKey);
  if (existing) return {created: false, request: existing};
  const id = crypto.randomUUID();
  const historyId = crypto.randomUUID();
  const auditId = crypto.randomUUID();
  const now = new Date().toISOString();
  try {
    await db.batch([
      db.prepare(`INSERT INTO guest_delivery_requests (
        id, request_reference, enquiry_reference, idempotency_key, form_source, status,
        sender_name, sender_email, sender_phone, receiver_name, receiver_email,
        receiver_phone, pickup_address, destination_address, service, items, notes,
        notification_email_status, notification_whatsapp_status, version,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'Notification pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
        'pending', 'pending', 1, ?, ?)`)
        .bind(id, reference, reference, idempotencyKey, fields.source,
          fields.sender, fields.sender_email, fields.sender_phone,
          fields.receiver, fields.receiver_email, fields.receiver_phone,
          fields.pickup, fields.destination, fields.service, fields.items, fields.notes,
          now, now),
      db.prepare(`INSERT INTO guest_delivery_request_history
        (id, request_id, from_status, to_status, actor_type, created_at)
        VALUES (?, ?, NULL, 'Notification pending', 'guest', ?)`)
        .bind(historyId, id, now),
      db.prepare(`INSERT INTO administrative_audit_records (
        id, actor_subject, actor_email, actor_staff_id, actor_role, action,
        resource_type, resource_id, request_id, details_json, created_at
      ) VALUES (?, 'public-enquiry', NULL, NULL, NULL, 'guest.enquiry_received',
        'guest_delivery_request', ?, ?, ?, ?)`)
        .bind(auditId, id, reference, JSON.stringify({source: fields.source}), now),
    ]);
  } catch (caught) {
    if (/unique/i.test(String(caught?.message))) {
      const raced = await findGuestRequestByIdempotency(db, idempotencyKey);
      if (raced) return {created: false, request: raced};
    }
    throw caught;
  }
  return {created: true, request: {
    id, requestReference: reference, enquiryReference: reference,
    status: 'Notification pending', version: 1,
    channels: {email: 'pending', whatsapp: 'pending'},
    createdAt: now, updatedAt: now,
  }};
}

export async function recordGuestNotificationResult(db, id, channels) {
  const row = await db.prepare(`SELECT status, version FROM guest_delivery_requests WHERE id = ?`).bind(id).first();
  if (!row) throw new HttpError(404, 'Guest enquiry request not found.');
  if (row.status !== 'Notification pending') return requestFromRow({
    ...row,
    notification_email_status: channels.email,
    notification_whatsapp_status: channels.whatsapp,
  });
  const nextStatus = channels.email === 'accepted' || channels.whatsapp === 'accepted'
    ? 'Submitted' : 'Notification failed';
  const now = new Date().toISOString();
  const historyId = crypto.randomUUID();
  const auditId = crypto.randomUUID();
  const results = await db.batch([
    db.prepare(`UPDATE guest_delivery_requests SET status = ?,
      notification_email_status = ?, notification_whatsapp_status = ?,
      version = version + 1, updated_at = ? WHERE id = ? AND version = ?
      AND status = 'Notification pending'`)
      .bind(nextStatus, channels.email, channels.whatsapp, now, id, row.version),
    db.prepare(`INSERT INTO guest_delivery_request_history
      (id, request_id, from_status, to_status, actor_type, created_at)
      SELECT ?, id, 'Notification pending', ?, 'system', ?
      FROM guest_delivery_requests WHERE id = ? AND version = ? AND status = ?`)
      .bind(historyId, nextStatus, now, id, Number(row.version) + 1, nextStatus),
    db.prepare(`INSERT INTO administrative_audit_records (
      id, actor_subject, actor_email, actor_staff_id, actor_role, action,
      resource_type, resource_id, request_id, details_json, created_at
    ) SELECT ?, 'public-enquiry', NULL, NULL, NULL, 'guest.enquiry_notification_updated',
      'guest_delivery_request', id, ?, ?, ? FROM guest_delivery_requests
      WHERE id = ? AND version = ? AND status = ?`)
      .bind(auditId, id, JSON.stringify({status: nextStatus, channels}), now,
        id, Number(row.version) + 1, nextStatus),
  ]);
  if (Number(results[0]?.meta?.changes || 0) !== 1) {
    throw new HttpError(409, 'The guest enquiry was updated by another request.');
  }
  return requestFromRow({
    ...row, status: nextStatus, version: Number(row.version) + 1,
    notification_email_status: channels.email,
    notification_whatsapp_status: channels.whatsapp, updated_at: now,
  });
}
