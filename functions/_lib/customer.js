import {HttpError} from './http.js';

export function customerDb(env) {
  if (!env?.SHIPMENTS_DB) throw new HttpError(503, 'Customer services are temporarily unavailable.');
  return env.SHIPMENTS_DB;
}

export function parsePage(url) {
  const params = new URL(url).searchParams;
  const limit = Math.min(50, Math.max(1, Number(params.get('limit') || 20)));
  const offset = Math.max(0, Number(params.get('offset') || 0));
  if (!Number.isInteger(limit) || !Number.isInteger(offset) || offset > 100_000) {
    throw new HttpError(422, 'The page selection is invalid.');
  }
  return {limit, offset};
}

export async function customerDashboard(db, userId) {
  const [active, pending, complete, activity, notifications] = await Promise.all([
    db.prepare(`SELECT COUNT(DISTINCT s.id) AS count FROM customer_shipment_links l
      JOIN shipments s ON s.id = l.shipment_id WHERE l.user_id = ? AND s.current_status NOT IN ('Delivered','Cancelled','Returned')`).bind(userId).first(),
    db.prepare(`SELECT COUNT(*) AS count FROM customer_delivery_requests WHERE user_id = ? AND status IN ('Notification pending','Submitted','Accepted')`).bind(userId).first(),
    db.prepare(`SELECT COUNT(DISTINCT s.id) AS count FROM customer_shipment_links l
      JOIN shipments s ON s.id = l.shipment_id WHERE l.user_id = ? AND s.current_status = 'Delivered'`).bind(userId).first(),
    db.prepare(`SELECT s.tracking_number, s.current_status, s.destination_public, s.updated_at
      FROM customer_shipment_links l JOIN shipments s ON s.id = l.shipment_id
      WHERE l.user_id = ? ORDER BY s.updated_at DESC LIMIT 5`).bind(userId).all(),
    db.prepare(`SELECT id, notification_type AS type, title, public_message AS message, created_at AS createdAt, read_at AS readAt
      FROM customer_notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 5`).bind(userId).all(),
  ]);
  return {
    statistics: {activeDeliveries: Number(active?.count || 0), pendingRequests: Number(pending?.count || 0), completedDeliveries: Number(complete?.count || 0)},
    recentActivity: activity.results || [],
    notifications: notifications.results || [],
  };
}

export async function customerShipment(db, userId, trackingNumber) {
  const tracking = String(trackingNumber || '').trim().toUpperCase();
  if (!/^WLL-[0-9A-HJKMNP-TV-Z]{16}$/.test(tracking)) throw new HttpError(404, 'Shipment not found.');
  const shipment = await db.prepare(`SELECT s.id, s.tracking_number AS trackingNumber, s.origin_public AS origin,
    s.destination_public AS destination, s.public_item_summary AS itemSummary, s.current_status AS currentStatus,
    s.estimated_delivery_date AS estimatedDeliveryDate, s.created_at AS createdAt, s.updated_at AS updatedAt
    FROM customer_shipment_links l JOIN shipments s ON s.id = l.shipment_id
    WHERE l.user_id = ? AND s.tracking_number = ?`).bind(userId, tracking).first();
  if (!shipment) throw new HttpError(404, 'Shipment not found.');
  const history = await db.prepare(`SELECT h.status, h.public_location AS location, h.public_note AS note,
    h.occurred_at AS occurredAt FROM shipment_status_history h WHERE h.shipment_id = ?
    ORDER BY h.occurred_at ASC, h.created_at ASC`).bind(shipment.id).all();
  delete shipment.id;
  return {...shipment, history: history.results || []};
}

export async function customerShipments(db, userId, page) {
  const rows = await db.prepare(`SELECT s.tracking_number AS trackingNumber, s.origin_public AS origin,
    s.destination_public AS destination, s.public_item_summary AS itemSummary, s.current_status AS currentStatus,
    s.estimated_delivery_date AS estimatedDeliveryDate, s.updated_at AS updatedAt, l.relationship
    FROM customer_shipment_links l JOIN shipments s ON s.id = l.shipment_id
    WHERE l.user_id = ? ORDER BY s.updated_at DESC LIMIT ? OFFSET ?`).bind(userId, page.limit, page.offset).all();
  return {items: rows.results || [], page: {...page, hasMore: (rows.results || []).length === page.limit}};
}

