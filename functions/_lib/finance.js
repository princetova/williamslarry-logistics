import {requirePermission, requireRole} from './authorization.js';
import {HttpError} from './http.js';
import {parsePagination} from './query.js';

const METHODS = new Set(['Prepaid', 'Cash on delivery', 'Bank transfer on delivery']);
const OUTCOMES = new Set(['Declared', 'Verified', 'Failed', 'Partial']);

export function financialOperationsEnabled(env) {
  return String(env?.FINANCIAL_OPERATIONS_ENABLED || '').trim().toLowerCase() === 'true';
}

export function requireFinancialOperationsEnabled(env) {
  if (!financialOperationsEnabled(env)) {
    throw new HttpError(503, 'Financial operations are disabled pending authenticated business acceptance.');
  }
}

export async function financialLedgerReady(db) {
  const exists = async table => (await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(table).first())?.name === table;
  return exists('payment_collections') && exists('vendor_settlements');
}

function actorOf(actor) {
  if (!actor?.id || !actor?.role || !actor?.subject) throw new HttpError(500, 'Staff authorization context is unavailable.');
  return actor;
}

function money(value, name, {positive = false} = {}) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || (positive ? n <= 0 : n < 0) || n > 100000000000000) throw new HttpError(422, `${name} must be an integer amount in kobo.`);
  return n;
}

function text(value, name, max, required = false) {
  const result = String(value ?? '').trim();
  if (required && !result) throw new HttpError(422, `${name} is required.`);
  if (result.length > max || /[\u0000-\u001F\u007F]/.test(result)) throw new HttpError(422, `${name} is invalid.`);
  return result;
}

function audit(db, actor, action, resourceType, resourceId, details = {}, requestId = null) {
  const identity = actorOf(actor);
  return db.prepare(`INSERT INTO administrative_audit_records(
    id,actor_subject,actor_email,actor_staff_id,actor_role,action,resource_type,resource_id,request_id,details_json,created_at
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?)`).bind(
    crypto.randomUUID(), identity.subject, identity.email || '', identity.id, identity.role,
    action, resourceType, resourceId, requestId, JSON.stringify(details), new Date().toISOString(),
  );
}

function pagination(searchParams, maxLimit = 50) {
  return parsePagination(searchParams, {defaultLimit: 20, maxLimit});
}

export async function recordCollection(db, input, actor, requestId = null) {
  actorOf(actor);
  if (actor.role !== 'Field Staff') throw new HttpError(403, 'Only assigned Field Staff may declare a collection.');
  requirePermission(actor, 'shipments.status.assigned');
  const orderId = text(input?.vendorOrderId, 'Vendor order', 100, true);
  const idempotencyKey = text(input?.idempotencyKey, 'Idempotency key', 120, true);
  const amount = money(input?.amountCollectedKobo, 'Collected amount');
  const method = text(input?.paymentMethod, 'Payment method', 40, true);
  if (!METHODS.has(method)) throw new HttpError(422, 'Choose a supported payment method.');
  const outcome = text(input?.outcome || 'Declared', 'Collection outcome', 20, true);
  if (!OUTCOMES.has(outcome) || outcome === 'Verified') throw new HttpError(422, 'Collection outcome is invalid.');
  if (outcome === 'Failed' && amount !== 0) throw new HttpError(422, 'A failed collection must have a zero amount.');
  const paymentReference = text(input?.paymentReference, 'Payment reference', 160);
  const notes = text(input?.notes, 'Notes', 500);
  const existing = await db.prepare('SELECT id FROM payment_collections WHERE idempotency_key=?').bind(idempotencyKey).first();
  if (existing) return {created: false, collection: await getCollection(db, existing.id)};
  const order = await db.prepare(`SELECT o.id,o.shipment_id,o.amount_outstanding_kobo,o.payment_method,s.assigned_staff_id
    FROM vendor_orders o LEFT JOIN shipments s ON s.id=o.shipment_id WHERE o.id=?`).bind(orderId).first();
  if (!order) throw new HttpError(404, 'Vendor order not found.');
  if (order.assigned_staff_id !== actor.id) throw new HttpError(403, 'This delivery is not assigned to you.');
  if (amount > Number(order.amount_outstanding_kobo)) throw new HttpError(422, 'Collected amount exceeds the outstanding amount.');
  const now = new Date().toISOString(); const id = crypto.randomUUID();
  try {
    const results = await db.batch([
      db.prepare(`UPDATE vendor_orders SET amount_outstanding_kobo=amount_outstanding_kobo-?, version=version+1, updated_at=? WHERE id=? AND amount_outstanding_kobo>=?`).bind(amount, now, orderId, amount),
      db.prepare(`INSERT INTO payment_collections(id,vendor_order_id,shipment_id,rider_staff_id,idempotency_key,amount_collected_kobo,payment_method,payment_reference,outcome,collected_at,declared_by_staff_id,notes,version,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?, ?,1,?,?)`).bind(id, orderId, order.shipment_id || null, actor.id, idempotencyKey, amount, method, paymentReference, outcome, now, actor.id, notes, now, now),
      audit(db, actor, 'finance.collection_declared', 'payment_collection', id, {vendorOrderId: orderId, amountCollectedKobo: amount, paymentMethod: method, outcome}, requestId),
    ]);
    if (Number(results[0]?.meta?.changes || 0) !== 1) throw new HttpError(409, 'The outstanding balance changed. Reload and try again.');
  } catch (caught) {
    if (caught instanceof HttpError) throw caught;
    if (/unique/i.test(String(caught?.message))) return {created: false, collection: await getCollection(db, (await db.prepare('SELECT id FROM payment_collections WHERE idempotency_key=?').bind(idempotencyKey).first())?.id)};
    throw caught;
  }
  return {created: true, collection: await getCollection(db, id)};
}

