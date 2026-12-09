import {requirePermission, requireStaffManagement, STAFF_ROLES} from './authorization.js';
import {HttpError} from './http.js';
import {optionalIsoDateTime, optionalText, parsePagination, validateDateRange} from './query.js';
import {getAdminShipment, normalizeTrackingNumber} from './shipments.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function text(value, name, max, {required = true} = {}) {
  if (value == null && !required) return '';
  if (typeof value !== 'string') throw new HttpError(422, `${name} must be text.`);
  const cleaned = value.trim();
  if (required && !cleaned) throw new HttpError(422, `${name} is required.`);
  if ([...cleaned].length > max) throw new HttpError(422, `${name} is too long.`);
  if (/[\u0000-\u001F\u007F]/.test(cleaned)) throw new HttpError(422, `${name} contains unsupported characters.`);
  return cleaned;
}

function email(value) {
  const cleaned = text(value, 'Email', 254).toLowerCase();
  if (!EMAIL_PATTERN.test(cleaned)) throw new HttpError(422, 'Email is invalid.');
  return cleaned;
}

function role(value) {
  const cleaned = text(value, 'Role', 40);
  if (!STAFF_ROLES.includes(cleaned)) throw new HttpError(422, 'Role is invalid.');
  return cleaned;
}

function accountFromRow(row) {
  if (!row) return null;
  const account = {
    id: row.id,
    accessSubject: row.access_subject,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    active: Boolean(row.active),
    version: Number(row.version),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deactivatedAt: row.deactivated_at,
    archivedAt: row.archived_at || null,
    archivedBySubject: row.archived_by_subject || null,
    archiveReason: row.archive_reason || null,
  };
  if (row.registration_number) account.registrationNumber = row.registration_number;
  if (row.archived_original_email) account.archivedOriginalEmail = row.archived_original_email;
  return account;
}

async function hasStaffRegistrationColumn(db) {
  try {
    const result = await db.prepare('PRAGMA table_info(staff_accounts)').all();
    return (result.results || []).some(column => column.name === 'registration_number');
  } catch {
    return false;
  }
}

function lagosYear(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-NG', {
    timeZone: 'Africa/Lagos', year: 'numeric',
  }).formatToParts(now);
  return Number(parts.find(part => part.type === 'year')?.value);
}

async function allocateRegistrationNumber(db) {
  const year = lagosYear();
  const row = await db.prepare(`INSERT INTO staff_registration_sequences(year, next_number)
    VALUES (?, 1)
    ON CONFLICT(year) DO UPDATE SET next_number = next_number + 1
      WHERE next_number < 999
    RETURNING next_number AS assigned_number`).bind(year).first();
  const number = Number(row?.assigned_number);
  if (!Number.isInteger(number) || number < 1 || number > 999) {
    throw new HttpError(409, 'The annual staff registration sequence is full.');
  }
  return `WI/LA/${String(year).slice(-2)}/${String(number).padStart(3, '0')}`;
}

function auditActor(actor) {
  if (!actor?.id || !actor?.subject || !actor?.role) {
    throw new HttpError(500, 'Staff authorization context is unavailable.');
  }
  return actor;
}

function ownerAuthority(actor) {
  return actor?.role === 'Owner' || (actor?.kind === 'executive' && actor?.role === 'CEO');
}

