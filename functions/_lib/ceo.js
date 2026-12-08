import {HttpError} from './http.js';
import {listAuditRecords} from './staff.js';
import {listDispatchWorkers} from './admin-portal.js';
import {optionalIsoDateTime, optionalText, parsePagination, validateDateRange} from './query.js';
import {getFinancialOverview} from './finance.js';

const TERMINAL = ['Delivered', 'Cancelled', 'Returned'];
const SENSITIVE = /password|secret|token|cookie|authorization|api.?key/i;

export async function tableExists(db, table) {
  const row = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(table).first();
  return row?.name === table;
}

function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !SENSITIVE.test(key)).map(([key, item]) => [key, redact(item)]));
}

function parseDetails(value) {
  try { return redact(JSON.parse(value || '{}')); } catch { return {}; }
}

async function recentActivity(db, limit = 10) {
  const rows = await db.prepare(`SELECT id, actor_staff_id, actor_subject, actor_email, actor_role, action,
    resource_type, resource_id, request_id, details_json, created_at
    FROM administrative_audit_records ORDER BY created_at DESC LIMIT ?`).bind(limit).all();
  return (rows.results || []).map(row => ({id: row.id, actor: {staffId: row.actor_staff_id, subject: row.actor_subject, email: row.actor_email, role: row.actor_role}, action: row.action, resourceType: row.resource_type, resourceId: row.resource_id, requestId: row.request_id, details: parseDetails(row.details_json), createdAt: row.created_at}));
}

async function count(db, sql, bindings = []) { const row = await db.prepare(sql).bind(...bindings).first(); return Number(row?.count || 0); }

export async function getCeoOverview(db, filters = {}) {
  const from = optionalIsoDateTime(filters.from, 'From');
  const to = optionalIsoDateTime(filters.to, 'To', {endOfDay: true});
  validateDateRange(from, to);
  const rangeClauses = [];
  const rangeBindings = [];
  if (from) { rangeClauses.push('created_at >= ?'); rangeBindings.push(from); }
  if (to) { rangeClauses.push('created_at <= ?'); rangeBindings.push(to); }
  const shipmentCount = (extra = '') => {
    const clauses = [extra, ...rangeClauses].filter(Boolean).join(' AND ') || '1=1';
    return count(db, `SELECT COUNT(*) AS count FROM shipments WHERE ${clauses}`, rangeBindings);
  };
  const vendorReady = await tableExists(db, 'vendor_orders');
  const [totalShipments, activeDeliveries, completedDeliveries, failedDeliveries, dailyOrders, weeklyOrders, monthlyOrders,
    riders, activeRiders, unassigned, pendingAcknowledgements, openIssues, recent, vendorCounts, vendorTotalOrders, confirmations, selectedRangeOrders] = await Promise.all([
    shipmentCount(),
    shipmentCount("current_status NOT IN ('Delivered','Cancelled','Returned')"),
    shipmentCount("current_status='Delivered'"),
    shipmentCount("current_status IN ('Cancelled','Returned')"),
    count(db, "SELECT COUNT(*) AS count FROM shipments WHERE created_at >= datetime('now','-1 day')"),
    count(db, "SELECT COUNT(*) AS count FROM shipments WHERE created_at >= datetime('now','-7 days')"),
    count(db, "SELECT COUNT(*) AS count FROM shipments WHERE created_at >= datetime('now','-30 days')"),
    count(db, "SELECT COUNT(*) AS count FROM staff_accounts WHERE role='Field Staff'"),
    count(db, "SELECT COUNT(*) AS count FROM staff_accounts WHERE role='Field Staff' AND active=1"),
    count(db, "SELECT COUNT(*) AS count FROM shipments WHERE assigned_staff_id IS NULL AND current_status NOT IN ('Delivered','Cancelled','Returned')"),
    count(db, "SELECT COUNT(*) AS count FROM shipments WHERE assigned_staff_id IS NOT NULL AND assignment_acknowledged_at IS NULL AND current_status NOT IN ('Delivered','Cancelled','Returned')"),
    count(db, `SELECT COUNT(*) AS count FROM shipment_delivery_issues issues WHERE NOT EXISTS (SELECT 1 FROM shipment_delivery_issue_resolutions resolutions WHERE resolutions.issue_id=issues.id)`),
    recentActivity(db),
    vendorReady ? Promise.all([count(db, 'SELECT COUNT(*) AS count FROM vendor_accounts'), count(db, "SELECT COUNT(*) AS count FROM vendor_accounts WHERE status IN ('Approved','Active')" )]) : Promise.resolve([0, 0]),
    vendorReady ? count(db, 'SELECT COUNT(*) AS count FROM vendor_orders') : Promise.resolve(0),
    vendorReady ? count(db, "SELECT COUNT(*) AS count FROM vendor_orders WHERE status IN ('Confirmed','Ready for dispatch','Assigned','Accepted by rider','Collected','In transit','Delivered','Failed delivery','Returning','Returned')") : Promise.resolve(0),
    from || to ? shipmentCount() : Promise.resolve(null),
  ]);
  const terminal = completedDeliveries + failedDeliveries;
  const alerts = [];
  if (unassigned) alerts.push({type:'unassigned_shipments', severity:'warning', count:unassigned});
  if (pendingAcknowledgements) alerts.push({type:'pending_acknowledgements', severity:'warning', count:pendingAcknowledgements});
  if (openIssues) alerts.push({type:'open_delivery_issues', severity:'critical', count:openIssues});
  const financials = await getFinancialOverview(db, filters);
  return {
    shipments: {total: totalShipments, active: activeDeliveries, completed: completedDeliveries, failed: failedDeliveries, orders: {daily: dailyOrders, weekly: weeklyOrders, monthly: monthlyOrders, range: selectedRangeOrders}},
    riders: {registered: riders, active: activeRiders},
    vendors: {registered: vendorCounts[0], active: vendorCounts[1]},
    customerConfirmation: {available: vendorReady, confirmed: confirmations, rate: vendorReady && vendorTotalOrders ? Number((confirmations / vendorTotalOrders * 100).toFixed(1)) : null},
    deliverySuccess: {available: terminal > 0, delivered: completedDeliveries, terminal, rate: terminal ? Number((completedDeliveries / terminal * 100).toFixed(1)) : null},
    issues: {open: openIssues},
    alerts,
    recentActivity: recent,
    financials,
    dispatch: {unassignedActive: unassigned, pendingAcknowledgements},
  };
}

