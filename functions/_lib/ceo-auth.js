import {HttpError} from './http.js';
import {requireRole, resolveStaffIdentity} from './authorization.js';

function executiveMode(env) {
  return String(env.CEO_AUTH_MODE || '').trim().toLowerCase() === 'executive';
}

export async function resolveCeoIdentity(db, accessIdentity, env) {
  if (!executiveMode(env)) {
    const staff = await resolveStaffIdentity(db, accessIdentity);
    requireRole(staff, ['Owner']);
    return {kind: 'staff', id: staff.id, staff, subject: staff.subject, email: staff.email,
      displayName: staff.displayName, role: 'Owner'};
  }

  let row;
  try {
    row = await db.prepare(`SELECT id, access_subject, email, display_name, role, active,
      version, created_at, updated_at FROM executive_identities WHERE access_subject = ?`)
      .bind(accessIdentity?.subject).first();
  } catch {
    throw new HttpError(503, 'Executive authorization is not configured.');
  }
  if (!row) throw new HttpError(403, 'This executive identity has not been activated.');
  if (!row.active) throw new HttpError(403, 'This executive identity is deactivated.');
  return {
    kind: 'executive', id: row.id, subject: row.access_subject, email: row.email,
    displayName: row.display_name, role: row.role, active: true, version: Number(row.version),
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}