async function findDuplicateIdentity(db, values) {
  const registrationEnabled = await hasStaffRegistrationColumn(db);
  const archiveEnabled = await hasStaffArchiveColumns(db);
  const registrationSelect = registrationEnabled ? ', registration_number' : ', NULL AS registration_number';
  const archiveSelect = archiveEnabled ? ', archived_at' : ', NULL AS archived_at';
  const emailMatch = await db.prepare(`SELECT id, display_name, role, active${archiveSelect}${registrationSelect}
    FROM staff_accounts WHERE lower(email) = lower(?) LIMIT 1`)
    .bind(values.email).first();
  if (emailMatch) return {...emailMatch, conflict: emailMatch.archived_at ? 'archived_email' : 'email'};
  const archivedEmailMatch = await db.prepare(`SELECT id, display_name, role, active${archiveSelect}${registrationSelect}
    FROM staff_accounts WHERE lower(archived_original_email) = lower(?) LIMIT 1`)
    .bind(values.email).first().catch(() => null);
  if (archivedEmailMatch) return {...archivedEmailMatch, conflict: 'archived_email'};
  const subjectMatch = await db.prepare(`SELECT id, display_name, role, active${archiveSelect}${registrationSelect}
    FROM staff_accounts WHERE access_subject = ? LIMIT 1`)
    .bind(values.accessSubject).first();
  if (subjectMatch) return {...subjectMatch, conflict: subjectMatch.archived_at ? 'archived_subject' : 'access_subject'};
  try {
    const aliasEmail = await db.prepare(`SELECT a.staff_id AS id, a.email, a.access_subject,
      s.display_name, s.role, s.active, s.archived_at${registrationSelect}
      FROM staff_identity_aliases a JOIN staff_accounts s ON s.id = a.staff_id
      WHERE lower(a.email) = lower(?) AND a.revoked_at IS NULL LIMIT 1`)
      .bind(values.email).first();
    if (aliasEmail) return {...aliasEmail, conflict: 'archived_email'};
    const aliasSubject = await db.prepare(`SELECT a.staff_id AS id, a.email, a.access_subject,
      s.display_name, s.role, s.active, s.archived_at${registrationSelect}
      FROM staff_identity_aliases a JOIN staff_accounts s ON s.id = a.staff_id
      WHERE a.access_subject = ? AND a.revoked_at IS NULL LIMIT 1`)
      .bind(values.accessSubject).first();
    if (aliasSubject) return {...aliasSubject, conflict: 'archived_subject'};
    return null;
  } catch {
    return null;
  }
}

async function nextAvailableRegistrationNumber(db, year) {
  const sequence = await db.prepare('SELECT next_number FROM staff_registration_sequences WHERE year = ?').bind(year).first();
  let candidate = Math.max(1, Number(sequence?.next_number || 1));
  while (candidate <= 999) {
    const registrationNumber = `WI/LA/${String(year).slice(-2)}/${String(candidate).padStart(3, '0')}`;
    const occupied = await db.prepare('SELECT 1 AS occupied FROM staff_accounts WHERE registration_number = ? LIMIT 1')
      .bind(registrationNumber).first();
    if (!occupied) return {candidate, registrationNumber};
    candidate += 1;
  }
  return null;
}