export async function listCeoOperations(db, searchParams) {
  const {page, limit, offset} = parsePagination(searchParams, {defaultLimit: 20, maxLimit: 50});
  const workers = await listDispatchWorkers(db, new URLSearchParams({limit: String(limit), page: String(page)}));
  const shipments = await db.prepare(`SELECT s.tracking_number, s.current_status, s.origin_public, s.destination_public,
    s.assignment_acknowledged_at, s.updated_at, staff.display_name AS staff_name, staff.registration_number
    FROM shipments s LEFT JOIN staff_accounts staff ON staff.id=s.assigned_staff_id
    ORDER BY s.updated_at DESC LIMIT ? OFFSET ?`).bind(limit, offset).all();
  const requests = [];
  if (await tableExists(db, 'guest_delivery_requests')) {
    const rows = await db.prepare(`SELECT id, sender_name, receiver_name, form_source, status, notification_email_status, created_at, updated_at
      FROM guest_delivery_requests ORDER BY created_at DESC LIMIT ? OFFSET ?`).bind(limit, offset).all();
    requests.push(...(rows.results || []).map(row => ({source:'guest', id:row.id, senderName:row.sender_name, receiverName:row.receiver_name, formSource:row.form_source, status:row.status, notificationStatus:row.notification_email_status, createdAt:row.created_at, updatedAt:row.updated_at})));
  }
  if (await tableExists(db, 'customer_delivery_requests')) {
    const rows = await db.prepare(`SELECT id, sender_name, receiver_name, status, created_at, updated_at FROM customer_delivery_requests ORDER BY created_at DESC LIMIT ? OFFSET ?`).bind(limit, offset).all();
    requests.push(...(rows.results || []).map(row => ({source:'customer', id:row.id, senderName:row.sender_name, receiverName:row.receiver_name, status:row.status, createdAt:row.created_at, updatedAt:row.updated_at})));
  }
  let vendorOrders = [];
  if (await tableExists(db, 'vendor_orders')) {
    const rows = await db.prepare(`SELECT o.order_reference, o.status, o.customer_name, o.updated_at, v.business_name, s.tracking_number
      FROM vendor_orders o JOIN vendor_accounts v ON v.id=o.vendor_id LEFT JOIN shipments s ON s.id=o.shipment_id ORDER BY o.updated_at DESC LIMIT ? OFFSET ?`).bind(limit, offset).all();
    vendorOrders = (rows.results || []).map(row => ({orderReference:row.order_reference, status:row.status, customerName:row.customer_name, businessName:row.business_name, trackingNumber:row.tracking_number || null, updatedAt:row.updated_at}));
  }
  return {page, limit, requests: requests.slice(0, limit), shipments: (shipments.results || []).map(row => ({trackingNumber:row.tracking_number,status:row.current_status,origin:row.origin_public,destination:row.destination_public,acknowledgedAt:row.assignment_acknowledged_at,assignedStaff:row.staff_name ? {displayName:row.staff_name,registrationNumber:row.registration_number || null} : null,updatedAt:row.updated_at})), riders: workers.items, vendorOrders};
}

export async function listCeoActivity(db, searchParams) {
  const result = await listAuditRecords(db, searchParams);
  return {...result, items: result.items.map(item => ({...item, details: redact(item.details)}))};
}