export async function getCollection(db, id) {
  const row = await db.prepare(`SELECT c.*,o.order_reference,o.vendor_id,v.business_name,s.tracking_number,r.display_name AS rider_name
    FROM payment_collections c JOIN vendor_orders o ON o.id=c.vendor_order_id JOIN vendor_accounts v ON v.id=o.vendor_id
    LEFT JOIN shipments s ON s.id=c.shipment_id LEFT JOIN staff_accounts r ON r.id=c.rider_staff_id WHERE c.id=?`).bind(id).first();
  if (!row) return null;
  return {id:row.id,vendorOrderId:row.vendor_order_id,orderReference:row.order_reference,vendor:{id:row.vendor_id,businessName:row.business_name},shipmentId:row.shipment_id,trackingNumber:row.tracking_number || null,rider:{id:row.rider_staff_id,displayName:row.rider_name || null},amountCollectedKobo:Number(row.amount_collected_kobo),paymentMethod:row.payment_method,paymentReference:row.payment_reference,outcome:row.outcome,collectedAt:row.collected_at,verifiedAt:row.verified_at,version:Number(row.version),notes:row.notes};
}

export async function verifyCollection(db, id, expectedVersion, actor, requestId = null) {
  actorOf(actor); requirePermission(actor, 'finance.reconcile');
  const version = Number(expectedVersion); if (!Number.isInteger(version) || version < 1) throw new HttpError(422, 'expectedVersion must be a positive integer.');
  const row = await db.prepare(`SELECT c.*,o.vendor_id,o.product_amount_kobo,o.prepaid_amount_kobo,o.delivery_fee_kobo,o.additional_charges_kobo,o.total_payable_kobo
    FROM payment_collections c JOIN vendor_orders o ON o.id=c.vendor_order_id WHERE c.id=?`).bind(id).first();
  if (!row) throw new HttpError(404, 'Collection not found.');
  if (row.rider_staff_id === actor.id) throw new HttpError(403, 'A rider cannot verify their own collection.');
  if (!['Declared','Partial'].includes(row.outcome)) throw new HttpError(409, 'Only declared or partial collections can be verified.');
  const now = new Date().toISOString();
  const entitlement = Math.max(0, Number(row.product_amount_kobo) - Number(row.prepaid_amount_kobo || 0));
  const companyRevenue = Math.max(0, Number(row.delivery_fee_kobo) + Number(row.additional_charges_kobo));
  const txId = crypto.randomUUID();
  const results = await db.batch([
    db.prepare(`UPDATE payment_collections SET outcome='Verified',verified_by_staff_id=?,verified_at=?,version=version+1,updated_at=? WHERE id=? AND outcome IN ('Declared','Partial') AND version=?`).bind(actor.id, now, now, id, version),
    db.prepare(`INSERT INTO vendor_entitlements(id,vendor_id,vendor_order_id,verified_collection_kobo,product_amount_kobo,approved_deductions_kobo,entitlement_kobo,company_revenue_kobo,status,version,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,1,?,?) ON CONFLICT(vendor_order_id) DO UPDATE SET verified_collection_kobo=vendor_entitlements.verified_collection_kobo+excluded.verified_collection_kobo, entitlement_kobo=vendor_entitlements.entitlement_kobo+excluded.entitlement_kobo, company_revenue_kobo=vendor_entitlements.company_revenue_kobo+excluded.company_revenue_kobo, status='Available',version=vendor_entitlements.version+1,updated_at=excluded.updated_at`).bind(crypto.randomUUID(), row.vendor_id, row.vendor_order_id, Number(row.amount_collected_kobo), Number(row.product_amount_kobo), 0, entitlement, companyRevenue, 'Available', now, now),
    db.prepare(`INSERT INTO vendor_financial_balances(vendor_id,available_kobo,reserved_kobo,settled_kobo,version,updated_at) VALUES(?,?,0,0,1,?) ON CONFLICT(vendor_id) DO UPDATE SET available_kobo=vendor_financial_balances.available_kobo+excluded.available_kobo,version=vendor_financial_balances.version+1,updated_at=excluded.updated_at`).bind(row.vendor_id, entitlement, now),
    db.prepare(`INSERT INTO financial_transactions(id,transaction_type,source_type,source_id,idempotency_key,status,created_by_staff_id,created_at,updated_at) VALUES(?,'Collection','payment_collection',?,?, 'Draft',?,?,?)`).bind(txId, id, `collection:${id}`, actor.id, now, now),
    db.prepare(`INSERT INTO financial_ledger_entries(id,transaction_id,account_code,debit_kobo,credit_kobo,memo,created_at) VALUES(?,?,?, ?,0,?,?), (?,?,?,0,? ,?,?)`).bind(crypto.randomUUID(), txId, 'CASH_CLEARING', Number(row.amount_collected_kobo), 'Verified customer collection', now, crypto.randomUUID(), txId, 'CUSTOMER_COLLECTIONS_LIABILITY', Number(row.amount_collected_kobo), 'Verified customer collection', now),
    db.prepare(`UPDATE financial_transactions SET status='Posted',updated_at=? WHERE id=? AND status='Draft'`).bind(now, txId),
    audit(db, actor, 'finance.collection_verified', 'payment_collection', id, {amountCollectedKobo:Number(row.amount_collected_kobo), vendorOrderId:row.vendor_order_id}, requestId),
  ]);
  if (Number(results[0]?.meta?.changes || 0) !== 1) throw new HttpError(409, 'The collection was changed by another request.');
  return {collection: await getCollection(db, id), transactionId: txId};
}