export async function listStaffAccounts(db, searchParams) {
  const {page, limit, offset} = parsePagination(searchParams);
  const clauses = [];
  const bindings = [];
  const hasArchive = await hasStaffArchiveColumns(db);
  const archiveFilter = searchParams.get('archived');
  const includeArchived = searchParams.get('includeArchived') === 'true';
  if (hasArchive && !includeArchived) {
    if (archiveFilter === 'true') clauses.push('archived_at IS NOT NULL');
    else clauses.push('archived_at IS NULL');
  }
  const selectedRole = searchParams.get('role')?.trim();
  if (selectedRole) {
    if (!STAFF_ROLES.includes(selectedRole)) throw new HttpError(422, 'Role filter is invalid.');
    clauses.push('role = ?');
    bindings.push(selectedRole);
  }
  const active = searchParams.get('active');
  if (active != null && active !== '') {
    if (!['true', 'false'].includes(active)) throw new HttpError(422, 'Active filter is invalid.');
    clauses.push('active = ?');
    bindings.push(active === 'true' ? 1 : 0);
  }
  const query = searchParams.get('q')?.trim();
  const registrationEnabled = await hasStaffRegistrationColumn(db);
  if (query) {
    if ([...query].length > 100) throw new HttpError(422, 'Search query is too long.');
    clauses.push(registrationEnabled
      ? "(display_name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\' OR registration_number LIKE ? ESCAPE '\\')"
      : "(display_name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\')");
    bindings.push(`%${query.replace(/[\\%_]/g, value => `\\${value}`)}%`);
    bindings.push(bindings.at(-1));
    if (registrationEnabled) bindings.push(bindings.at(-1));
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const total = await db.prepare(`SELECT COUNT(*) AS count FROM staff_accounts ${where}`)
    .bind(...bindings).first();
  const result = await db.prepare(`SELECT * FROM staff_accounts ${where}
    ORDER BY active DESC, display_name ASC LIMIT ? OFFSET ?`)
    .bind(...bindings, limit, offset).all();
  return {
    page,
    limit,
    total: Number(total?.count || 0),
    items: (result.results || []).map(accountFromRow),
  };
}

async function hasStaffArchiveColumns(db) {
  try {
    const rows = await db.prepare("PRAGMA table_info(staff_accounts)").all();
    const names = new Set((rows.results || []).map(row => row.name));
    return names.has('archived_at');
  } catch {
    return false;
  }
}

export async function getStaffAccount(db, staffId) {
  return accountFromRow(await db.prepare('SELECT * FROM staff_accounts WHERE id = ?').bind(staffId).first());
}

export async function createStaffAccount(db, input, actor, options = {}) {
  requireStaffManagement(actor);
  const identity = auditActor(actor);
  const values = {
    accessSubject: text(input.accessSubject, 'Access subject', 200),
    email: email(input.email),
    displayName: text(input.displayName, 'Display name', 100),
    role: role(input.role),
  };
  if (values.role === 'Owner') {
    throw new HttpError(403, 'Owner accounts require a separately reviewed bootstrap operation.');
  }
  if (!ownerAuthority(actor) && values.role !== 'Field Staff') {
    throw new HttpError(403, 'Operational Admins may manage Field Staff only.');
  }
  const duplicate = await findDuplicateIdentity(db, values);
  if (duplicate) {
    const registration = duplicate.registration_number ? ` (${duplicate.registration_number})` : '';
    const message = duplicate.conflict === 'email'
      ? `This email is already assigned to a staff account${registration}. Edit or reactivate that account instead of creating another.`
      : duplicate.conflict === 'access_subject'
        ? `This Cloudflare Access identity is already assigned to a staff account${registration}. Use the verified identity's existing account.`
        : `This email or Access identity belongs to an archived or corrected staff account${registration}. Restore or resolve that account instead of creating another.`;
    throw new HttpError(409, message);
  }
  const id = crypto.randomUUID();
  const auditId = crypto.randomUUID();
  const now = new Date().toISOString();
  const registrationEnabled = await hasStaffRegistrationColumn(db);
  const year = lagosYear();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const statements = [];
      let registrationNumber = null;
      let candidate = null;
      if (registrationEnabled) {
        statements.push(db.prepare('INSERT OR IGNORE INTO staff_registration_sequences(year, next_number) VALUES (?, 1)').bind(year));
        const next = await nextAvailableRegistrationNumber(db, year);
        if (!next) throw new HttpError(409, 'The annual staff registration sequence is full.');
        candidate = next.candidate;
        registrationNumber = next.registrationNumber;
        statements.push(db.prepare(`INSERT INTO staff_accounts (
          id, access_subject, email, display_name, role, active, version,
          created_at, updated_at, created_by_subject, registration_number
        ) VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?)`)
          .bind(id, values.accessSubject, values.email, values.displayName, values.role,
            now, now, identity.subject, registrationNumber));
        statements.push(db.prepare(`UPDATE staff_registration_sequences SET next_number =
          CASE WHEN next_number < ? THEN ? ELSE next_number END WHERE year = ?`)
          .bind(candidate + 1, candidate + 1, year));
      } else {
        statements.push(db.prepare(`INSERT INTO staff_accounts (
          id, access_subject, email, display_name, role, active, version,
          created_at, updated_at, created_by_subject
        ) VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`)
          .bind(id, values.accessSubject, values.email, values.displayName, values.role,
            now, now, identity.subject));
      }
      const auditDetails = registrationEnabled
        ? `json_object('role', ?, 'active', 1, 'registrationNumber', registration_number)`
        : `json_object('role', ?, 'active', 1)`;
      statements.push(db.prepare(`INSERT INTO administrative_audit_records (
          id, actor_subject, actor_email, actor_staff_id, actor_role, action,
          resource_type, resource_id, request_id, details_json, created_at
        ) SELECT ?, ?, ?, ?, ?, 'staff.created', 'staff', ?, ?, ${auditDetails}, ?
          FROM staff_accounts WHERE id = ?`)
        .bind(auditId, identity.subject, identity.email, identity.id, identity.role, id,
          options.requestId || null, values.role, now, id));
      await db.batch(statements);
      return await getStaffAccount(db, id);
    } catch (caught) {
      const errorText = String(caught?.message || '');
      if (/registration_number|idx_staff_accounts_registration_number/i.test(errorText) && attempt < 3) continue;
      if (/email|idx_staff_accounts_email/i.test(errorText)) {
        throw new HttpError(409, 'This email is already assigned to a staff account.');
      }
      if (/access_subject|idx_staff_accounts_access_subject/i.test(errorText)) {
        throw new HttpError(409, 'This Cloudflare Access identity is already assigned to a staff account.');
      }
      if (/unique/i.test(errorText)) {
        throw new HttpError(409, 'The staff account conflicts with an existing identity or issued registration number. Refresh and retry.');
      }
      throw caught;
    }
  }
  throw new HttpError(409, 'A concurrent staff registration used the next available number. Refresh and retry.');
}

