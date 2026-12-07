import {HttpError} from './http.js';
import {createTrackingNumber, normalizeTrackingNumber, validateCreateShipment} from './shipments.js';

const ORDER_STATUSES = new Set(['Submitted','Awaiting customer confirmation','Confirmed','Ready for dispatch','Assigned','Accepted by rider','Collected','In transit','Delivered','Failed delivery','Rescheduled','Returning','Returned','Cancelled']);
const PAYMENT_METHODS = new Set(['Prepaid','Cash on delivery','Bank transfer on delivery']);

function bounded(value, name, max, required = true) {
  const result = String(value ?? '').trim();
  if (required && !result) throw new HttpError(422, `${name} is required.`);
  if (result.length > max) throw new HttpError(422, `${name} is too long.`);
  if(/[\u0000-\u001F\u007F]/.test(result)) throw new HttpError(422, `${name} contains unsupported characters.`);
  return result;
}

function money(value, name, {required = true} = {}) {
  if (value === '' || value == null) {
    if (!required) return 0;
    throw new HttpError(422, `${name} is required.`);
  }
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 0 || result > 100000000000000) throw new HttpError(422, `${name} must be a non-negative integer amount in kobo.`);
  return result;
}

function phone(value, name, required = true) {
  const result = bounded(value, name, 24, required);
  const digits = result.replace(/\D/g, '');
  if (result && (!/^\+?[\d\s()\-]+$/.test(result) || digits.length < 7 || digits.length > 15)) throw new HttpError(422, `${name} must be a valid telephone number.`);
  return result;
}

function date(value) {
  const result = value == null || value === '' ? null : bounded(value, 'Requested delivery date', 10);
  if (result && !/^\d{4}-\d{2}-\d{2}$/.test(result)) throw new HttpError(422, 'Requested delivery date must use YYYY-MM-DD.');
  return result;
}

function items(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 25) throw new HttpError(422, 'Add between one and 25 products.');
  return input.map((item, index) => {
    const productName = bounded(item?.productName, `Product ${index + 1} name`, 160);
    const description = bounded(item?.description, `Product ${index + 1} description`, 500, false);
    const quantity = Number(item?.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) throw new HttpError(422, `Product ${index + 1} quantity is invalid.`);
    const productPriceKobo = money(item?.productPriceKobo, `Product ${index + 1} price`);
    return {productName, description, quantity, productPriceKobo, lineTotalKobo: quantity * productPriceKobo};
  });
}