export async function createRemittance(db, input, actor, requestId = null) {
  actorOf(actor); requirePermission(actor, 'finance.reconcile');
  const riderStaffId = text(input?.riderStaffId || actor.id, 'Rider', 100, true);
  const amount = money(input?.amountKobo, 'Remittance amount', {positive:true});
  const key = text(input?.idempotencyKey, 'Idempotency key', 120, true);
  const reference = text(input?.remittanceReference, 'Remittance reference', 160);
  const rider = await db.prepare("SELECT id,role FROM staff_accounts WHERE id=? AND role='Field Staff' AND active=1").bind(riderStaffId).first();
  if (!rider) throw new HttpError(404, 'Active Field Staff account not found.');
  const existing = await db.prepare('SELECT id FROM rider_remittances WHERE idempotency_key=?').bind(key).first();
  if (existing) return {created:false, remittance: await getRemittance(db, existing.id)};
  const id=crypto.randomUUID(), now=new Date().toISOString();
  await db.batch([
    db.prepare(`INSERT INTO rider_remittances(id,rider_staff_id,amount_kobo,idempotency_key,status,remittance_reference,recorded_by_staff_id,version,created_at,updated_at) VALUES(?,?,? ,?,'Submitted',?,?,1,?,?)`).bind(id,riderStaffId,amount,key,reference,actor.id,now,now),
    audit(db, actor, 'finance.remittance_submitted', 'rider_remittance', id, {riderStaffId, amountKobo:amount}, requestId),
  ]);
  return {created:true, remittance:await getRemittance(db,id)};
}

export async function getRemittance(db, id) {
  const row=await db.prepare(`SELECT r.*,s.display_name AS rider_name FROM rider_remittances r JOIN staff_accounts s ON s.id=r.rider_staff_id WHERE r.id=?`).bind(id).first();
  return row ? {id:row.id,riderStaffId:row.rider_staff_id,riderDisplayName:row.rider_name,amountKobo:Number(row.amount_kobo),status:row.status,reference:row.remittance_reference,version:Number(row.version),verifiedAt:row.verified_at,createdAt:row.created_at} : null;
}