export async function updateStaffAccount(db, staffId, input, actor, options = {}) {
  requireStaffManagement(actor);
  const identity = auditActor(actor);
  const current = await getStaffAccount(db, staffId);
  if (!current) throw new HttpError(404, 'Staff account not found.');
  if (current.archivedAt) throw new HttpError(409, 'Archived accounts require the explicit restore workflow.');
  const expectedVersion = Number(input.expectedVersion);
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw new HttpError(422, 'expectedVersion must be a positive integer.');
  }
  if (current.version !== expectedVersion) throw new HttpError(409, 'The staff account was updated by another request.');
  if ('accessSubject' in input) throw new HttpError(422, 'Access subject cannot be changed.');
  const next = {
    email: 'email' in input ? email(input.email) : current.email,
    displayName: 'displayName' in input ? text(input.displayName, 'Display name', 100) : current.displayName,
    role: 'role' in input ? role(input.role) : current.role,
    active: 'active' in input ? input.active : current.active,
  };
  if (next.role === 'Owner' && current.role !== 'Owner') {
    throw new HttpError(403, 'Owner accounts cannot be created or promoted through ordinary staff management.');
  }
  if (!ownerAuthority(actor) && (current.role !== 'Field Staff' || next.role !== 'Field Staff')) {
    throw new HttpError(403, 'Operational Admins may manage Field Staff only.');
  }
  if (typeof next.active !== 'boolean') throw new HttpError(422, 'Active must be true or false.');
  if (current.role === 'Owner' && current.active && (!next.active || next.role !== 'Owner')) {
    const owners = await db.prepare("SELECT COUNT(*) AS count FROM staff_accounts WHERE role = 'Owner' AND active = 1").first();
    if (Number(owners?.count || 0) <= 1) throw new HttpError(409, 'The final active owner cannot be deactivated or demoted.');
  }
  const now = new Date().toISOString();
  const newVersion = expectedVersion + 1;
  const auditId = crypto.randomUUID();
  let results;
  try {
    results = await db.batch([
      db.prepare(`UPDATE staff_accounts SET email = ?, display_name = ?, role = ?, active = ?,
        version = version + 1, updated_at = ?,
        deactivated_at = CASE WHEN ? = 0 THEN COALESCE(deactivated_at, ?) ELSE NULL END,
        deactivated_by_subject = CASE WHEN ? = 0 THEN ? ELSE NULL END
        WHERE id = ? AND version = ?
        AND NOT (
          role = 'Owner' AND active = 1 AND (? = 0 OR ? <> 'Owner')
          AND (SELECT COUNT(*) FROM staff_accounts WHERE role = 'Owner' AND active = 1) <= 1
        )`)
        .bind(next.email, next.displayName, next.role, next.active ? 1 : 0, now,
          next.active ? 1 : 0, now, next.active ? 1 : 0, identity.subject, staffId, expectedVersion,
          next.active ? 1 : 0, next.role),
      db.prepare(`INSERT INTO administrative_audit_records (
        id, actor_subject, actor_email, actor_staff_id, actor_role, action,
        resource_type, resource_id, request_id, details_json, created_at
      ) SELECT ?, ?, ?, ?, ?, 'staff.updated', 'staff', id, ?, ?, ?
        FROM staff_accounts WHERE id = ? AND version = ?`)
        .bind(auditId, identity.subject, identity.email, identity.id, identity.role,
          options.requestId || null,
          JSON.stringify({role: next.role, active: next.active, previousRole: current.role, previousActive: current.active}),
          now, staffId, newVersion),
    ]);
  } catch (caught) {
    if (/unique/i.test(String(caught?.message))) throw new HttpError(409, 'A staff account already uses this email.');
    throw caught;
  }
  if (Number(results[0]?.meta?.changes || 0) !== 1 || Number(results[1]?.meta?.changes || 0) !== 1) {
    throw new HttpError(409, 'The staff account was updated by another request.');
  }
  return await getStaffAccount(db, staffId);
}