function orderFromRow(row, itemRows = [], communicationRows = []) {
  if (!row) return null;
  return {
    id: row.id, vendorId: row.vendor_id, businessName: row.business_name || null, vendorPhone: row.vendor_phone || '',
    orderReference: row.order_reference, status: row.status, version: Number(row.version),
    customer: {name: row.customer_name, phone: row.customer_phone, whatsapp: row.customer_whatsapp},
    delivery: {state: row.delivery_state, city: row.delivery_city, address: row.delivery_address, landmark: row.delivery_landmark, instructions: row.delivery_instructions, requestedDate: row.requested_delivery_date},
    pickupAddress: row.pickup_address,
    payment: {method: row.payment_method, productAmountKobo: Number(row.product_amount_kobo), deliveryFeeKobo: Number(row.delivery_fee_kobo), additionalChargesKobo: Number(row.additional_charges_kobo), prepaidAmountKobo: Number(row.prepaid_amount_kobo), totalPayableKobo: Number(row.total_payable_kobo), amountOutstandingKobo: Number(row.amount_outstanding_kobo), chargesApproved: Boolean(row.charges_approved)},
    shipment: row.shipment_id ? {id: row.shipment_id, trackingNumber: row.tracking_number || null, currentStatus: row.shipment_status || null, assignedStaff: row.assigned_staff_id ? {displayName: row.assigned_staff_name || null, registrationNumber: row.assigned_staff_registration || null} : null} : null,
    items: itemRows.map(item => ({productName: item.product_name, description: item.description, quantity: Number(item.quantity), productPriceKobo: Number(item.product_price_kobo), lineTotalKobo: Number(item.line_total_kobo)})),
    communications: communicationRows.map(item => ({channel: item.channel, outcome: item.outcome, messageText: item.message_text, createdAt: item.created_at})),
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

async function loadOrder(db, id, scope = null) {
  const scopeSql = scope ? ' AND o.vendor_id = ?' : '';
  const bindings = scope ? [id, scope] : [id];
  const row = await db.prepare(`SELECT o.*, v.business_name, v.phone AS vendor_phone, s.tracking_number, s.current_status AS shipment_status,
      s.assigned_staff_id, assigned.display_name AS assigned_staff_name, assigned.registration_number AS assigned_staff_registration
    FROM vendor_orders o JOIN vendor_accounts v ON v.id = o.vendor_id
    LEFT JOIN shipments s ON s.id = o.shipment_id LEFT JOIN staff_accounts assigned ON assigned.id = s.assigned_staff_id WHERE o.id = ?${scopeSql}`)
    .bind(...bindings).first();
  if (!row) return null;
  const result = await db.prepare('SELECT product_name, description, quantity, product_price_kobo, line_total_kobo FROM vendor_order_items WHERE order_id = ? ORDER BY rowid').bind(id).all();
  const communications = await db.prepare('SELECT channel, outcome, message_text, created_at FROM vendor_order_communications WHERE order_id=? ORDER BY created_at DESC').bind(id).all();
  return orderFromRow(row, result.results || [], communications.results || []);
}

export function validateVendorOrderInput(input, {allowCharges = false} = {}) {
  const customerName = bounded(input?.customerName, 'Customer name', 120);
  const customerPhone = phone(input?.customerPhone, 'Customer telephone');
  const customerWhatsapp = phone(input?.customerWhatsapp, 'Customer WhatsApp number', false);
  const deliveryState = bounded(input?.deliveryState, 'Delivery state', 80);
  const deliveryCity = bounded(input?.deliveryCity, 'Delivery city', 100);
  const deliveryAddress = bounded(input?.deliveryAddress, 'Delivery address', 300);
  const deliveryLandmark = bounded(input?.deliveryLandmark, 'Delivery landmark', 180, false);
  const deliveryInstructions = bounded(input?.deliveryInstructions, 'Delivery instructions', 500, false);
  const pickupAddress = bounded(input?.pickupAddress, 'Pickup address', 300);
  const paymentMethod = bounded(input?.paymentMethod, 'Payment method', 40);
  if (!PAYMENT_METHODS.has(paymentMethod)) throw new HttpError(422, 'Choose a supported payment method.');
  const requestedDeliveryDate = date(input?.requestedDeliveryDate);
  const orderReference = bounded(input?.vendorOrderReference, 'Vendor order reference', 80);
  const idempotencyKey = bounded(input?.idempotencyKey, 'Idempotency key', 120);
  const productItems = items(input?.items);
  const productAmountKobo = productItems.reduce((sum, item) => sum + item.lineTotalKobo, 0);
  const deliveryFeeKobo = allowCharges ? money(input?.deliveryFeeKobo, 'Delivery fee') : 0;
  const additionalChargesKobo = allowCharges ? money(input?.additionalChargesKobo, 'Additional charges', {required: false}) : 0;
  const prepaidAmountKobo = money(input?.prepaidAmountKobo, 'Prepaid amount', {required: false});
  if (prepaidAmountKobo > productAmountKobo + deliveryFeeKobo + additionalChargesKobo) throw new HttpError(422, 'Prepaid amount cannot exceed the total payable amount.');
  const totalPayableKobo = productAmountKobo + deliveryFeeKobo + additionalChargesKobo;
  return {customerName, customerPhone, customerWhatsapp, deliveryState, deliveryCity, deliveryAddress, deliveryLandmark, deliveryInstructions, pickupAddress, paymentMethod, requestedDeliveryDate, orderReference, idempotencyKey, items: productItems, productAmountKobo, deliveryFeeKobo, additionalChargesKobo, prepaidAmountKobo, totalPayableKobo, amountOutstandingKobo: totalPayableKobo - prepaidAmountKobo};
}

export async function createVendorOrder(db, member, input, options = {}) {
  const values = validateVendorOrderInput(input);
  const existing = await db.prepare('SELECT id FROM vendor_orders WHERE vendor_id = ? AND idempotency_key = ?').bind(member.vendorId, values.idempotencyKey).first();
  if (existing) return {created: false, order: await loadOrder(db, existing.id, member.vendorId)};
  const id = crypto.randomUUID(); const now = new Date().toISOString(); const reference = `VO-${crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
  const statements = [db.prepare(`INSERT INTO vendor_orders(
    id, vendor_id, order_reference, idempotency_key, status, customer_name, customer_phone, customer_whatsapp,
    delivery_state, delivery_city, delivery_address, delivery_landmark, delivery_instructions, pickup_address,
    requested_delivery_date, payment_method, product_amount_kobo, delivery_fee_kobo, additional_charges_kobo,
    prepaid_amount_kobo, total_payable_kobo, amount_outstanding_kobo, charges_approved, version, created_at, updated_at)
    VALUES(?,?,?,?,'Submitted',?,?,?,?,?,?,?,?,?,?,?, ?,0,0,?,?,?,0,1,?,?)`).bind(
      id, member.vendorId, reference, values.idempotencyKey, values.customerName, values.customerPhone, values.customerWhatsapp,
      values.deliveryState, values.deliveryCity, values.deliveryAddress, values.deliveryLandmark, values.deliveryInstructions,
      values.pickupAddress, values.requestedDeliveryDate, values.paymentMethod, values.productAmountKobo,
      values.prepaidAmountKobo, values.productAmountKobo, Math.max(values.productAmountKobo - values.prepaidAmountKobo, 0), now, now),
    db.prepare(`INSERT INTO vendor_order_history(id, order_id, from_status, to_status, actor_type, actor_user_id, note, created_at)
      VALUES(?,?,NULL,'Submitted','vendor',?,?,?)`).bind(crypto.randomUUID(), id, member.userId || null, '', now)];
  for (const item of values.items) statements.push(db.prepare(`INSERT INTO vendor_order_items(id, order_id, product_name, description, quantity, product_price_kobo, line_total_kobo) VALUES(?,?,?,?,?,?,?)`).bind(crypto.randomUUID(), id, item.productName, item.description, item.quantity, item.productPriceKobo, item.lineTotalKobo));
  try { await db.batch(statements); } catch (caught) {
    if (/unique/i.test(String(caught?.message))) {
      const raced = await db.prepare('SELECT id FROM vendor_orders WHERE vendor_id = ? AND idempotency_key = ?').bind(member.vendorId, values.idempotencyKey).first();
      if (raced) return {created: false, order: await loadOrder(db, raced.id, member.vendorId)};
    }
    throw caught;
  }
  return {created: true, order: await loadOrder(db, id, member.vendorId)};
}

export async function listVendorOrders(db, vendorId, params) {
  const limit = Math.min(50, Math.max(1, Number(params.get('limit') || 20)));
  const offset = Math.max(0, Number(params.get('offset') || 0));
  const status = String(params.get('status') || '').trim();
  if (status && !ORDER_STATUSES.has(status)) throw new HttpError(422, 'Invalid order status.');
  const where = ['o.vendor_id = ?']; const binds = [vendorId];
  if (status) {where.push('o.status = ?'); binds.push(status);}
  const result = await db.prepare(`SELECT o.*, v.business_name, v.phone AS vendor_phone, s.tracking_number, s.current_status AS shipment_status, s.assigned_staff_id, assigned.display_name AS assigned_staff_name, assigned.registration_number AS assigned_staff_registration FROM vendor_orders o JOIN vendor_accounts v ON v.id=o.vendor_id LEFT JOIN shipments s ON s.id=o.shipment_id LEFT JOIN staff_accounts assigned ON assigned.id=s.assigned_staff_id WHERE ${where.join(' AND ')} ORDER BY o.created_at DESC LIMIT ? OFFSET ?`).bind(...binds, limit, offset).all();
  const count = await db.prepare(`SELECT COUNT(*) AS count FROM vendor_orders o WHERE ${where.join(' AND ')}`).bind(...binds).first();
  return {items: (result.results || []).map(row => orderFromRow(row)), total: Number(count?.count || 0), page: {limit, offset, hasMore: offset + (result.results || []).length < Number(count?.count || 0)}};
}

export async function listAdminVendorOrders(db, params) {
  const limit = Math.min(50, Math.max(1, Number(params.get('limit') || 20))); const offset = Math.max(0, Number(params.get('offset') || 0));
  const status = String(params.get('status') || '').trim();
  if (status && !ORDER_STATUSES.has(status)) throw new HttpError(422, 'Invalid order status.');
  const where = ['1=1']; const binds = [];
  if (status) {where.push('o.status = ?'); binds.push(status);}
  const result = await db.prepare(`SELECT o.*, v.business_name, v.phone AS vendor_phone, s.tracking_number, s.current_status AS shipment_status, s.assigned_staff_id, assigned.display_name AS assigned_staff_name, assigned.registration_number AS assigned_staff_registration FROM vendor_orders o JOIN vendor_accounts v ON v.id=o.vendor_id LEFT JOIN shipments s ON s.id=o.shipment_id LEFT JOIN staff_accounts assigned ON assigned.id=s.assigned_staff_id WHERE ${where.join(' AND ')} ORDER BY o.created_at ASC LIMIT ? OFFSET ?`).bind(...binds, limit, offset).all();
  const count = await db.prepare(`SELECT COUNT(*) AS count FROM vendor_orders o WHERE ${where.join(' AND ')}`).bind(...binds).first();
  return {items: (result.results || []).map(row => orderFromRow(row)), total: Number(count?.count || 0), page: {limit, offset, hasMore: offset + (result.results || []).length < Number(count?.count || 0)}};
}

export async function getVendorOrder(db, id, vendorId = null) { return loadOrder(db, id, vendorId); }

function confirmationMessage(order, token, baseUrl) {
  const lines = order.items.map(item => `${item.productName} x${item.quantity}`).join(', ');
  const total = (order.payment.totalPayableKobo / 100).toFixed(2);
  const link = new URL(`/confirm-order/?token=${encodeURIComponent(token)}`, baseUrl).href;
  const text = `Hello ${order.customer.name}, ${order.businessName} has an order for you: ${lines}. Amount payable: NGN ${total}. Confirm or reschedule here: ${link}`;
  const digits = order.customer.whatsapp.replace(/\D/g, '') || order.customer.phone.replace(/\D/g, '');
  return {text, link, whatsappUrl: digits ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : null};
}

export async function prepareCustomerConfirmation(db, orderId, body, actor, baseUrl) {
  const row = await db.prepare('SELECT id, version, status FROM vendor_orders WHERE id = ?').bind(orderId).first();
  if (!row) throw new HttpError(404, 'Vendor order not found.');
  if (!['Submitted','Rescheduled'].includes(row.status)) throw new HttpError(409, 'This order is not ready for customer confirmation.');
  if (!Number.isInteger(Number(body.expectedVersion)) || Number(body.expectedVersion) !== Number(row.version)) throw new HttpError(409, 'The order changed. Reload before preparing confirmation.');
  const charges = money(body.deliveryFeeKobo, 'Delivery fee'); const additional = money(body.additionalChargesKobo, 'Additional charges', {required: false});
  const order = await loadOrder(db, orderId); const total = order.payment.productAmountKobo + charges + additional; const outstanding = Math.max(total - order.payment.prepaidAmountKobo, 0);
  const rawToken = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, ''); const tokenHash = await (async()=>{const d=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(rawToken));return [...new Uint8Array(d)].map(b=>b.toString(16).padStart(2,'0')).join('');})();
  const now = new Date().toISOString(); const expiry = Date.now() + 48 * 60 * 60 * 1000; const nextVersion = Number(row.version) + 1;
  const results = await db.batch([
    db.prepare(`UPDATE vendor_orders SET status='Awaiting customer confirmation', delivery_fee_kobo=?, additional_charges_kobo=?, total_payable_kobo=?, amount_outstanding_kobo=?, charges_approved=1, version=version+1, updated_at=? WHERE id=? AND status=? AND version=?`).bind(charges, additional, total, outstanding, now, orderId, row.status, row.version),
    db.prepare(`INSERT INTO vendor_confirmation_tokens(token_hash, order_id, expires_at, created_at) VALUES(?,?,?,?)`).bind(tokenHash, orderId, expiry, now),
    db.prepare(`INSERT INTO vendor_order_history(id,order_id,from_status,to_status,actor_type,actor_staff_id,note,created_at) VALUES(?,?,?,'Awaiting customer confirmation','staff',?,?,?)`).bind(crypto.randomUUID(), orderId, row.status, actor.id, 'Charges approved; confirmation link generated', now),
    db.prepare(`INSERT INTO administrative_audit_records(id,actor_subject,actor_email,actor_staff_id,actor_role,action,resource_type,resource_id,request_id,details_json,created_at) VALUES(?,?,?,?,?,'vendor.order_confirmation_prepared','vendor_order',?,?,?,?)`).bind(crypto.randomUUID(), actor.subject, actor.email, actor.id, actor.role, orderId, null, JSON.stringify({version: nextVersion}), now),
  ]);
  if (Number(results[0]?.meta?.changes || 0) !== 1) throw new HttpError(409, 'The order changed. Reload before preparing confirmation.');
  const updated = await loadOrder(db, orderId); return {order: updated, confirmation: confirmationMessage(updated, rawToken, baseUrl)};
}

export async function getCustomerConfirmation(db, rawToken) {
  const digest = await (async()=>{const d=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(rawToken)));return [...new Uint8Array(d)].map(b=>b.toString(16).padStart(2,'0')).join('');})();
  const row = await db.prepare(`SELECT t.expires_at, t.consumed_at, o.id AS order_id, o.order_reference, o.status, o.customer_name,
      o.product_amount_kobo, o.delivery_fee_kobo, o.additional_charges_kobo, o.total_payable_kobo, v.business_name
    FROM vendor_confirmation_tokens t JOIN vendor_orders o ON o.id=t.order_id
    JOIN vendor_accounts v ON v.id=o.vendor_id WHERE t.token_hash=?`).bind(digest).first();
  if (!row || row.consumed_at || Number(row.expires_at) <= Date.now()) throw new HttpError(404, 'This confirmation link is unavailable.');
  const items = await db.prepare('SELECT product_name, description, quantity, line_total_kobo FROM vendor_order_items WHERE order_id=? ORDER BY rowid').bind(row.order_id).all();
  return {orderReference: row.order_reference, status: row.status, customerName: row.customer_name, businessName: row.business_name,
    items: (items.results || []).map(item => ({productName: item.product_name, description: item.description, quantity: Number(item.quantity), lineTotalKobo: Number(item.line_total_kobo)})),
    payment: {productAmountKobo: Number(row.product_amount_kobo), deliveryFeeKobo: Number(row.delivery_fee_kobo), additionalChargesKobo: Number(row.additional_charges_kobo), totalPayableKobo: Number(row.total_payable_kobo)}};
}

export async function respondToCustomerConfirmation(db, rawToken, action, note = '') {
  if (!['confirm','decline','reschedule'].includes(action)) throw new HttpError(422, 'Choose confirm, decline or reschedule.');
  const digest = await (async()=>{const d=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(rawToken)));return [...new Uint8Array(d)].map(b=>b.toString(16).padStart(2,'0')).join('');})();
  const row = await db.prepare(`SELECT t.token_hash, t.order_id, t.expires_at, t.consumed_at, o.version, o.status FROM vendor_confirmation_tokens t JOIN vendor_orders o ON o.id=t.order_id WHERE t.token_hash=?`).bind(digest).first();
  if (!row || row.consumed_at || Number(row.expires_at) <= Date.now()) throw new HttpError(410, 'This confirmation link is expired or has already been used.');
  const nextStatus = action === 'confirm' ? 'Confirmed' : action === 'decline' ? 'Cancelled' : 'Rescheduled'; const now = new Date().toISOString();
  const results = await db.batch([
    db.prepare('UPDATE vendor_confirmation_tokens SET consumed_at=? WHERE token_hash=? AND consumed_at IS NULL AND expires_at > ?').bind(Date.now(), digest, Date.now()),
    db.prepare(`UPDATE vendor_orders SET status=?, version=version+1, updated_at=? WHERE id=? AND version=? AND status='Awaiting customer confirmation'`).bind(nextStatus, now, row.order_id, row.version),
    db.prepare(`INSERT INTO vendor_order_history(id,order_id,from_status,to_status,actor_type,note,created_at) SELECT ?,id,'Awaiting customer confirmation',?,'customer',?,? FROM vendor_orders WHERE id=? AND status=? AND version=?`).bind(crypto.randomUUID(), nextStatus, bounded(note, 'Note', 300, false), now, row.order_id, nextStatus, Number(row.version)+1),
  ]);
  if (Number(results[0]?.meta?.changes || 0) !== 1 || Number(results[1]?.meta?.changes || 0) !== 1) throw new HttpError(409, 'This confirmation was already processed.');
  return {status: nextStatus};
}

export async function approveVendorDispatch(db, orderId, expectedVersion, actor) {
  const now = new Date().toISOString(); const row = await db.prepare('SELECT status, version FROM vendor_orders WHERE id=?').bind(orderId).first();
  if (!row || row.status !== 'Confirmed') throw new HttpError(409, 'Only a confirmed vendor order can be approved for dispatch.');
  if (Number(row.version) !== Number(expectedVersion)) throw new HttpError(409, 'The order changed. Reload before dispatch approval.');
  const results = await db.batch([
    db.prepare(`UPDATE vendor_orders SET status='Ready for dispatch',version=version+1,updated_at=? WHERE id=? AND status='Confirmed' AND version=?`).bind(now, orderId, expectedVersion),
    db.prepare(`INSERT INTO vendor_order_history(id,order_id,from_status,to_status,actor_type,actor_staff_id,note,created_at) SELECT ?,id,'Confirmed','Ready for dispatch','staff',?,?,? FROM vendor_orders WHERE id=? AND status='Ready for dispatch' AND version=?`).bind(crypto.randomUUID(), actor.id, 'Dispatch approved', now, orderId, Number(expectedVersion)+1),
  ]);
  if (Number(results[0]?.meta?.changes || 0) !== 1) throw new HttpError(409, 'The order changed. Reload before dispatch approval.');
  return loadOrder(db, orderId);
}

export async function convertVendorOrder(db, orderId, expectedVersion, input, actor, requestId = null) {
  const order = await loadOrder(db, orderId);
  if (!order || order.status !== 'Ready for dispatch' || order.shipment) throw new HttpError(409, 'Only a current ready-for-dispatch order can become a shipment.');
  if (Number(order.version) !== Number(expectedVersion)) throw new HttpError(409, 'The order changed. Reload before conversion.');
  const publicItemSummary = bounded(input?.publicItemSummary, 'Public item summary', 160);
  const originPublic = bounded(input?.originPublic, 'Public pickup summary', 120);
  const destinationPublic = bounded(input?.destinationPublic, 'Public destination summary', 120);
  const publicNote = bounded(input?.publicNote, 'Public note', 300, false);
  const shipmentValues = validateCreateShipment({
    senderName: order.businessName || 'Vendor', senderEmail: '', senderPhone: order.vendorPhone,
    receiverName: order.customer.name, receiverEmail: '', receiverPhone: order.customer.phone,
    originAddress: order.pickupAddress, originPublic, destinationAddress: order.delivery.address,
    destinationPublic, itemDescription: order.items.map(item => `${item.productName} x${item.quantity}`).join('; '),
    publicItemSummary, estimatedDeliveryDate: input?.estimatedDeliveryDate || order.delivery.requestedDate,
    internalNotes: `Vendor order ${order.orderReference}`, publicNote,
  });
  const shipmentId = crypto.randomUUID(); const historyId = crypto.randomUUID(); const now = new Date().toISOString();
  const trackingNumber = normalizeTrackingNumber(createTrackingNumber()); const nextVersion = Number(order.version) + 1;
  const results = await db.batch([
    db.prepare(`INSERT INTO shipments(id,tracking_number,sender_name,sender_email,sender_phone,receiver_name,receiver_email,receiver_phone,origin_address,origin_public,destination_address,destination_public,item_description,public_item_summary,current_status,estimated_delivery_date,internal_notes,version,created_at,updated_at,last_status_event_id)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,'Registered',?,?,1,?,?,? FROM vendor_orders
      WHERE id=? AND status='Ready for dispatch' AND version=? AND shipment_id IS NULL`)
      .bind(shipmentId, trackingNumber, shipmentValues.senderName, shipmentValues.senderEmail, shipmentValues.senderPhone, shipmentValues.receiverName, shipmentValues.receiverEmail, shipmentValues.receiverPhone, shipmentValues.originAddress, shipmentValues.originPublic, shipmentValues.destinationAddress, shipmentValues.destinationPublic, shipmentValues.itemDescription, shipmentValues.publicItemSummary, shipmentValues.estimatedDeliveryDate, shipmentValues.internalNotes, now, now, historyId, orderId, expectedVersion),
    db.prepare(`UPDATE vendor_orders SET shipment_id=?, version=version+1, updated_at=? WHERE id=? AND status='Ready for dispatch' AND version=? AND shipment_id IS NULL`).bind(shipmentId, now, orderId, expectedVersion),
    db.prepare(`INSERT INTO shipment_status_history(id,shipment_id,status,public_location,public_note,internal_note,occurred_at,created_at,created_by_subject,created_by_email)
      SELECT ?,id,'Registered',?,?, '',?,?,?,? FROM shipments WHERE id=?`).bind(historyId, shipmentValues.originPublic, shipmentValues.publicNote, now, now, actor.subject, actor.email, shipmentId),
    db.prepare(`INSERT INTO administrative_audit_records(id,actor_subject,actor_email,actor_staff_id,actor_role,action,resource_type,resource_id,request_id,details_json,created_at)
      SELECT ?,?,?,?,?, 'vendor.order_converted','shipment',?,?,?,? FROM shipments WHERE id=?`).bind(crypto.randomUUID(), actor.subject, actor.email, actor.id, actor.role, shipmentId, requestId, JSON.stringify({orderId, orderReference: order.orderReference, trackingNumber}), now, shipmentId),
    db.prepare(`INSERT INTO vendor_order_history(id,order_id,from_status,to_status,actor_type,actor_staff_id,note,created_at)
      SELECT ?,id,'Ready for dispatch','Ready for dispatch','staff',?,'Shipment created',? FROM vendor_orders WHERE id=? AND shipment_id=?`).bind(crypto.randomUUID(), actor.id, now, orderId, shipmentId),
  ]);
  if (Number(results[0]?.meta?.changes || 0) !== 1 || Number(results[1]?.meta?.changes || 0) !== 1) throw new HttpError(409, 'The order changed. Reload before conversion.');
  return {trackingNumber, order: await loadOrder(db, orderId)};
}

export function parseCsv(text) {
  const raw = String(text || ''); if (raw.length > 1_000_000) throw new HttpError(413, 'CSV file is too large.');
  const lines = raw.replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim());
  if (lines.length < 2 || lines.length > 501) throw new HttpError(422, 'CSV must contain a header and between one and 500 rows.');
  const parseLine = line => {const out=[]; let field=''; let quoted=false; for(let i=0;i<line.length;i++){const ch=line[i]; if(ch==='"' && line[i+1]==='"'){field+='"';i++;continue;} if(ch==='"'){quoted=!quoted;continue;} if(ch===',' && !quoted){out.push(field.trim());field='';continue;} field+=ch;} if(quoted) throw new HttpError(422,'CSV contains an unclosed quoted field.'); out.push(field.trim()); return out;};
  const headers = parseLine(lines[0]).map(value => value.toLowerCase()); const required = ['vendororderreference','customername','customerphone','deliverystate','deliverycity','deliveryaddress','pickupaddress','paymentmethod','productname','quantity','productpricekobo'];
  if (required.some(header => !headers.includes(header))) throw new HttpError(422, 'CSV is missing a required column.');
  return lines.slice(1).map((line,index)=>{const values=parseLine(line); const row={}; headers.forEach((header,i)=>{row[header]=values[i] || '';}); row.rowNumber=index+2; return row;});
}
