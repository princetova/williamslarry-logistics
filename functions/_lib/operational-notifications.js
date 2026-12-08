import {HttpError} from './http.js';

const ACTIONS = new Map([
  ['guest.enquiry_received', ['New customer quote', 'customer', 'high']],
  ['guest.enquiry_notification_updated', ['Customer enquiry updated', 'customer', 'normal']],
  ['guest.delivery_request_converted', ['Customer request converted to shipment', 'customer', 'high']],
  ['customer.delivery_request_created', ['New customer delivery request', 'customer', 'high']],
  ['customer.delivery_request_converted', ['Customer request converted to shipment', 'customer', 'high']],
  ['shipment.created', ['Shipment registered', 'shipment', 'high']],
  ['shipment.assignment_updated', ['Shipment assignment changed', 'dispatch', 'high']],
  ['shipment.assignment_acknowledged', ['Assignment acknowledged', 'dispatch', 'normal']],
  ['shipment.status_updated', ['Shipment progress updated', 'shipment', 'normal']],
  ['shipment.delay_reported', ['Delivery delay reported', 'issue', 'high']],
  ['shipment.delivery_issue_reported', ['Delivery issue reported', 'issue', 'high']],
  ['shipment.delivery_issue_resolved', ['Delivery issue resolved', 'issue', 'normal']],
  ['staff.created', ['Staff account created', 'staff', 'high']],
  ['staff.updated', ['Staff account updated', 'staff', 'normal']],
  ['vendor.created', ['Vendor account created', 'vendor', 'high']],
  ['vendor.approved', ['Vendor invitation approved', 'vendor', 'high']],
  ['vendor.status_changed', ['Vendor status changed', 'vendor', 'high']],
  ['vendor.order_confirmation_prepared', ['Vendor order awaiting confirmation', 'vendor', 'high']],
  ['vendor.order_converted', ['Vendor order converted', 'vendor', 'high']],
  ['vendor.order_communication', ['Vendor order communication recorded', 'vendor', 'normal']],
  ['finance.settlement_prepared', ['Financial approval requested', 'finance', 'high']],
  ['finance.settlement_approved', ['Financial settlement approved', 'finance', 'high']],
]);

function tableName() { return 'operational_notification_reads'; }

export async function notificationsAvailable(db) {
  const row = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(tableName()).first();
  return Boolean(row);
}

function actionMeta(action) {
  const meta = ACTIONS.get(action);
  return meta || ['Operational activity', 'operations', 'normal'];
}

function visibility(recipient) {
  const kind = recipient.kind;
  const id = recipient.id;
  if (!id || !['admin', 'staff', 'vendor', 'ceo'].includes(kind)) throw new HttpError(422, 'Notification recipient is invalid.');
  if (kind === 'staff') {
    return {
      sql: `(
        (a.action = 'shipment.assignment_updated' AND json_extract(a.details_json, '$.assignedStaffId') = ?)
        OR (a.resource_type = 'shipment' AND EXISTS (SELECT 1 FROM shipments s WHERE s.id = a.resource_id AND s.assigned_staff_id = ?))
      )`, binds: [id, id],
    };
  }
  if (kind === 'vendor') {
    return {
      sql: `(a.resource_type = 'vendor_order' AND EXISTS (SELECT 1 FROM vendor_orders vo WHERE vo.id = a.resource_id AND vo.vendor_id = ?))`, binds: [id],
    };
  }
  const roleClause = kind === 'admin' && recipient.role === 'Receptionist'
    ? " AND a.action NOT LIKE 'finance.%'"
    : '';
  return {sql: `a.action NOT LIKE 'customer.%'${roleClause}`, binds: []};
}

function toItem(row, recipient, readAt) {
  const [title, category, priority] = actionMeta(row.action);
  const id = `audit-${row.id}-${recipient.kind}-${recipient.id}`;
  const href = row.resource_type === 'shipment' && row.tracking_number
    ? `/track-shipment.html?tracking=${encodeURIComponent(row.tracking_number)}`
    : row.resource_type === 'vendor_order' && recipient.kind === 'vendor'
      ? `/vendor/?order=${encodeURIComponent(row.resource_id)}`
      : null;
  return {id, title, message: 'A server-confirmed operational event is available.', category, priority,
    href, createdAt: row.created_at, readAt: readAt || null, unread: !readAt};
}