export async function archiveStaffAccount(db, staffId, input, actor, options = {}) {
  requireStaffManagement(actor);
  if (!ownerAuthority(actor)) throw new HttpError(403, 'Only the Owner or C.E.O. may archive staff accounts.');
  const identity = auditActor(actor);
  const current = await getStaffAccount(db, staffId);
  if (!current) throw new HttpError(404, 'Staff account not found.');
  if (current.role === 'Owner') throw new HttpError(403, 'Owner accounts cannot be archived.');
  if (current.archivedAt) throw new HttpError(409, 'The staff account is already archived.');
  const expectedVersion = Number(input.expectedVersion);
  if (!Number.isInteger(expectedVersion) || expectedVersion !== current.version) {
    throw new HttpError(409, 'The staff account was updated by another request.');
  }
  const reason = text(input.reason, 'Archive reason', 300);
  const now = new Date().toISOString();
  const archivedEmail = `archived-${staffId}@invalid.local`;
  const auditId = crypto.randomUUID();
  let results;
  try {
    results = await db.batch([
      db.prepare(`UPDATE staff_accounts SET email=?,active=0,version=version+1,updated_at=?,
        deactivated_at=COALESCE(deactivated_at,?),deactivated_by_subject=?,archived_at=?,
        archived_by_subject=?,archive_reason=?,archived_original_email=?
        WHERE id=? AND version=? AND archived_at IS NULL`)
        .bind(archivedEmail, now, now, identity.subject, now, identity.subject, reason, current.email, staffId, expectedVersion),
      db.prepare(`INSERT INTO administrative_audit_records(
        id,actor_subject,actor_email,actor_staff_id,actor_role,action,resource_type,resource_id,request_id,details_json,created_at
      ) SELECT ?,?,?,?,?, 'staff.archived','staff',?,?,?,? FROM staff_accounts WHERE id=? AND version=? AND archived_at=?`)
        .bind(auditId, identity.subject, identity.email, identity.id, identity.role, options.requestId || null,
          JSON.stringify({role: current.role, registrationNumber: current.registrationNumber || null, reason}), now,
          staffId, expectedVersion + 1, now),
    ]);
  } catch (caught) {
    if (/unique/i.test(String(caught?.message))) throw new HttpError(409, 'The archive email could not be reserved.');
    throw caught;
  }
  if (Number(results[0]?.meta?.changes || 0) !== 1 || Number(results[1]?.meta?.changes || 0) !== 1) {
    throw new HttpError(409, 'The staff account was updated by another request.');
  }
  return await getStaffAccount(db, staffId);
}

export async function restoreStaffAccount(db, staffId, input, actor, options = {}) {
  requireStaffManagement(actor);
  if (!ownerAuthority(actor)) throw new HttpError(403, 'Only the Owner or C.E.O. may restore archived staff accounts.');
  const identity = auditActor(actor);
  const current = await getStaffAccount(db, staffId);
  if (!current) throw new HttpError(404, 'Staff account not found.');
  if (!current.archivedAt || !current.archivedOriginalEmail) throw new HttpError(409, 'The staff account is not archived.');
  const expectedVersion = Number(input.expectedVersion);
  if (!Number.isInteger(expectedVersion) || expectedVersion !== current.version) {
    throw new HttpError(409, 'The staff account was updated by another request.');
  }
  const duplicate = await db.prepare('SELECT id FROM staff_accounts WHERE lower(email)=lower(?) AND id<>?')
    .bind(current.archivedOriginalEmail, staffId).first();
  if (duplicate) throw new HttpError(409, 'Another staff account already uses the archived email; resolve that identity first.');
  const now = new Date().toISOString();
  const auditId = crypto.randomUUID();
  const results = await db.batch([
    db.prepare(`UPDATE staff_accounts SET email=?,active=1,version=version+1,updated_at=?,deactivated_at=NULL,
      deactivated_by_subject=NULL,archived_at=NULL,archived_by_subject=NULL,archive_reason=NULL,archived_original_email=NULL
      WHERE id=? AND version=? AND archived_at IS NOT NULL`)
      .bind(current.archivedOriginalEmail, now, staffId, expectedVersion),
    db.prepare(`INSERT INTO administrative_audit_records(
      id,actor_subject,actor_email,actor_staff_id,actor_role,action,resource_type,resource_id,request_id,details_json,created_at
    ) VALUES(?,?,?,?,?,'staff.restored','staff',?,?,?,?)`)
      .bind(auditId, identity.subject, identity.email, identity.id, identity.role, staffId, options.requestId || null,
        JSON.stringify({registrationNumber: current.registrationNumber || null}), now),
  ]);
  if (Number(results[0]?.meta?.changes || 0) !== 1 || Number(results[1]?.meta?.changes || 0) !== 1) {
    throw new HttpError(409, 'The staff account was updated by another request.');
  }
  return await getStaffAccount(db, staffId);
}