export async function verifyRemittance(db, id, expectedVersion, actor, requestId = null) {
  actorOf(actor);
  const version=Number(expectedVersion); const row=await db.prepare('SELECT * FROM rider_remittances WHERE id=?').bind(id).first();
  if (!row) throw new HttpError(404,'Remittance not found.');
  if (row.rider_staff_id===actor.id) throw new HttpError(403,'A rider cannot verify their own remittance.');
  requirePermission(actor, 'finance.reconcile');
  if (row.status!=='Submitted') throw new HttpError(409,'Only submitted remittances can be verified.');
  if (!Number.isInteger(version)||version<1) throw new HttpError(422,'expectedVersion must be a positive integer.');
  const now=new Date().toISOString(); const result=await db.batch([
    db.prepare(`UPDATE rider_remittances SET status='Verified',verified_by_staff_id=?,verified_at=?,version=version+1,updated_at=? WHERE id=? AND status='Submitted' AND version=?`).bind(actor.id,now,now,id,version),
    audit(db,actor,'finance.remittance_verified','rider_remittance',id,{amountKobo:Number(row.amount_kobo)},requestId),
  ]);
  if(Number(result[0]?.meta?.changes||0)!==1) throw new HttpError(409,'The remittance was changed by another request.');
  return {remittance:await getRemittance(db,id)};
}

export async function prepareSettlement(db,input,actor,requestId=null){
  actorOf(actor); requirePermission(actor,'finance.prepare');
  const vendorId=text(input?.vendorId,'Vendor',100,true), amount=money(input?.amountKobo,'Settlement amount',{positive:true}), key=text(input?.idempotencyKey,'Idempotency key',120,true);
  const existing=await db.prepare('SELECT id FROM vendor_settlements WHERE idempotency_key=?').bind(key).first(); if(existing)return {created:false,settlement:await getSettlement(db,existing.id)};
  const balance=await db.prepare('SELECT available_kobo,version FROM vendor_financial_balances WHERE vendor_id=?').bind(vendorId).first();
  if(!balance || Number(balance.available_kobo)<amount) throw new HttpError(422,'Settlement exceeds available verified entitlement.');
  const id=crypto.randomUUID(),now=new Date().toISOString(); await db.batch([
    db.prepare(`UPDATE vendor_financial_balances SET available_kobo=available_kobo-?,reserved_kobo=reserved_kobo+?,reservation_token=?,version=version+1,updated_at=? WHERE vendor_id=? AND available_kobo>=? AND version=?`).bind(amount,amount,id,now,vendorId,amount,Number(balance.version)),
    db.prepare(`INSERT INTO vendor_settlements(id,vendor_id,amount_kobo,idempotency_key,status,prepared_by_staff_id,version,created_at,updated_at) SELECT ?,?,?,?,'Awaiting approval',?,1,?,? FROM vendor_financial_balances WHERE vendor_id=? AND version=? AND reservation_token=?`).bind(id,vendorId,amount,key,actor.id,now,now,vendorId,Number(balance.version)+1,id),
    db.prepare(`INSERT INTO administrative_audit_records(id,actor_subject,actor_email,actor_staff_id,actor_role,action,resource_type,resource_id,request_id,details_json,created_at) SELECT ?,?,?,?,?, 'finance.settlement_prepared','vendor_settlement',?,?,?,? FROM vendor_settlements WHERE id=?`).bind(crypto.randomUUID(),actor.subject,actor.email||'',actor.id,actor.role,id,requestId,JSON.stringify({vendorId,amountKobo:amount}),now,id),
  ]); const created=await getSettlement(db,id); if(!created) throw new HttpError(409,'The vendor balance changed by another request.'); return {created:true,settlement:created};
}

export async function getSettlement(db,id){const row=await db.prepare('SELECT * FROM vendor_settlements WHERE id=?').bind(id).first(); return row?{id:row.id,vendorId:row.vendor_id,amountKobo:Number(row.amount_kobo),status:row.status,preparedByStaffId:row.prepared_by_staff_id,approvedByStaffId:row.approved_by_staff_id,approvedByExecutiveId:row.approved_by_executive_id||null,transferReference:row.transfer_reference,transferEvidence:row.transfer_evidence,version:Number(row.version),createdAt:row.created_at,updatedAt:row.updated_at}:null;}

export async function approveSettlement(db,id,expectedVersion,actor,requestId=null){
  actorOf(actor); const row=await db.prepare('SELECT * FROM vendor_settlements WHERE id=?').bind(id).first(); if(!row)throw new HttpError(404,'Settlement not found.');
  if (actor.role === 'CEO') {
    if (actor.kind !== 'executive') throw new HttpError(403, 'Only the verified executive identity may approve settlements.');
  } else {
    throw new HttpError(403, 'Settlement approval is reserved for the verified C.E.O. authority.');
  }
  const version=Number(expectedVersion); if(!Number.isInteger(version)||version<1)throw new HttpError(422,'expectedVersion must be a positive integer.'); const now=new Date().toISOString(); const result=await db.batch([db.prepare(`UPDATE vendor_settlements SET status='Approved',approved_by_staff_id=NULL,approved_by_executive_id=?,approved_at=?,version=version+1,updated_at=? WHERE id=? AND status='Awaiting approval' AND version=?`).bind(actor.id,now,now,id,version),audit(db,actor,'finance.settlement_approved','vendor_settlement',id,{amountKobo:Number(row.amount_kobo)},requestId)]); if(Number(result[0]?.meta?.changes||0)!==1)throw new HttpError(409,'The settlement was changed by another request.'); return {settlement:await getSettlement(db,id)};
}