async function queryRows(db, recipient, {page = 1, limit = 20} = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
  const offset = (safePage - 1) * safeLimit;
  const scope = visibility(recipient);
  const result = await db.prepare(`SELECT a.id, a.action, a.resource_type, a.resource_id, a.created_at,
      s.tracking_number,
      r.read_at
    FROM administrative_audit_records a
    LEFT JOIN shipments s ON s.id = a.resource_id AND a.resource_type = 'shipment'
    LEFT JOIN operational_notification_reads r
      ON r.notification_id = ('audit-' || a.id || '-' || ? || '-' || ?)
      AND r.recipient_kind = ? AND r.recipient_id = ?
    WHERE ${scope.sql}
    ORDER BY a.created_at DESC LIMIT ? OFFSET ?`)
    .bind(recipient.kind, recipient.id, recipient.kind, recipient.id, ...scope.binds, safeLimit, offset).all();
  const count = await db.prepare(`SELECT COUNT(*) AS count FROM administrative_audit_records a WHERE ${scope.sql}`).bind(...scope.binds).first('count');
  const unread = await db.prepare(`SELECT COUNT(*) AS count FROM administrative_audit_records a
    LEFT JOIN operational_notification_reads r ON r.notification_id = ('audit-' || a.id || '-' || ? || '-' || ?)
      AND r.recipient_kind = ? AND r.recipient_id = ?
    WHERE ${scope.sql} AND r.read_at IS NULL`).bind(recipient.kind, recipient.id, recipient.kind, recipient.id, ...scope.binds).first('count');
  return {page: safePage, limit: safeLimit, total: Number(count || 0), unreadCount: Number(unread || 0),
    items: (result.results || []).map(row => toItem(row, recipient, row.read_at))};
}

async function auditVisible(db, auditId, recipient) {
  const scope = visibility(recipient);
  return db.prepare(`SELECT a.id FROM administrative_audit_records a WHERE a.id=? AND ${scope.sql}`).bind(auditId, ...scope.binds).first();
}

export async function listOperationalNotifications(db, recipient, params) {
  if (!await notificationsAvailable(db)) throw new HttpError(503, 'Notifications are awaiting the operational migration.');
  return queryRows(db, recipient, params);
}

export async function markOperationalNotificationRead(db, recipient, notificationId) {
  if (!await notificationsAvailable(db)) throw new HttpError(503, 'Notifications are awaiting the operational migration.');
  const match = /^audit-(.+)-(admin|staff|vendor|ceo)-(.+)$/.exec(String(notificationId || ''));
  if (!match || match[2] !== recipient.kind || match[3] !== recipient.id || !await auditVisible(db, match[1], recipient)) throw new HttpError(404, 'Notification not found.');
  await db.prepare(`INSERT OR IGNORE INTO operational_notification_reads(notification_id,recipient_kind,recipient_id,read_at) VALUES(?,?,?,?)`)
    .bind(notificationId, recipient.kind, recipient.id, new Date().toISOString()).run();
  return {ok: true};
}

export async function markAllOperationalNotificationsRead(db, recipient) {
  if (!await notificationsAvailable(db)) throw new HttpError(503, 'Notifications are awaiting the operational migration.');
  const now = new Date().toISOString();
  const scope = visibility(recipient);
  const result = await db.prepare(`INSERT OR IGNORE INTO operational_notification_reads(notification_id,recipient_kind,recipient_id,read_at)
    SELECT ('audit-' || a.id || '-' || ? || '-' || ?), ?, ?, ? FROM administrative_audit_records a
    WHERE ${scope.sql} AND NOT EXISTS (SELECT 1 FROM operational_notification_reads r WHERE r.notification_id = ('audit-' || a.id || '-' || ? || '-' || ?) AND r.recipient_kind = ? AND r.recipient_id = ?)`)
    .bind(recipient.kind, recipient.id, recipient.kind, recipient.id, now, ...scope.binds, recipient.kind, recipient.id, recipient.kind, recipient.id).run();
  return {ok: true, marked: Number(result?.meta?.changes || 0)};
}