export async function correctDuplicateStaffAccount(db, input, actor, options = {}) {
  requireStaffManagement(actor);
  if (!ownerAuthority(actor)) throw new HttpError(403, 'Only the Owner or C.E.O. may correct duplicate identities.');
  const identity = auditActor(actor);
  const canonicalId = text(input.canonicalStaffId, 'Canonical staff ID', 100);
  const duplicateId = text(input.duplicateStaffId, 'Duplicate staff ID', 100);
  if (canonicalId === duplicateId) throw new HttpError(422, 'Canonical and duplicate staff IDs must differ.');
  const verifiedSubject = text(input.verifiedAccessSubject, 'Verified Access subject', 200);
  const reason = text(input.reason, 'Correction reason', 300);
  const canonical = await getStaffAccount(db, canonicalId);
  const duplicate = await getStaffAccount(db, duplicateId);
  if (!canonical || !duplicate) throw new HttpError(404, 'Both staff accounts must exist.');
  if (canonical.role !== 'Field Staff' || duplicate.role !== 'Field Staff') throw new HttpError(422, 'Duplicate correction is limited to Field Staff accounts.');
  if (canonical.active || canonical.archivedAt) throw new HttpError(409, 'The canonical account must be inactive and unarchived.');
  if (!duplicate.active || duplicate.archivedAt) throw new HttpError(409, 'The duplicate account must be active and unarchived.');
  if (duplicate.accessSubject !== verifiedSubject) throw new HttpError(403, 'The verified Access subject does not match the duplicate account.');
  const duplicateEmail = duplicate.email.trim().toLowerCase();
  const requestedCanonicalEmail = input.canonicalEmail == null ? null : text(input.canonicalEmail, 'Canonical email', 320).trim().toLowerCase();
  if (requestedCanonicalEmail && requestedCanonicalEmail !== duplicateEmail) throw new HttpError(409, 'The canonical email correction must match the verified duplicate email.');
  if (canonical.email.trim().toLowerCase() !== duplicateEmail && requestedCanonicalEmail !== duplicateEmail) {
    throw new HttpError(409, 'The accounts do not share the same verified email; provide an explicit canonical email correction.');
  }
  const canonicalEmail = duplicateEmail;
  const canonicalExpectedVersion = Number(input.canonicalExpectedVersion);
  const duplicateExpectedVersion = Number(input.duplicateExpectedVersion);
  if (canonicalExpectedVersion !== canonical.version || duplicateExpectedVersion !== duplicate.version) {
    throw new HttpError(409, 'A staff account changed. Reload before correcting the duplicate.');
  }
  try {
    const alias = await db.prepare('SELECT id FROM staff_identity_aliases WHERE access_subject=? AND revoked_at IS NULL')
      .bind(verifiedSubject).first();
    if (alias) throw new HttpError(409, 'The verified Access subject is already mapped to another account.');
  } catch (caught) {
    if (caught instanceof HttpError) throw caught;
    throw new HttpError(503, 'Identity correction migration is not installed.');
  }
  const refs = await db.prepare('SELECT id FROM shipments WHERE assigned_staff_id=?').bind(duplicateId).all();
  const movedShipmentIds = (refs.results || []).map(row => row.id);
  const now = new Date().toISOString();
  const archivedEmail = `archived-${duplicateId}@invalid.local`;
  const aliasId = crypto.randomUUID();
  const canonicalAuditId = crypto.randomUUID();
  const duplicateAuditId = crypto.randomUUID();
  const details = JSON.stringify({
    canonicalRegistration: canonical.registrationNumber || null,
    duplicateRegistration: duplicate.registrationNumber || null,
    canonicalOriginalEmail: canonical.email || null,
    duplicateStaffId: duplicateId,
    movedShipmentIds,
    historicalReferencesPreserved: true,
    reason,
  });
  let results;
  try {
    results = await db.batch([
      db.prepare(`UPDATE shipments SET assigned_staff_id=?,assignment_acknowledged_by_staff_id=
        CASE WHEN assignment_acknowledged_by_staff_id=? THEN ? ELSE assignment_acknowledged_by_staff_id END
        WHERE assigned_staff_id=?`).bind(canonicalId, duplicateId, canonicalId, duplicateId),
      db.prepare(`UPDATE staff_accounts SET email=?,active=0,version=version+1,updated_at=?,deactivated_at=?,
        deactivated_by_subject=?,archived_at=?,archived_by_subject=?,archive_reason=?,archived_original_email=?
        WHERE id=? AND version=? AND active=1 AND archived_at IS NULL`)
        .bind(archivedEmail, now, now, identity.subject, now, identity.subject, reason, duplicate.email, duplicateId, duplicateExpectedVersion),
      db.prepare(`UPDATE staff_accounts SET email=?,active=1,version=version+1,updated_at=?,deactivated_at=NULL,
        deactivated_by_subject=NULL WHERE id=? AND version=? AND active=0 AND archived_at IS NULL`)
        .bind(canonicalEmail, now, canonicalId, canonicalExpectedVersion),
      db.prepare(`INSERT INTO staff_identity_aliases(id,staff_id,access_subject,email,reason,created_at,created_by_subject)
        VALUES(?,?,?,?,?,?,?)`).bind(aliasId, canonicalId, verifiedSubject, canonicalEmail, reason, now, identity.subject),
      db.prepare(`INSERT INTO administrative_audit_records(
        id,actor_subject,actor_email,actor_staff_id,actor_role,action,resource_type,resource_id,request_id,details_json,created_at
      ) VALUES(?,?,?,?,?,'staff.identity_corrected','staff',?,?,?,?)`)
        .bind(canonicalAuditId, identity.subject, identity.email, identity.id, identity.role, canonicalId, options.requestId || null, details, now),
      db.prepare(`INSERT INTO administrative_audit_records(
        id,actor_subject,actor_email,actor_staff_id,actor_role,action,resource_type,resource_id,request_id,details_json,created_at
      ) VALUES(?,?,?,?,?,'staff.duplicate_archived','staff',?,?,?,?)`)
        .bind(duplicateAuditId, identity.subject, identity.email, identity.id, identity.role, duplicateId, options.requestId || null, details, now),
    ]);
  } catch (caught) {
    if (/unique/i.test(String(caught?.message))) throw new HttpError(409, 'The identity correction conflicts with another account.');
    throw caught;
  }
  if (Number(results[1]?.meta?.changes || 0) !== 1 || Number(results[2]?.meta?.changes || 0) !== 1
      || Number(results[3]?.meta?.changes || 0) !== 1 || Number(results[4]?.meta?.changes || 0) !== 1
      || Number(results[5]?.meta?.changes || 0) !== 1) {
    throw new HttpError(409, 'The duplicate correction did not complete; no partial correction was retained.');
  }
  return {canonical: await getStaffAccount(db, canonicalId), archivedDuplicate: await getStaffAccount(db, duplicateId), movedShipmentIds};
}