export async function recordSettlementTransfer(db,id,input,actor,requestId=null){
  actorOf(actor); requirePermission(actor,'finance.reconcile'); const reference=text(input?.transferReference,'Transfer reference',160,true), evidence=text(input?.transferEvidence,'Transfer evidence',500,true); const row=await db.prepare('SELECT * FROM vendor_settlements WHERE id=?').bind(id).first(); if(!row)throw new HttpError(404,'Settlement not found.'); if(row.status!=='Approved')throw new HttpError(409,'Only approved settlements can be recorded as transferred.'); const duplicate=await db.prepare("SELECT id FROM vendor_settlements WHERE transfer_reference=? AND id<>?").bind(reference,id).first(); if(duplicate)throw new HttpError(409,'That transfer reference has already been recorded.'); const version=Number(input?.expectedVersion); const now=new Date().toISOString(); let result; try { result=await db.batch([db.prepare(`UPDATE vendor_settlements SET status='Settled',transferred_by_staff_id=?,transfer_reference=?,transfer_evidence=?,version=version+1,updated_at=? WHERE id=? AND status='Approved' AND version=?`).bind(actor.id,reference,evidence,now,id,version),db.prepare(`UPDATE vendor_financial_balances SET reserved_kobo=reserved_kobo-?,settled_kobo=settled_kobo+?,version=version+1,updated_at=? WHERE vendor_id=? AND reserved_kobo>=?`).bind(Number(row.amount_kobo),Number(row.amount_kobo),now,row.vendor_id,Number(row.amount_kobo)),audit(db,actor,'finance.settlement_transfer_recorded','vendor_settlement',id,{transferReference:reference},requestId)]); } catch (caught) { if (/unique/i.test(String(caught?.message)) && /transfer_reference/i.test(String(caught?.message))) throw new HttpError(409,'That transfer reference has already been recorded.'); throw caught; } if(Number(result[0]?.meta?.changes||0)!==1||Number(result[1]?.meta?.changes||0)!==1)throw new HttpError(409,'The settlement or available balance changed.'); return {settlement:await getSettlement(db,id)};
}

export async function getFinancialOverview(db, {from = null, to = null, vendorId = null} = {}) {
  if (!await financialLedgerReady(db)) return {available:false, reason:'Migration 0009 is not applied.'};
  const range=[]; const binds=[]; if(from){range.push('c.created_at >= ?');binds.push(from);} if(to){range.push('c.created_at < ?');binds.push(to);} if(vendorId){range.push('o.vendor_id = ?');binds.push(vendorId);} const where=range.length?` AND ${range.join(' AND ')}`:'';
  const collections=await db.prepare(`SELECT COALESCE(SUM(c.amount_collected_kobo),0) AS total,COUNT(*) AS count FROM payment_collections c JOIN vendor_orders o ON o.id=c.vendor_order_id WHERE c.outcome='Verified'${where}`).bind(...binds).first();
  const pendingCollections=await db.prepare(`SELECT COALESCE(SUM(c.amount_collected_kobo),0) AS total,COUNT(*) AS count FROM payment_collections c JOIN vendor_orders o ON o.id=c.vendor_order_id WHERE c.outcome IN ('Declared','Partial')${where}`).bind(...binds).first();
  const remittances=vendorId ? {total:0,count:0} : await db.prepare(`SELECT COALESCE(SUM(amount_kobo),0) AS total,COUNT(*) AS count FROM rider_remittances WHERE status IN ('Verified','Settled')${from?' AND created_at >= ?':''}${to?' AND created_at < ?':''}`).bind(...(from?[from]:[]),...(to?[to]:[])).first();
  const settlements=await db.prepare(`SELECT status,COALESCE(SUM(amount_kobo),0) AS total,COUNT(*) AS count FROM vendor_settlements${vendorId?' WHERE vendor_id=?':''} GROUP BY status`).bind(...(vendorId?[vendorId]:[])).all();
  const entitlementWhere=vendorId?' WHERE vendor_id=?':'';
  const entitlements=await db.prepare(`SELECT COALESCE(SUM(entitlement_kobo),0) AS expected FROM vendor_entitlements${entitlementWhere}`).bind(...(vendorId?[vendorId]:[])).first();
  const balance=await db.prepare(`SELECT COALESCE(SUM(available_kobo),0) AS available,COALESCE(SUM(reserved_kobo),0) AS reserved,COALESCE(SUM(settled_kobo),0) AS settled FROM vendor_financial_balances${vendorId?' WHERE vendor_id=?':''}`).bind(...(vendorId?[vendorId]:[])).first();
  const byStatus={}; for(const row of settlements.results||[]) byStatus[row.status]={amountKobo:Number(row.total),count:Number(row.count)};
  return {available:true,currency:'NGN',collections:{verifiedKobo:Number(collections?.total||0),count:Number(collections?.count||0),pendingKobo:Number(pendingCollections?.total||0),pendingCount:Number(pendingCollections?.count||0)},remittances:{verifiedKobo:Number(remittances?.total||0),count:Number(remittances?.count||0)},settlements:byStatus,expectedEarningsKobo:Number(entitlements?.expected||0),vendorBalance:{availableKobo:Number(balance?.available||0),reservedKobo:Number(balance?.reserved||0),settledKobo:Number(balance?.settled||0)},liabilitiesKobo:Number(balance?.reserved||0),grossRevenueKobo:null,netProfit:null,netProfitAvailable:false};
}

