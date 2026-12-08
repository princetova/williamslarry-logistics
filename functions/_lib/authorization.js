import {HttpError} from './http.js';

export const STAFF_ROLES = Object.freeze(['Owner', 'Admin', 'Receptionist', 'Field Staff']);

export const ROLE_PERMISSIONS = Object.freeze({
  Owner: Object.freeze([
    'staff.manage', 'audit.view', 'shipments.create', 'shipments.read.all',
    'shipments.status.all', 'shipments.assign', 'stats.all', 'finance.view',
    'finance.reconcile', 'finance.prepare',
  ]),
  Receptionist: Object.freeze([
    'shipments.create', 'shipments.read.all', 'shipments.status.all',
    'shipments.assign', 'stats.all',
  ]),
  Admin: Object.freeze([
    'shipments.create', 'shipments.read.all', 'shipments.status.all',
    'shipments.assign', 'stats.all', 'staff.manage.operational',
    'finance.view', 'finance.reconcile', 'finance.prepare',
  ]),
  CEO: Object.freeze([
    'staff.manage', 'audit.view', 'shipments.create', 'shipments.read.all',
    'shipments.status.all', 'shipments.assign', 'stats.all', 'finance.view',
    'finance.reconcile', 'finance.prepare',
  ]),
  'Field Staff': Object.freeze([
    'shipments.read.assigned', 'shipments.status.assigned', 'stats.assigned',
  ]),
});

function staffFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    subject: row.access_subject,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    active: Boolean(row.active),
    version: Number(row.version),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function resolveStaffIdentity(db, accessIdentity) {
  if (!accessIdentity?.subject) throw new HttpError(401, 'Administrative authentication is required.');
  let row = await db.prepare(`SELECT id, access_subject, email, display_name, role, active,
    version, created_at, updated_at FROM staff_accounts WHERE access_subject = ?`)
    .bind(accessIdentity.subject).first();
  let resolvedSubject = row?.access_subject || null;
  if (!row || !Number(row.active)) {
    // Identity corrections never rewrite an immutable staff row. A verified
    // subject may be mapped to the surviving account through an append-only
    // alias created by the owner correction workflow.
    try {
      const alias = await db.prepare(`SELECT staff_id FROM staff_identity_aliases
        WHERE access_subject = ? AND revoked_at IS NULL`).bind(accessIdentity.subject).first();
      if (alias) {
        const canonical = await db.prepare(`SELECT id, access_subject, email, display_name, role, active,
          version, created_at, updated_at FROM staff_accounts WHERE id = ?`).bind(alias.staff_id).first();
        if (canonical) {
          row = canonical;
          resolvedSubject = accessIdentity.subject;
        }
      }
    } catch {
      // The additive correction migration may not exist on older local stores.
    }
  }
  if (!row) throw new HttpError(403, 'This staff identity has not been activated.');
  const staff = staffFromRow(row);
  try {
    const registration = await db.prepare('SELECT registration_number FROM staff_accounts WHERE id = ?')
      .bind(staff.id).first();
    staff.registrationNumber = registration?.registration_number || null;
  } catch {
    // The additive registration migration may not exist in older local stores.
    staff.registrationNumber = null;
  }
  if (!staff.active) throw new HttpError(403, 'This staff account is deactivated.');
  if (resolvedSubject) staff.subject = resolvedSubject;
  return staff;
}

export function permissionsForRole(role) {
  return ROLE_PERMISSIONS[role] || [];
}

export function hasPermission(staff, permission) {
  return permissionsForRole(staff?.role).includes(permission);
}

export function requirePermission(staff, permission) {
  if (!hasPermission(staff, permission)) {
    throw new HttpError(403, 'You do not have permission to perform this action.');
  }
}

export function requireStaffManagement(staff) {
  if (!hasPermission(staff, 'staff.manage') && !hasPermission(staff, 'staff.manage.operational')) {
    throw new HttpError(403, 'You do not have permission to manage staff accounts.');
  }
}

export function requireRole(staff, allowedRoles) {
  const executiveOwnerAuthority = staff?.kind === 'executive' && staff?.role === 'CEO' && allowedRoles?.includes('Owner');
  if (!Array.isArray(allowedRoles) || (!allowedRoles.includes(staff?.role) && !executiveOwnerAuthority)) {
    throw new HttpError(403, 'This staff role cannot access this portal.');
  }
}

export function shipmentScope(staff) {
  if (hasPermission(staff, 'shipments.read.all')) return {kind: 'all'};
  if (hasPermission(staff, 'shipments.read.assigned')) return {kind: 'assigned', staffId: staff.id};
  throw new HttpError(403, 'You do not have permission to view shipments.');
}

export async function requireShipmentAccess(db, staff, trackingNumber, action = 'read') {
  const allPermission = action === 'status' ? 'shipments.status.all' : 'shipments.read.all';
  const assignedPermission = action === 'status' ? 'shipments.status.assigned' : 'shipments.read.assigned';
  if (hasPermission(staff, allPermission)) return;
  if (!hasPermission(staff, assignedPermission)) {
    throw new HttpError(403, 'You do not have permission to access this shipment.');
  }
  const tracking = String(trackingNumber || '').trim().toUpperCase();
  const row = await db.prepare(`SELECT 1 AS allowed FROM shipments
    WHERE tracking_number = ? AND assigned_staff_id = ?`).bind(tracking, staff.id).first();
  if (!row) throw new HttpError(403, 'You do not have permission to access this shipment.');
}

export function publicStaff(staff) {
  return {
    id: staff.id,
    email: staff.email,
    displayName: staff.displayName,
    registrationNumber: staff.registrationNumber || null,
    role: staff.role,
    active: staff.active,
    version: staff.version,
    permissions: [...permissionsForRole(staff.role)],
  };
}