export async function assignShipment(db, trackingNumber, input, actor, options = {}) {
  requirePermission(actor, 'shipments.assign');
  const identity = auditActor(actor);
  const tracking = normalizeTrackingNumber(trackingNumber);
  const shipment = await getAdminShipment(db, tracking);
  if (!shipment) throw new HttpError(404, 'Shipment not found.');
  const expectedVersion = Number(input.expectedVersion);
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw new HttpError(422, 'expectedVersion must be a positive integer.');
  }
  if (shipment.version !== expectedVersion) throw new HttpError(409, 'The shipment was updated by another request.');
  const staffId = input.staffId == null || input.staffId === '' ? null : text(input.staffId, 'Staff ID', 100);
  const note = text(input.note ?? '', 'Assignment note', 300, {required: false});
  if (staffId) {
    const target = await db.prepare("SELECT id FROM staff_accounts WHERE id = ? AND role = 'Field Staff' AND active = 1")
      .bind(staffId).first();
    if (!target) throw new HttpError(422, 'Assignments require an active Field Staff account.');
  }
  const currentId = shipment.assignedStaff?.id || null;
  if (currentId === staffId) throw new HttpError(409, 'The shipment already has this assignment.');
  const now = new Date().toISOString();
  const newVersion = expectedVersion + 1;
  const assignmentId = crypto.randomUUID();
  const auditId = crypto.randomUUID();
  const results = await db.batch([
    db.prepare(`UPDATE shipments SET assigned_staff_id = ?, updated_at = ?, version = version + 1,
      assignment_sequence = assignment_sequence + 1, last_assignment_event_id = ?,
      assignment_acknowledged_at = NULL, assignment_acknowledged_by_staff_id = NULL,
      last_acknowledgement_event_id = NULL
      WHERE id = ? AND version = ?`)
      .bind(staffId, now, assignmentId, shipment.id, expectedVersion),
    db.prepare(`INSERT INTO shipment_assignment_history (
      id, shipment_id, previous_staff_id, assigned_staff_id, assigned_at,
      assigned_by_staff_id, assigned_by_subject, note
    ) SELECT ?, id, ?, ?, ?, ?, ?, ? FROM shipments
      WHERE id = ? AND version = ? AND last_assignment_event_id = ?`)
      .bind(assignmentId, currentId, staffId, now, identity.id, identity.subject, note,
        shipment.id, newVersion, assignmentId),
    db.prepare(`INSERT INTO administrative_audit_records (
      id, actor_subject, actor_email, actor_staff_id, actor_role, action,
      resource_type, resource_id, request_id, details_json, created_at
    ) SELECT ?, ?, ?, ?, ?, 'shipment.assignment_updated', 'shipment', id, ?, ?, ?
      FROM shipments WHERE id = ? AND version = ? AND last_assignment_event_id = ?`)
      .bind(auditId, identity.subject, identity.email, identity.id, identity.role,
        options.requestId || null, JSON.stringify({previousStaffId: currentId, assignedStaffId: staffId}),
        now, shipment.id, newVersion, assignmentId),
  ]);
  if (results.some(result => Number(result?.meta?.changes || 0) !== 1)) {
    throw new HttpError(409, 'The shipment was updated by another request.');
  }
  return await getAdminShipment(db, tracking);
}