export async function listCollections(db, params){const {page,limit,offset}=pagination(params); const r=await db.prepare(`SELECT c.id,c.vendor_order_id,c.amount_collected_kobo,c.payment_method,c.payment_reference,c.outcome,c.collected_at,c.verified_at,c.version,o.order_reference,v.business_name,s.tracking_number,staff.display_name AS rider_name FROM payment_collections c JOIN vendor_orders o ON o.id=c.vendor_order_id JOIN vendor_accounts v ON v.id=o.vendor_id LEFT JOIN shipments s ON s.id=c.shipment_id LEFT JOIN staff_accounts staff ON staff.id=c.rider_staff_id ORDER BY c.created_at DESC LIMIT ? OFFSET ?`).bind(limit,offset).all(); return {page,limit,items:(r.results||[]).map(x=>({id:x.id,vendorOrderId:x.vendor_order_id,orderReference:x.order_reference,vendorName:x.business_name,trackingNumber:x.tracking_number||null,amountCollectedKobo:Number(x.amount_collected_kobo),paymentMethod:x.payment_method,paymentReference:x.payment_reference,outcome:x.outcome,collectedAt:x.collected_at,verifiedAt:x.verified_at,riderName:x.rider_name,version:Number(x.version)}))};}
export async function listRemittances(db, params){const {page,limit,offset}=pagination(params); const r=await db.prepare(`SELECT r.*,s.display_name AS rider_name FROM rider_remittances r JOIN staff_accounts s ON s.id=r.rider_staff_id ORDER BY r.created_at DESC LIMIT ? OFFSET ?`).bind(limit,offset).all(); return {page,limit,items:(r.results||[]).map(x=>({id:x.id,riderStaffId:x.rider_staff_id,riderName:x.rider_name,amountKobo:Number(x.amount_kobo),status:x.status,reference:x.remittance_reference,version:Number(x.version),createdAt:x.created_at}))};}
export async function listSettlements(db, params){const {page,limit,offset}=pagination(params); const r=await db.prepare(`SELECT s.*,v.business_name FROM vendor_settlements s JOIN vendor_accounts v ON v.id=s.vendor_id ORDER BY s.created_at DESC LIMIT ? OFFSET ?`).bind(limit,offset).all(); return {page,limit,items:(r.results||[]).map(x=>({id:x.id,vendorId:x.vendor_id,vendorName:x.business_name,amountKobo:Number(x.amount_kobo),status:x.status,preparedByStaffId:x.prepared_by_staff_id,approvedByStaffId:x.approved_by_staff_id,approvedByExecutiveId:x.approved_by_executive_id||null,version:Number(x.version),createdAt:x.created_at}))};}

const ADJUSTMENT_KINDS = new Set(['Refund', 'Adjustment', 'Reversal']);
const ADJUSTMENT_SOURCES = new Set(['vendor_order', 'payment_collection', 'financial_transaction']);