export async function createCustomerDeliveryRequest(db, user, input) {
  const required = ['sender','sender_phone','pickup','receiver','receiver_phone','destination','items'];
  const value = (key, max) => {
    const text = typeof input?.[key] === 'string' ? input[key].trim() : '';
    if (!text || [...text].length > max) throw new HttpError(422, `Check the ${key.replaceAll('_', ' ')} field.`);
    return text;
  };
  for (const field of required) value(field, field === 'items' ? 700 : field.includes('phone') ? 24 : 200);
  const sender = value('sender', 90);
  const senderEmail = value('sender_email', 254);
  const receiverEmail = typeof input.receiver_email === 'string' ? input.receiver_email.trim() : '';
  if ((senderEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail)) || (receiverEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(receiverEmail))) throw new HttpError(422, 'Check the email address.');
  if (sender !== user.name || senderEmail.toLowerCase() !== user.email.toLowerCase()) {
    throw new HttpError(422, 'The sender details must match your verified account.');
  }
  const idempotencyKey = String(input.idempotencyKey || '').trim();
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(idempotencyKey)) throw new HttpError(422, 'A valid request key is required.');
  const now = new Date().toISOString();
  const requestId = crypto.randomUUID();
  const reference = `WLR-${crypto.randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`;
  const results = await db.batch([
    db.prepare(`INSERT INTO customer_delivery_requests (
    id, request_reference, idempotency_key, user_id, status, sender_name, sender_email, sender_phone,
    receiver_name, receiver_email, receiver_phone, pickup_address, destination_address, service, items, notes, created_at, updated_at
  ) VALUES (?, ?, ?, ?, 'Notification pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(user_id, idempotency_key) DO NOTHING`).bind(requestId, reference, idempotencyKey, user.id,
      sender, user.email, input.sender_phone.trim(), input.receiver.trim(), receiverEmail,
      input.receiver_phone.trim(), input.pickup.trim(), input.destination.trim(), String(input.service || '').trim(),
      input.items.trim(), String(input.notes || '').trim(), now, now),
    db.prepare(`INSERT INTO customer_delivery_request_history (id, request_id, from_status, to_status, actor_type, customer_user_id, created_at)
      SELECT ?, id, NULL, 'Notification pending', 'customer', ?, ? FROM customer_delivery_requests
      WHERE user_id = ? AND idempotency_key = ? AND status = 'Notification pending'
      AND NOT EXISTS(SELECT 1 FROM customer_delivery_request_history WHERE request_id = customer_delivery_requests.id)`)
      .bind(crypto.randomUUID(), user.id, now, user.id, idempotencyKey),
    db.prepare(`INSERT INTO customer_audit_records (id, user_id, action, resource_type, resource_id, created_at)
      SELECT ?, user_id, 'customer.delivery_request_created', 'delivery_request', id, ? FROM customer_delivery_requests
      WHERE user_id = ? AND idempotency_key = ? AND status = 'Notification pending'
      AND NOT EXISTS(SELECT 1 FROM customer_audit_records WHERE resource_id = customer_delivery_requests.id AND action = 'customer.delivery_request_created')`)
      .bind(crypto.randomUUID(), now, user.id, idempotencyKey),
  ]);
  let requestRow = await db.prepare(`SELECT id, request_reference AS requestReference, enquiry_reference AS enquiryReference,
    status, created_at AS createdAt, updated_at AS updatedAt FROM customer_delivery_requests
    WHERE user_id = ? AND idempotency_key = ?`).bind(user.id, idempotencyKey).first();
  if (!requestRow) throw new HttpError(503, 'The request could not be saved.');
  return {row: requestRow, isNew: Number(results[0]?.meta?.changes || 0) === 1};
}