export async function listAuditRecords(db, searchParams) {
  const {page, limit, offset} = parsePagination(searchParams, {defaultLimit: 50});
  const action = searchParams.get('action')?.trim();
  const resourceType = searchParams.get('resourceType')?.trim();
  const clauses = [];
  const bindings = [];
  if (action) {
    clauses.push('action = ?');
    bindings.push(text(action, 'Action', 100));
  }
  if (resourceType) {
    clauses.push('resource_type = ?');
    bindings.push(text(resourceType, 'Resource type', 60));
  }
  const actorStaffId = optionalText(searchParams.get('actorStaffId'), 'Actor staff ID', 100);
  if (actorStaffId) {
    clauses.push('actor_staff_id = ?');
    bindings.push(actorStaffId);
  }
  const resourceId = optionalText(searchParams.get('resourceId'), 'Resource ID', 100);
  if (resourceId) {
    clauses.push('resource_id = ?');
    bindings.push(resourceId);
  }
  const from = optionalIsoDateTime(searchParams.get('from'), 'From');
  const to = optionalIsoDateTime(searchParams.get('to'), 'To', {endOfDay: true});
  validateDateRange(from, to);
  if (from) {
    clauses.push('created_at >= ?');
    bindings.push(from);
  }
  if (to) {
    clauses.push('created_at <= ?');
    bindings.push(to);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const total = await db.prepare(`SELECT COUNT(*) AS count FROM administrative_audit_records ${where}`)
    .bind(...bindings).first();
  const result = await db.prepare(`SELECT id, actor_staff_id, actor_subject, actor_email, actor_role,
    action, resource_type, resource_id, request_id, details_json, created_at
    FROM administrative_audit_records ${where}
    ORDER BY created_at DESC LIMIT ? OFFSET ?`)
    .bind(...bindings, limit, offset).all();
  return {
    page,
    limit,
    total: Number(total?.count || 0),
    items: (result.results || []).map(row => ({
      id: row.id,
      actor: {staffId: row.actor_staff_id, subject: row.actor_subject, email: row.actor_email, role: row.actor_role},
      action: row.action,
      resourceType: row.resource_type,
      resourceId: row.resource_id,
      requestId: row.request_id,
      details: JSON.parse(row.details_json || '{}'),
      createdAt: row.created_at,
    })),
  };
}