export async function getAdjustment(db, id) {
  const row = await db.prepare(`SELECT a.*,requested.display_name AS requested_by_name,approved.display_name AS approved_by_name,approved_exec.display_name AS approved_exec_name,applied.display_name AS applied_by_name
    FROM financial_adjustments a JOIN staff_accounts requested ON requested.id=a.requested_by_staff_id
    LEFT JOIN staff_accounts approved ON approved.id=a.approved_by_staff_id
    LEFT JOIN executive_identities approved_exec ON approved_exec.id=a.approved_by_executive_id
    LEFT JOIN staff_accounts applied ON applied.id=a.applied_by_staff_id WHERE a.id=?`).bind(id).first();
  return row ? {
    id: row.id, kind: row.kind, sourceType: row.source_type, sourceId: row.source_id,
    amountKobo: Number(row.amount_kobo), reason: row.reason, status: row.status,
    requestedBy: {id: row.requested_by_staff_id, displayName: row.requested_by_name},
    approvedBy: row.approved_by_staff_id ? {id: row.approved_by_staff_id, displayName: row.approved_by_name, kind:'staff'} : row.approved_by_executive_id ? {id: row.approved_by_executive_id, displayName: row.approved_exec_name, kind:'executive'} : null,
    appliedBy: row.applied_by_staff_id ? {id: row.applied_by_staff_id, displayName: row.applied_by_name} : null,
    version: Number(row.version), createdAt: row.created_at, updatedAt: row.updated_at,
  } : null;
}

async function adjustmentVendor(db, sourceType, sourceId) {
  if (sourceType === 'vendor_order') return (await db.prepare('SELECT vendor_id AS vendorId FROM vendor_orders WHERE id=?').bind(sourceId).first())?.vendorId || null;
  if (sourceType === 'payment_collection') return (await db.prepare('SELECT o.vendor_id AS vendorId FROM payment_collections c JOIN vendor_orders o ON o.id=c.vendor_order_id WHERE c.id=?').bind(sourceId).first())?.vendorId || null;
  if (sourceType === 'financial_transaction') return (await db.prepare(`SELECT o.vendor_id AS vendorId FROM financial_transactions t LEFT JOIN vendor_orders o ON o.id=t.source_id WHERE t.id=?`).bind(sourceId).first())?.vendorId || null;
  return null;
}

export async function requestAdjustment(db, input, actor, requestId = null) {
  actorOf(actor); requirePermission(actor, 'finance.prepare');
  const kind = text(input?.kind, 'Adjustment kind', 20, true);
  const sourceType = text(input?.sourceType, 'Source type', 30, true);
  const sourceId = text(input?.sourceId, 'Source reference', 120, true);
  const amount = money(input?.amountKobo, 'Adjustment amount', {positive: true});
  const reason = text(input?.reason, 'Reason', 500, true);
  const idempotencyKey = text(input?.idempotencyKey, 'Idempotency key', 120, true);
  if (!ADJUSTMENT_KINDS.has(kind) || !ADJUSTMENT_SOURCES.has(sourceType)) throw new HttpError(422, 'Adjustment type or source is invalid.');
  if (kind === 'Reversal') {
    const original = await db.prepare("SELECT id,status FROM financial_transactions WHERE id=? AND status='Posted'").bind(sourceId).first();
    if (!original) throw new HttpError(422, 'A reversal must reference a posted financial transaction.');
  } else if (!await adjustmentVendor(db, sourceType, sourceId)) {
    throw new HttpError(404, 'The financial source reference was not found.');
  }
  const existing = await db.prepare('SELECT id FROM financial_adjustments WHERE idempotency_key=?').bind(idempotencyKey).first();
  if (existing) return {created: false, adjustment: await getAdjustment(db, existing.id)};
  const id = crypto.randomUUID(); const now = new Date().toISOString();
  await db.batch([
    db.prepare(`INSERT INTO financial_adjustments(id,kind,source_type,source_id,idempotency_key,amount_kobo,reason,status,requested_by_staff_id,version,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'Requested',?,1,?,?)`).bind(id, kind, sourceType, sourceId, idempotencyKey, amount, reason, actor.id, now, now),
    audit(db, actor, 'finance.adjustment_requested', 'financial_adjustment', id, {kind, sourceType, sourceId, amountKobo: amount, reason}, requestId),
  ]);
  return {created: true, adjustment: await getAdjustment(db, id)};
}

export async function approveAdjustment(db, id, expectedVersion, actor, requestId = null) {
  actorOf(actor);
  const row = await db.prepare('SELECT * FROM financial_adjustments WHERE id=?').bind(id).first();
  if (!row) throw new HttpError(404, 'Adjustment not found.');
  if (actor.role !== 'CEO' || actor.kind !== 'executive') throw new HttpError(403, 'Financial adjustment approval is reserved for the verified C.E.O. authority.');
  const version = Number(expectedVersion); if (!Number.isInteger(version) || version < 1) throw new HttpError(422, 'expectedVersion must be a positive integer.');
  const now = new Date().toISOString();
  const result = await db.batch([
    db.prepare(`UPDATE financial_adjustments SET status='Approved',approved_by_staff_id=NULL,approved_by_executive_id=?,version=version+1,updated_at=? WHERE id=? AND status='Requested' AND version=?`).bind(actor.id, now, id, version),
    audit(db, actor, 'finance.adjustment_approved', 'financial_adjustment', id, {amountKobo: Number(row.amount_kobo), kind: row.kind}, requestId),
  ]);
  if (Number(result[0]?.meta?.changes || 0) !== 1) throw new HttpError(409, 'The adjustment was changed by another request.');
  return {adjustment: await getAdjustment(db, id)};
}

export async function applyAdjustment(db, id, expectedVersion, actor, requestId = null) {
  actorOf(actor); requirePermission(actor, 'finance.reconcile');
  const row = await db.prepare('SELECT * FROM financial_adjustments WHERE id=?').bind(id).first();
  if (!row) throw new HttpError(404, 'Adjustment not found.');
  if (row.status !== 'Approved') throw new HttpError(409, 'Only approved adjustments can be applied.');
  const version = Number(expectedVersion); if (!Number.isInteger(version) || version < 1) throw new HttpError(422, 'expectedVersion must be a positive integer.');
  const vendorId = await adjustmentVendor(db, row.source_type, row.source_id);
  const balance = vendorId ? await db.prepare('SELECT available_kobo,version FROM vendor_financial_balances WHERE vendor_id=?').bind(vendorId).first() : null;
  if (vendorId && (!balance || Number(balance.available_kobo) < Number(row.amount_kobo))) throw new HttpError(422, 'The adjustment exceeds the available vendor balance.');
  const now = new Date().toISOString(); const txId = crypto.randomUUID();
  const statements = [
    db.prepare(`UPDATE financial_adjustments SET status='Applied',applied_by_staff_id=?,version=version+1,updated_at=? WHERE id=? AND status='Approved' AND version=?`).bind(actor.id, now, id, version),
    db.prepare(`INSERT INTO financial_transactions(id,transaction_type,source_type,source_id,idempotency_key,status,created_by_staff_id,created_at,updated_at) VALUES(?,?,?,?,?,'Draft',?,?,?)`).bind(txId, row.kind, 'financial_adjustment', id, `adjustment:${id}`, actor.id, now, now),
    db.prepare(`INSERT INTO financial_ledger_entries(id,transaction_id,account_code,debit_kobo,credit_kobo,memo,created_at) VALUES(?,?,?, ?,0,?,?), (?,?,?,0,? ,?,?)`).bind(crypto.randomUUID(), txId, 'FINANCIAL_ADJUSTMENTS', Number(row.amount_kobo), `${row.kind}: ${row.reason}`, now, crypto.randomUUID(), txId, 'CASH_CLEARING', Number(row.amount_kobo), `${row.kind}: ${row.reason}`, now),
    db.prepare(`UPDATE financial_transactions SET status='Posted',updated_at=? WHERE id=? AND status='Draft'`).bind(now, txId),
    ...(vendorId ? [db.prepare(`UPDATE vendor_financial_balances SET available_kobo=available_kobo-?,version=version+1,updated_at=? WHERE vendor_id=? AND available_kobo>=?`).bind(Number(row.amount_kobo), now, vendorId, Number(row.amount_kobo))] : []),
    ...(row.kind === 'Reversal' ? [db.prepare(`UPDATE financial_transactions SET status='Reversed',reversed_by_transaction_id=?,updated_at=? WHERE id=? AND status='Posted'`).bind(txId, now, row.source_id)] : []),
    audit(db, actor, 'finance.adjustment_applied', 'financial_adjustment', id, {kind: row.kind, amountKobo: Number(row.amount_kobo), transactionId: txId}, requestId),
  ];
  const result = await db.batch(statements);
  if (Number(result[0]?.meta?.changes || 0) !== 1) throw new HttpError(409, 'The adjustment was changed by another request.');
  if (vendorId && Number(result[4]?.meta?.changes || 0) !== 1) throw new HttpError(409, 'The vendor balance changed by another request.');
  return {adjustment: await getAdjustment(db, id), transactionId: txId};
}

export async function listAdjustments(db, params) {
  const {page, limit, offset} = pagination(params);
  const result = await db.prepare(`SELECT a.*,requested.display_name AS requested_by_name FROM financial_adjustments a JOIN staff_accounts requested ON requested.id=a.requested_by_staff_id ORDER BY a.created_at DESC LIMIT ? OFFSET ?`).bind(limit, offset).all();
  return {page, limit, items: (result.results || []).map(row => ({id: row.id, kind: row.kind, sourceType: row.source_type, sourceId: row.source_id, amountKobo: Number(row.amount_kobo), reason: row.reason, status: row.status, requestedBy: row.requested_by_name, version: Number(row.version), createdAt: row.created_at}))};
}
